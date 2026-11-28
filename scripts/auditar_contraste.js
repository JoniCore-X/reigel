/* Auditor de contraste del sitio público. Se pega en la consola del navegador con
 * la página abierta, o se ejecuta desde una herramienta que evalúe JavaScript.
 *
 * Por qué existe: el sitio tiene 42 000 px y cientos de colores. «¿Se lee bien?»
 * mirando la pantalla no es una respuesta; esto devuelve una lista con número.
 *
 * Lo que mide: cada elemento con texto propio, su color contra el fondo que de
 * verdad tiene debajo. El umbral es el de la norma WCAG AA: 4,5:1 para texto normal
 * y 3:1 para texto grande (24 px, o 18,66 px en negrita).
 *
 * Cómo resuelve el fondo, que es donde está la dificultad:
 * - Sube por el árbol hasta encontrar algo opaco.
 * - Si encuentra un degradado, **lee sus paradas** y se queda con la peor. Un
 *   medidor que no haga esto da por ilegible todo el texto claro que va sobre una
 *   zona oscura, porque asume blanco. Pasó el 28 de noviembre de 2026: 45 fallos
 *   denunciados, 44 inventados por ese atajo.
 * - Si encuentra una foto o un lienzo, lo marca como **no medible** y no lo cuenta.
 *   Sobre una imagen el contraste depende del píxel, y eso se mira con los ojos.
 *
 * Devuelve `{ fallos, noMedibles, lista }`. Terminado es `fallos === 0`, y mirar
 * a mano lo que haya salido en `noMedibles`.
 */
(() => {
  const rgb = c => { const m = (c || '').match(/[\d.]+/g); return m ? m.slice(0, 3).map(Number).concat(m[3] === undefined ? 1 : +m[3]) : null; };
  const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

  function backdrop(el) {
    for (let n = el; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (n.tagName === 'CANVAS') return { tipo: 'lienzo' };
      const bi = cs.backgroundImage;
      if (bi && bi !== 'none') {
        if (/url\(/.test(bi)) return { tipo: 'foto' };
        const paradas = [...bi.matchAll(/rgba?\(([^)]+)\)/g)]
          .map(m => rgb('rgb(' + m[1] + ')')).filter(c => c && c[3] > 0.5);
        if (paradas.length) return { tipo: 'degradado', colores: paradas };
      }
      const c = rgb(cs.backgroundColor);
      if (c && c[3] > 0.55) return { tipo: 'solido', colores: [c] };
    }
    return { tipo: 'solido', colores: [[255, 255, 255]] };
  }

  function ruta(el) {
    const p = [];
    for (let n = el; n && n.tagName !== 'BODY'; n = n.parentElement) {
      p.unshift(n.tagName.toLowerCase() + ([...n.classList][0] ? '.' + [...n.classList][0] : ''));
    }
    return p.slice(-4).join(' > ');
  }

  const fallos = [];
  let noMedibles = 0;
  document.querySelectorAll('.corporate-body main *').forEach(el => {
    const propio = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim().length > 2);
    if (!propio) return;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity < 0.1) return;
    const color = rgb(cs.color);
    if (!color) return;
    const fondo = backdrop(el);
    if (fondo.tipo === 'foto' || fondo.tipo === 'lienzo') { noMedibles += 1; return; }
    const peor = Math.min(...fondo.colores.map(c => ratio(color, c)));
    const grande = parseFloat(cs.fontSize) >= 24 || (parseFloat(cs.fontSize) >= 18.66 && +cs.fontWeight >= 700);
    const minimo = grande ? 3 : 4.5;
    if (peor < minimo) {
      fallos.push({
        ruta: ruta(el), ratio: +peor.toFixed(2), pide: minimo,
        texto: cs.color, fondo: fondo.colores.map(c => 'rgb(' + c.slice(0, 3) + ')').join(' → '),
        px: cs.fontSize, capitulo: el.closest('.corp-chapter')?.id || '(portada)',
        ejemplo: el.textContent.trim().slice(0, 40),
      });
    }
  });
  fallos.sort((a, b) => a.ratio - b.ratio);
  return { fallos: fallos.length, noMedibles, lista: fallos };
})();
