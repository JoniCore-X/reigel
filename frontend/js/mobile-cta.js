'use strict';

/* CTA fijo en móvil: aparece al bajar la primera pantalla, para que «Solicita tu
 * orientación energética» esté siempre a mano sin tapar el contenido. Sugerido al
 * revisar la conversión del sitio. Solo en móvil (≤720px) y no en /contacto, donde el
 * formulario ya está delante. No hace nada si falta su nodo. */

(function () {
  const cta = document.querySelector('[data-mobile-cta]');
  if (!cta) return;
  if (location.pathname === '/contacto') {
    cta.remove();
    return;
  }
  const narrow = window.matchMedia('(max-width: 720px)');
  let shown = null;
  const update = () => {
    const show = narrow.matches && window.scrollY > 520;
    if (show === shown) return;
    shown = show;
    cta.hidden = !show;
    document.body.classList.toggle('show-mobile-cta', show);
  };
  window.addEventListener('scroll', update, { passive: true });
  if (narrow.addEventListener) narrow.addEventListener('change', update);
  update();
})();
