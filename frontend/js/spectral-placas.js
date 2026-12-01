'use strict';

/* Placa monocristalina con tornasol espectral (sección de /soluciones).
 *
 * Genera las celdas de la rejilla y mueve el brillo espectral con el cursor. Toda la
 * estética vive en `spectral-placas.css`; aquí solo se crean las celdas y se actualizan
 * dos variables (--mx/--my) con la posición del puntero, limitadas por rAF.
 *
 * Si no existe `[data-spectral-placas]` en la página, no hace nada (el shell carga este
 * archivo en las nueve). En táctil no se sigue el dedo (reñiría con el scroll): queda la
 * banda espectral que deriva sola, que es CSS. El efecto es decorativo: el titular, el
 * texto y el aviso de la sección son HTML real y se leen sin esto. */

(function () {
  const panels = document.querySelectorAll('[data-spectral-placas]');
  if (!panels.length) return;

  const fine = window.matchMedia('(hover: hover) and (pointer: fine)');

  panels.forEach((panel) => {
    const grid = panel.querySelector('.sp-grid');
    if (!grid) return;

    const cols = Math.max(1, parseInt(panel.dataset.cols || '6', 10) || 6);
    const rows = Math.max(1, parseInt(panel.dataset.rows || '10', 10) || 10);
    grid.style.gridTemplateColumns = 'repeat(' + cols + ', 1fr)';
    grid.style.gridTemplateRows = 'repeat(' + rows + ', 1fr)';

    const frag = document.createDocumentFragment();
    for (let i = 0; i < cols * rows; i++) {
      const cell = document.createElement('div');
      cell.className = 'sp-cell';
      frag.appendChild(cell);
    }
    grid.appendChild(frag);

    // En táctil, solo la banda ambiente (CSS). Seguir el dedo pelearía con el scroll.
    if (!fine.matches) return;

    let raf = 0;
    let mx = 50;
    let my = 50;
    const apply = () => {
      raf = 0;
      panel.style.setProperty('--mx', mx.toFixed(2) + '%');
      panel.style.setProperty('--my', my.toFixed(2) + '%');
    };
    const onMove = (e) => {
      const r = panel.getBoundingClientRect();
      if (!r.width || !r.height) return;
      mx = ((e.clientX - r.left) / r.width) * 100;
      my = ((e.clientY - r.top) / r.height) * 100;
      if (!raf) raf = requestAnimationFrame(apply);
    };
    panel.addEventListener('pointerenter', () => panel.setAttribute('data-active', ''));
    panel.addEventListener('pointermove', onMove);
    panel.addEventListener('pointerleave', () => {
      panel.removeAttribute('data-active');
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    });
  });
})();
