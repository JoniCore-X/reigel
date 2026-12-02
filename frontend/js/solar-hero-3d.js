'use strict';

/* Hero de anillo energético de /captacion: "del amanecer a tu energía", contado como
 * un solo movimiento de cámara.
 *
 * Es la transformación del componente de referencia HaloRingHero (React + Three.js) a
 * JavaScript modular. Toda su lógica vivía en un efecto imperativo sobre Three.js; aquí
 * esa lógica gobierna el DOM real de `landing.html` en vez de nodos creados por React.
 *
 * La línea temporal es un solo reloj desde que las imágenes están listas: contador →
 * el anillo de tarjetas se arma → entra el cielo → la cámara se zambulle dentro del
 * anillo → la página se enmarca con titular, CTAs y pilares. Al terminar, el anillo
 * queda girando y se puede arrastrar; el resto de la página hace scroll normal.
 *
 * Por qué así y no de otra forma:
 * - Three.js está vendorizado en `/static/assets/vendor/three/`. El CSP es
 *   `script-src 'self'`: un CDN no cargaría y un import map sería script en línea. Por
 *   eso la ruta del import es absoluta.
 * - El titular, el subtítulo, los CTA y los pilares son HTML real en `landing.html`.
 *   El canvas (`aria-hidden`) solo pinta encima: sin WebGL, sin módulos o sin el
 *   archivo, queda el fondo oscuro, el cielo en degradado CSS y el texto, legible.
 * - La secuencia se reproduce una vez por sesión (`sessionStorage`); al volver se salta
 *   al estado final y queda el botón "Reproducir experiencia". Con `prefers-reduced-motion`
 *   o sin WebGL se muestra el estado final de inmediato, sin animación.
 *
 * Las imágenes del anillo son fotos reales de producto e instalación del propio repo.
 */

import * as THREE from '/static/assets/vendor/three/three.module.min.js';

const BASE = '/static/assets/power-solar/';
// Recortes verticales 9:16 preparados por `scripts/preparar_anillo.py` a partir de las
// fotos reales del repo (producto/instalación; ni externas ni inventadas). Pesan 0,70 MB
// las 14 frente a 2,24 MB de las originales, y evitan el recorte a lo ancho en runtime.
// Orden deliberado: alterna macro/producto con escenas (casa, noche, atardecer) para un
// ritmo de "ecosistema" al girar el anillo.
// Orden: abre con vistas amplias de instalación (casa/techo) para que se entienda el
// sistema completo, y los macros oscuros de panel van después (si abres solo con
// acercamientos, cuesta ver cómo queda en una casa).
const CARDS = [
  'casa-blanca-placas-atardecer',
  'casa-placas-baterias-garaje',
  'techo-paneles-solares-hd',
  'casa-iluminada-tormenta-noche',
  'sistema-completo-placas-powerwall',
  'placa-esquina-faldon-macro',
  'representante-power-solar',
  'placas-borde-tejas-macro',
  'techo-placas-negras-perfil-bajo',
  'placas-union-faldon-macro',
  'borde-placa-perfil-bajo-tejas',
].map((f) => BASE + 'anillo/' + f + '.webp');

// #region timeline — funciones puras, portadas del componente de referencia.
// Segundos desde que las imágenes están listas. Leídos de la referencia a 60 fps.
const T = {
  markIn: [0, 0.65],
  countRise: [0, 0.25],
  count: [0.05, 0.8],
  build: [0.1, 1.87],
  pop: 0.3,
  sky: [2.02, 2.45],
  countOut: [2.15, 2.5],
  dive: [2.0, 2.85],
  shrink: [2.2, 2.95],
  frame: [3.15, 3.55],
  reveal: [3.2, 3.55],
  pillars: [3.55, 4.4],
  idle: 3.0,
  end: 4.7,
};

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const span = (t, ab) => clamp01((t - ab[0]) / (ab[1] - ab[0]));
const lerp = (a, b, k) => a + (b - a) * k;
const easeOut3 = (x) => 1 - Math.pow(1 - x, 3);
const easeInOut3 = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeOutBack = (x) => {
  const c1 = 1.4;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

// Cuándo empieza a aparecer la tarjeta k de n. El primer cuarto del anillo cae rápido,
// la fila del fondo se llena a ritmo parejo y el último cuarto cierra el frente aprisa.
const BUILD_KNOTS = [
  [0, 0.1],
  [0.4, 0.6],
  [0.8, 1.5],
  [1, 1.87 - 0.3],
];
function cardStart(k, n) {
  const f = n <= 1 ? 0 : k / (n - 1);
  for (let i = 1; i < BUILD_KNOTS.length; i++) {
    const [f0, t0] = BUILD_KNOTS[i - 1];
    const [f1, t1] = BUILD_KNOTS[i];
    if (f <= f1) return lerp(t0, t1, (f - f0) / (f1 - f0));
  }
  return BUILD_KNOTS[BUILD_KNOTS.length - 1][1];
}

/** 0..1 aparición de la tarjeta k en el instante t. */
function cardShown(t, k, n) {
  return clamp01((t - cardStart(k, n)) / T.pop);
}

/** Contador de carga, continuo 0..100. */
function countAt(t) {
  return 100 * easeOut3(span(t, T.count));
}

/** Posición de la rueda del cuentakilómetros (0..10) para la cifra `place`. */
function odometer(c, place) {
  const unit = Math.pow(10, place);
  const whole = Math.floor(c / unit);
  const carry = Math.max(0, (c % unit) - (unit - 1));
  const v = (whole % 10) + carry;
  return c >= 100 && place === 2 ? 1 : v;
}

// El anillo gira en un solo sentido y su velocidad nunca llega a cero: entra despacio
// cuando caen las primeras tarjetas, deriva lento mientras se arma y acelera en la
// zambullida hasta el giro en reposo (una ranura de tarjeta cada 1,3 s: con las
// tarjetas grandes del encuadre interior, calmado se ve más premium que veloz).
const IDLE_SLOT_SECONDS = 1.7;
const YAW_BUILD = 0.16;
const YAW_RAMP = [T.dive[0], T.idle + 0.45];
function yawSpeed(t, slot) {
  if (t <= T.build[0]) return 0;
  const start = easeOut3(clamp01((t - T.build[0]) / 0.5));
  const k = easeInOut3(span(t, YAW_RAMP));
  return start * lerp(YAW_BUILD, slot / IDLE_SLOT_SECONDS, k);
}
function ringYaw(t, slot) {
  const end = Math.min(t, YAW_RAMP[1]);
  let yaw = 0;
  if (end > T.build[0]) {
    const steps = 48;
    const a = T.build[0];
    const h = (end - a) / steps;
    let acc = yawSpeed(a, slot) + yawSpeed(end, slot);
    for (let i = 1; i < steps; i++) acc += yawSpeed(a + i * h, slot) * (i % 2 ? 4 : 2);
    yaw = (acc * h) / 3;
  }
  if (t > YAW_RAMP[1]) yaw += (slot / IDLE_SLOT_SECONDS) * (t - YAW_RAMP[1]);
  return yaw;
}

/** Cámara en el instante t. `outside` e `inside` son los dos encuadres. */
function cameraAt(t, outside, inside) {
  const pq = span(t, [T.build[0], T.dive[1]]);
  const pull = lerp(0.86, 1, pq * (2 - pq));
  const s = easeInOut3(span(t, T.dive));
  const drop = Math.pow(s, 1.6);
  return {
    px: lerp(outside.px * pull, inside.px, s),
    py: lerp(outside.py * pull, inside.py, drop),
    pz: lerp(outside.pz * pull, inside.pz, s),
    tx: lerp(outside.tx, inside.tx, s),
    ty: lerp(outside.ty, inside.ty, s),
    tz: lerp(outside.tz, inside.tz, s),
    vfov: lerp(outside.vfov, inside.vfov, easeInOut3(clamp01((s - 0.5) / 0.5))),
    roll: lerp(outside.roll, inside.roll, s),
  };
}
// #endregion

const R = 1;

/** Una tarjeta curvada sobre el cilindro, centrada en su propio origen. */
function cardGeometry(radius, w, h, seg) {
  const pos = [];
  const uv = [];
  const idx = [];
  for (let j = 0; j <= 1; j++) {
    for (let i = 0; i <= seg; i++) {
      const u = i / seg - 0.5;
      const phi = (-u * w) / radius;
      pos.push(radius * Math.sin(phi), (j - 0.5) * h, radius * Math.cos(phi) - radius);
      uv.push(u + 0.5, j);
    }
  }
  for (let i = 0; i < seg; i++) {
    const a = i;
    const b = i + 1;
    const c = i + seg + 1;
    const d = i + seg + 2;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Dibuja una foto en un lienzo 9:16 redondeado (object-fit: cover). */
function cardCanvas(img, W, H) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d');
  if (!x) return c;
  const r = 30;
  x.beginPath();
  x.moveTo(r, 0);
  x.arcTo(W, 0, W, H, r);
  x.arcTo(W, H, 0, H, r);
  x.arcTo(0, H, 0, 0, r);
  x.arcTo(0, 0, W, 0, r);
  x.closePath();
  x.clip();
  x.fillStyle = '#1d1b1a';
  x.fillRect(0, 0, W, H);
  if (img && img.naturalWidth) {
    const s = Math.max(W / img.naturalWidth, H / img.naturalHeight);
    const dw = img.naturalWidth * s;
    const dh = img.naturalHeight * s;
    x.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
  }
  return c;
}

function loadImage(src) {
  return new Promise((resolve) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    im.src = src;
  });
}

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const seccion = document.querySelector('[data-solar-hero]');
if (seccion) arranca(seccion);

function arranca(hero) {
  const escena = hero.querySelector('.solar-hero-escena');
  const lienzo = hero.querySelector('.hero3d-canvas');
  const cielo = hero.querySelector('.solar-hero-cielo');
  const cover = hero.querySelector('.solar-hero-cover');
  const cargaEl = hero.querySelector('.solar-hero-carga');
  const digitosEl = hero.querySelector('[data-carga]');
  const replayEl = hero.querySelector('[data-replay]');
  const topbarEl = hero.querySelector('.solar-hero-topbar');
  const barEl = hero.querySelector('.solar-hero-bar');
  const reveals = Array.from(hero.querySelectorAll('[data-reveal]'));
  const pilares = Array.from(hero.querySelectorAll('[data-pilar]'));
  if (!lienzo) return;

  const reduced = reducedMotion();
  // Adaptación por dispositivo (brief §14): no se encoge el desktop. En teléfonos el
  // anillo lleva menos tarjetas (menos texturas y menos descargas; además salen más
  // grandes porque el ancho de cada una es 2πR/n) y la textura es más pequeña.
  const narrow = window.matchMedia('(max-width: 720px)').matches;
  const MOBILE_PICK = [0, 1, 2, 4, 5, 7, 8, 10]; // 8 de 11, conservando el ritmo
  const activeCards = narrow ? MOBILE_PICK.map((i) => CARDS[i]) : CARDS;
  const n = Math.max(3, activeCards.length);
  const slot = (Math.PI * 2) / n;
  const TEX_W = narrow ? 432 : 648;
  const TEX_H = narrow ? 768 : 1152;

  // --- columnas del cuentakilómetros (decorativas) ---
  if (digitosEl) {
    for (let col = 0; col < 3; col++) {
      const wrap = document.createElement('span');
      wrap.className = 'solar-hero-col';
      const b = document.createElement('b');
      b.setAttribute('data-c', '');
      for (let d = 0; d < 11; d++) {
        const i = document.createElement('i');
        i.textContent = String(d % 10);
        b.appendChild(i);
      }
      wrap.appendChild(b);
      digitosEl.appendChild(wrap);
    }
    const pct = document.createElement('span');
    pct.className = 'solar-hero-pct';
    pct.textContent = '%';
    digitosEl.appendChild(pct);
  }
  const cols = digitosEl ? Array.from(digitosEl.querySelectorAll('[data-c]')) : [];
  if (cargaEl) cargaEl.hidden = false;

  // --- WebGL ---
  let built = null;
  try {
    const renderer = new THREE.WebGLRenderer({ canvas: lienzo, antialias: !narrow, alpha: true, powerPreference: 'high-performance' });
    renderer.setClearColor(0x000000, 0);
    if (THREE.SRGBColorSpace) renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 2, 0.02, 60);
    const ring = new THREE.Group();
    scene.add(ring);
    const w = ((2 * Math.PI * R) / n) * 0.94;
    const h = (w * 16) / 9;
    const geo = cardGeometry(R, w, h, 18);
    const meshes = [];
    const mats = [];
    for (let k = 0; k < n; k++) {
      const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, opacity: 0, color: 0xffffff });
      const m = new THREE.Mesh(geo, mat);
      const theta = (k / n) * Math.PI * 2;
      m.position.set(R * Math.sin(theta), 0, R * Math.cos(theta));
      m.rotation.y = theta;
      m.visible = false;
      ring.add(m);
      meshes.push(m);
      mats.push(mat);
    }
    built = {
      renderer, scene, camera, ring, cards: meshes, mats,
      dispose: () => {
        geo.dispose();
        mats.forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); });
        renderer.dispose();
      },
    };
  } catch (error) {
    built = null;
  }
  if (!built) hero.dataset.solarHero = 'sin-webgl';

  // Al volver dentro de la misma sesión, o sin WebGL, o con movimiento reducido: estado
  // final de inmediato (texto y CTA legibles), sin la secuencia de entrada.
  let seen = false;
  try { seen = sessionStorage.getItem('ps-hero-visto') === '1'; } catch (e) { seen = false; }
  const skipIntro = seen || !built;
  const fullIntro = built && !reduced && !skipIntro;

  // --- medidas y encuadres ---
  let W = 1, H = 1, navH = 56, barH = 160;
  const measure = () => {
    const r = hero.getBoundingClientRect();
    W = Math.max(1, r.width);
    H = Math.max(1, r.height);
    navH = topbarEl ? Math.round(topbarEl.offsetHeight + 8) : Math.round(Math.min(72, Math.max(46, H * 0.09)));
    barH = barEl ? Math.round(barEl.offsetHeight + 24) : Math.round(Math.min(260, Math.max(150, H * 0.26)));
    if (built) {
      built.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, narrow ? 1.75 : 2));
      built.renderer.setSize(W, H, false);
      built.camera.aspect = W / H;
    }
  };
  measure();

  const framings = () => {
    const aspect = W / H;
    const frac = aspect > 1.2 ? 0.5 : aspect > 0.8 ? 0.66 : 0.8;
    const vfovOut = 30;
    const tv = Math.tan(((vfovOut / 2) * Math.PI) / 180);
    const halfW = (2 * R) / frac / 2;
    let D = halfW / (aspect * tv);
    D = Math.max(D, (R * 1.35) / tv);
    const el = (37 * Math.PI) / 180;
    const outside = { px: 0, py: D * Math.sin(el), pz: D * Math.cos(el), tx: aspect > 1.2 ? 0.1 : 0, ty: -0.04, tz: 0, vfov: vfovOut, roll: 0.13 };
    const insetH = Math.max(1, H - navH - barH);
    const insetAspect = W / insetH;
    const hfov = 128;
    const th = Math.tan(((hfov / 2) * Math.PI) / 180);
    const tvIn = Math.min(th / Math.max(0.3, insetAspect), 0.92);
    const vInFull = (2 * Math.atan(tvIn * (H / insetH)) * 180) / Math.PI;
    // Más dentro del anillo: la cámara se acerca al centro y abre más el objetivo, así
    // las tarjetas del borde quedan grandes y curvadas y la del fondo pequeña.
    const inside = { px: 0, py: 0, pz: 0.05 * R, tx: 0, ty: 0, tz: -R, vfov: Math.min(172, vInFull), roll: 0 };
    return { outside, inside };
  };
  let frame = framings();

  // --- cargar imágenes, luego arrancar el reloj ---
  let alive = true;
  let ready = false;
  let start = -1;
  // El cielo es un degradado CSS (`.solar-hero-cielo`): aquí solo se cargan las tarjetas.
  const cardImgs = activeCards.map(loadImage);
  const cap = new Promise((r) => setTimeout(() => r(null), 5000));
  Promise.race([Promise.all(cardImgs), cap]).then(async () => {
    if (!alive) return;
    if (built) {
      const maxAniso = built.renderer.capabilities.getMaxAnisotropy();
      for (let k = 0; k < n; k++) {
        const img = await Promise.race([cardImgs[k % cardImgs.length], Promise.resolve(null)]);
        const tex = new THREE.CanvasTexture(cardCanvas(img, TEX_W, TEX_H));
        if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = Math.min(8, maxAniso);
        built.mats[k].map = tex;
        built.mats[k].needsUpdate = true;
      }
    }
    ready = true;
    start = performance.now() - (skipIntro ? T.end * 1000 : 0);
    if (fullIntro) { try { sessionStorage.setItem('ps-hero-visto', '1'); } catch (e) {} }
    kick();
  });

  // --- arrastre para girar ---
  let drag = 0, vel = 0, dragging = false, lastX = 0, lastT = 0;
  const onDown = (e) => {
    if (reduced || !built || clock() < T.idle) return;
    dragging = true; lastX = e.clientX; lastT = performance.now(); vel = 0;
    escena.setPointerCapture(e.pointerId);
    escena.setAttribute('data-drag', '');
  };
  const onMove = (e) => {
    if (!dragging) return;
    const now = performance.now();
    const dx = e.clientX - lastX;
    const d = (dx / Math.max(320, W)) * 2.4;
    drag += d;
    vel = d / Math.max(8, now - lastT);
    lastX = e.clientX; lastT = now;
  };
  const onUp = (e) => {
    if (!dragging) return;
    dragging = false;
    escena.removeAttribute('data-drag');
    if (escena.hasPointerCapture(e.pointerId)) escena.releasePointerCapture(e.pointerId);
  };
  escena.addEventListener('pointerdown', onDown);
  escena.addEventListener('pointermove', onMove);
  escena.addEventListener('pointerup', onUp);
  escena.addEventListener('pointercancel', onUp);

  // --- el reloj único ---
  const clock = () => {
    if (!ready) return 0;
    if (reduced) return T.end + 2;
    return (performance.now() - start) / 1000;
  };

  // --- estado final para la ruta de fallback (una sola vez) ---
  const settleStatic = () => {
    reveals.forEach((el) => { el.style.opacity = '1'; el.style.transform = 'none'; });
    pilares.forEach((el) => { el.style.opacity = '1'; el.style.transform = 'none'; });
    if (cargaEl) { cargaEl.style.opacity = '0'; cargaEl.style.visibility = 'hidden'; }
  };
  if (!fullIntro) settleStatic();

  let raf = 0, visible = true, lastFrame = performance.now();
  const draw = () => {
    raf = 0;
    const now = performance.now();
    const dt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    const t = clock();

    if (cols.length && cargaEl) {
      const c = countAt(t);
      const rise = easeOut3(span(t, T.countRise));
      const out = span(t, T.countOut);
      cargaEl.style.opacity = (rise * (1 - out)).toFixed(3);
      cargaEl.style.transform = 'translateY(' + ((1 - rise) * 40 + out * -12).toFixed(1) + 'px)';
      cargaEl.style.visibility = out >= 1 || t <= 0 ? 'hidden' : 'visible';
      cols.forEach((el, i) => {
        el.style.transform = 'translateY(' + (-odometer(c, 2 - i) * (100 / 11)).toFixed(3) + '%)';
      });
    }

    // cielo y velo oscuro
    const skyK = easeOut3(span(t, T.sky));
    if (cielo) cielo.style.opacity = skyK.toFixed(3);
    if (cover) cover.style.opacity = (1 - skyK).toFixed(3);

    // la página enmarca la escena. En móvil la copia va ARRIBA y el anillo en la mitad
    // inferior (titular y CTA antes del anillo); en desktop, anillo arriba y copia abajo.
    const fk = easeOut3(span(t, T.frame));
    const side = Math.round(lerp(0, W <= 720 ? 8 : 12, fk));
    const ringTop = narrow ? Math.round(H * 0.5) : navH;
    const ringBot = narrow ? 12 : barH;
    escena.style.clipPath =
      'inset(' + lerp(0, ringTop, fk).toFixed(1) + 'px ' + side + 'px ' + lerp(0, ringBot, fk).toFixed(1) + 'px ' + side + 'px round ' + lerp(0, 14, fk).toFixed(1) + 'px)';
    if (built && t >= T.idle && !reduced) escena.setAttribute('data-live', '');
    else escena.removeAttribute('data-live');

    if (fullIntro) {
      reveals.forEach((el, i) => {
        const a = T.reveal[0] + i * 0.12;
        const p = easeOut3(span(t, [a, a + 0.35]));
        el.style.opacity = p.toFixed(3);
        el.style.transform = 'translateY(' + ((1 - p) * 18).toFixed(1) + 'px)';
      });
      pilares.forEach((el, i) => {
        const a = T.pillars[0] + i * 0.1;
        const p = easeOut3(span(t, [a, a + 0.35]));
        el.style.opacity = p.toFixed(3);
        el.style.transform = 'translateY(' + ((1 - p) * 12).toFixed(1) + 'px)';
      });
    }

    // Reproducir: aparece una vez que la secuencia llega al reposo.
    if (replayEl) replayEl.hidden = !(built && !reduced && t >= T.idle);

    // 3D
    if (built) {
      const { renderer, scene, camera, ring, cards: meshes, mats } = built;
      if (!dragging) {
        drag += vel * dt * 1000;
        vel *= Math.pow(0.0025, dt);
      }
      ring.rotation.y = ringYaw(reduced ? 0 : t, slot) + drag;
      const cam = cameraAt(t, frame.outside, frame.inside);
      ring.rotation.z = cam.roll;
      camera.fov = cam.vfov;
      camera.position.set(cam.px, cam.py, cam.pz);
      camera.lookAt(cam.tx, cam.ty, cam.tz);
      const centre = lerp(H / 2, (ringTop + (H - ringBot)) / 2, fk);
      camera.setViewOffset(W, H, 0, H / 2 - centre, W, H);
      camera.updateProjectionMatrix();
      // Animación mixta: al giro se le suma una "presentación por turnos". Tras la
      // intro, la tarjeta que pasa por el frente se agranda y se ilumina mientras las
      // demás se atenúan; como el anillo gira, cada imagen tiene su turno al frente.
      const present = easeOut3(clamp01((t - T.idle) / 1.2));
      for (let k = 0; k < meshes.length; k++) {
        const p = cardShown(t, k, meshes.length);
        const m = meshes[k];
        m.visible = p > 0;
        if (!m.visible) continue;
        // Cercanía al frente (1 = justo de frente a la cámara), con el arrastre incluido.
        const worldAngle = (k / meshes.length) * Math.PI * 2 + ring.rotation.y;
        const front = clamp01((Math.cos(worldAngle) - 0.55) / 0.45);
        const highlight = 1 + 0.22 * front * present;
        const bright = lerp(lerp(1, 0.6, present), 1, front);
        const s = lerp(0.55, 1, easeOutBack(p)) * highlight;
        m.scale.set(s, s, s);
        m.rotation.x = 0;
        m.rotation.z = (1 - easeOut3(p)) * -0.32;
        mats[k].opacity = Math.min(1, p * 3);
        mats[k].color.setScalar(bright);
        m.position.y = (1 - easeOut3(p)) * -0.08;
      }
      renderer.render(scene, camera);
    }

    const moving = !reduced && (t < T.end + 1 || dragging || Math.abs(vel) > 1e-5 || t >= T.idle);
    if (visible && (moving || !ready)) raf = requestAnimationFrame(draw);
  };

  const kick = () => {
    if (!raf && visible) {
      lastFrame = performance.now();
      raf = requestAnimationFrame(draw);
    }
  };
  kick();

  // Reproducir reinicia el reloj a la secuencia completa.
  if (replayEl) {
    replayEl.addEventListener('click', () => {
      if (reduced || !built) return;
      drag = 0; vel = 0;
      start = performance.now();
      kick();
    });
  }

  const ro = new ResizeObserver(() => {
    measure();
    frame = framings();
    if (!raf) draw();
  });
  ro.observe(hero);
  const io = new IntersectionObserver((es) => {
    visible = es.some((e) => e.isIntersecting);
    if (visible) kick();
  });
  io.observe(hero);

  if (built && ready === false) {
    // nada: el reloj arranca cuando terminan de cargar las imágenes
  }

  // Limpieza si la sección se retira del documento.
  window.addEventListener('pagehide', () => {
    alive = false;
    if (raf) cancelAnimationFrame(raf);
    ro.disconnect();
    io.disconnect();
    escena.removeEventListener('pointerdown', onDown);
    escena.removeEventListener('pointermove', onMove);
    escena.removeEventListener('pointerup', onUp);
    escena.removeEventListener('pointercancel', onUp);
    if (built) built.dispose();
  }, { once: true });
}
