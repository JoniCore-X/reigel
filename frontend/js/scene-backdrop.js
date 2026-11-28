'use strict';

/* Fondo vivo para las bandas oscuras del sitio público.
 *
 * Lo que se pidió fue «vídeo de fondo que se mueva con el scroll». Esto da esa
 * sensación sin un solo archivo de vídeo: la escena se dibuja en vivo. El cálculo que
 * lo decidió está en el commit, pero en corto: seis fondos de vídeo serían entre 20 y
 * 30 MB por visita, cinco o siete veces el sitio entero, para alguien con datos
 * móviles en Puerto Rico. Esto cuesta los 687 KB de Three.js que ya se descargan para
 * el hero, y se cachean.
 *
 * Es un amanecer lento: un resplandor bajo que cruza el horizonte y motas cálidas que
 * suben. Deliberadamente callado —la banda lleva texto encima y el texto manda—, y
 * deliberadamente **distinto** del hero: repetir ahí el arreglo de paneles sería
 * quedarse sin ideas en voz alta.
 *
 * Coste y cuidados:
 * - Solo dibuja mientras la banda se ve. Fuera de pantalla el bucle se para, así que
 *   en una página de 42 000 px nunca hay más de uno vivo.
 * - Libera su contexto WebGL al desmontarse: el navegador concede unos 16 por página.
 * - Con `prefers-reduced-motion` dibuja un cuadro y se queda quieto.
 * - Sin WebGL no pasa nada: la banda conserva su color de siempre y su texto.
 */

import * as THREE from '/static/assets/vendor/three/three.module.min.js';

const NOCHE = 0x071d43;
const AMBAR = 0xffb547;
const NARANJA = 0xff7a1a;
const menosMovimiento = window.matchMedia('(prefers-reduced-motion: reduce)');

function monta(banda) {
  const lienzo = banda.querySelector('.escena-fondo-canvas');
  if (!lienzo) return null;

  let render;
  try {
    render = new THREE.WebGLRenderer({ canvas: lienzo, antialias: false, alpha: true });
  } catch (error) {
    banda.dataset.escenaFondo = 'sin-webgl';
    return null;
  }
  render.setClearAlpha(0);

  const escena = new THREE.Scene();
  const camara = new THREE.PerspectiveCamera(40, 3, 0.1, 60);
  camara.position.set(0, 0, 10);

  /* El resplandor del horizonte: un degradado radial dibujado en un lienzo 2D y
     puesto en un sprite. Un sprite siempre mira a la cámara y cae a transparente,
     que es lo que lo hace parecer luz y no un disco pegado. */
  const resplandor = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255, 181, 71, .85)');
    g.addColorStop(0.3, 'rgba(255, 122, 26, .3)');
    g.addColorStop(1, 'rgba(255, 122, 26, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const textura = new THREE.CanvasTexture(c);
    textura.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: textura, blending: THREE.AdditiveBlending, depthWrite: false,
      transparent: true, opacity: 0.9,
    }));
    sprite.scale.set(22, 12, 1);
    escena.add(sprite);
    return sprite;
  })();

  // Una línea de horizonte apenas insinuada, para que el resplandor tenga de dónde
  // salir. Sin ella el brillo flota en medio de la nada y parece un error.
  const horizonte = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 6),
    new THREE.MeshBasicMaterial({ color: NOCHE, transparent: true, opacity: 0.92 }),
  );
  horizonte.position.set(0, -5.4, 1);
  escena.add(horizonte);

  // Motas cálidas que suben. Pocas y lentas: es un fondo, no un protagonista.
  const CUANTAS = 70;
  const motas = (() => {
    const pos = new Float32Array(CUANTAS * 3);
    const paso = new Float32Array(CUANTAS);
    for (let i = 0; i < CUANTAS; i += 1) {
      pos[i * 3] = (Math.random() - 0.5) * 26;
      pos[i * 3 + 1] = -5 + Math.random() * 11;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 4;
      paso[i] = 0.12 + Math.random() * 0.4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: AMBAR, size: 0.085, transparent: true, opacity: 0.5,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const puntos = new THREE.Points(geo, mat);
    escena.add(puntos);
    return { geo, mat, paso };
  })();

  // Mitad de la altura de mundo que ve la cámara en z=0. Todo lo que se coloca abajo
  // se mide contra esto y no en unidades fijas: la misma escena sirve para una banda
  // de 460 px y para una de 860 px sin que el horizonte se suba al texto.
  let mitadAlto = 5;
  let avance = 0;
  let visible = false;
  let pedido = 0;
  let ultimo = 0;

  function mideAvance() {
    const caja = banda.getBoundingClientRect();
    const vista = window.innerHeight || 1;
    // 0 cuando la banda asoma por abajo, 1 cuando acaba de salir por arriba.
    return Math.min(1, Math.max(0, (vista - caja.top) / (vista + caja.height)));
  }

  function dibuja(ahora) {
    pedido = 0;
    const delta = Math.min(0.05, (ahora - ultimo) / 1000 || 0.016);
    ultimo = ahora;
    const p = menosMovimiento.matches ? 0.5 : avance;

    // El resplandor cruza el horizonte de izquierda a derecha y gana algo de altura,
    // siempre en el tercio inferior del encuadre.
    resplandor.position.set(-9 + p * 18, -mitadAlto * 0.82 + p * mitadAlto * 0.3, 0);
    resplandor.material.opacity = 0.55 + Math.sin(p * Math.PI) * 0.45;

    if (!menosMovimiento.matches) {
      const pos = motas.geo.attributes.position;
      for (let i = 0; i < CUANTAS; i += 1) {
        let y = pos.getY(i) + motas.paso[i] * delta;
        if (y > 6) y = -5.5;
        pos.setY(i, y);
      }
      pos.needsUpdate = true;
    }
    motas.mat.opacity = 0.2 + Math.sin(p * Math.PI) * 0.45;

    render.render(escena, camara);
    if (visible && !menosMovimiento.matches) pide();
  }

  function pide() { if (!pedido) pedido = window.requestAnimationFrame(dibuja); }

  function redimensiona() {
    const ancho = banda.clientWidth;
    const alto = banda.clientHeight;
    if (!ancho || !alto) return;
    // Tope de 1.5 y no de 2: es un fondo difuso, y cada píxel de más aquí se paga en
    // un móvil sin que nadie note la diferencia.
    render.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
    render.setSize(ancho, alto, false);
    camara.aspect = ancho / alto;
    camara.updateProjectionMatrix();
    mitadAlto = Math.tan((camara.fov * Math.PI / 180) / 2) * camara.position.z;
    horizonte.position.y = -mitadAlto * 1.05;
    resplandor.scale.set(mitadAlto * 3.4, mitadAlto * 1.9, 1);
    pide();
  }

  function alScrollear() {
    avance = mideAvance();
    if (visible) pide();
  }

  const mirilla = new IntersectionObserver(entradas => {
    visible = entradas[0].isIntersecting;
    if (visible) alScrollear();
    else if (pedido) { window.cancelAnimationFrame(pedido); pedido = 0; }
  }, { threshold: 0 });
  mirilla.observe(banda);

  const medidor = new ResizeObserver(redimensiona);
  medidor.observe(banda);
  window.addEventListener('scroll', alScrollear, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' && pedido) {
      window.cancelAnimationFrame(pedido); pedido = 0;
    } else if (visible) pide();
  });

  redimensiona();
  avance = mideAvance();
  banda.dataset.escenaFondo = menosMovimiento.matches ? 'quieto' : 'activo';
  pide();

  return {
    suelta() {
      mirilla.disconnect();
      medidor.disconnect();
      if (pedido) window.cancelAnimationFrame(pedido);
      escena.traverse(nodo => {
        nodo.geometry?.dispose();
        if (Array.isArray(nodo.material)) nodo.material.forEach(m => m.dispose());
        else nodo.material?.dispose();
      });
      render.dispose();
    },
  };
}

document.querySelectorAll('[data-escena-fondo]').forEach(monta);
