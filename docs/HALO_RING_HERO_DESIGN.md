# Hero de anillo energético — /captacion (diseño)

> **SUPERADO el 2 de diciembre de 2026.** Este hero de anillo 3D (Three.js) se retiró
> junto con todo el WebGL y el movimiento de scroll del sitio público: la portada se hizo
> sencilla a propósito y la complejidad pasó a la IA (`/ia`). El hero de `/captacion` es
> ahora **estático** (foto a sangre + texto + CTA). Este documento se conserva solo como
> registro histórico del diseño del anillo. Ver AGENTS.md y la entrada del 2 dic 2026 en
> `DESIGN.md`.

*1 de diciembre de 2026. Transformación del componente de referencia `HaloRingHero`
(React + Three.js, de Kedhar Naidu) en el hero inmersivo de `/captacion`, con identidad
Power Solar · R.E.I.G.E.L.*

## Intención y porqué

El brief pide una experiencia cinematográfica de un solo movimiento de cámara que
comunique independencia energética, autoridad y sofisticación, y que conduzca a la
conversión comercial. No una copia del componente: su arquitectura visual y matemática
puesta al servicio de Power Solar.

## Objetivos

- Portar la secuencia del componente (contador → el anillo de tarjetas se arma → entra
  el cielo → la cámara se zambulle dentro del anillo → la página se enmarca con titular,
  subtítulo, CTAs y pilares) a **JavaScript modular + el Three.js vendorizado del repo**.
- Reemplazar el hero actual de `/captacion` (`solar-hero-3d.js`) manteniendo su contrato
  de montaje (`[data-solar-hero]`, `.hero3d-canvas`) y su filosofía: el texto es HTML
  real y la escena solo pinta encima.
- Contenido real: fotos de instalación/producto del propio repo como tarjetas del
  anillo; CTAs a rutas existentes; cifras solo verificadas (si no hay, 3 pilares).

## No-objetivos / anti-objetivos

- **No** introducir React, build step ni dependencias por CDN (lo impide el CSP
  `script-src 'self'`).
- **No** inventar fotos, estadísticas, ahorros, garantías ni capacidades.
- **No** usar imágenes externas (Unsplash ni el dominio del componente original).
- **No** poner la animación como pantalla obligatoria del CRM ni del área privada.
- **No** relajar CSP, CSRF, autenticación ni ninguna política de seguridad.
- Falla si: el texto o los CTAs dependen del canvas, o si la página no funciona sin
  WebGL o con `prefers-reduced-motion`.

## Restricciones

- CSP `script-src 'self'`, sin build. Three.js en `/static/assets/vendor/three/three.module.min.js`.
- El componente original mete CSS por `<style>` en línea → va a hoja de estilos
  autorizada (`solar-hero.css`).
- Un `h1` por página. Enlaces a rutas, nunca a anclas (armazón compartido `landing.html`).
- Zona pública oscura (`public-dark.css` es la última hoja).

## Enfoque elegido

**Opción A — intro con reloj, luego scroll normal.** La secuencia corre una vez al
cargar (~5 s), gobernada por un solo reloj; al terminar el anillo queda girando y
arrastrable y el resto de la página hace scroll normal. Se retira el *scrub* de 350svh
del hero actual (pasa a 100svh). Autoplay controlado: se reproduce una vez por sesión
(`sessionStorage`) y queda un botón **Reproducir experiencia**; con `prefers-reduced-motion`
o sin WebGL se salta al estado final (texto y CTAs legibles de inmediato).

Alternativas descartadas: **B** (anillo gobernado por scroll) — fiel a la filosofía
*scrub* del proyecto pero alto riesgo contra el pinned de 350svh y reescribe toda la
línea temporal; **C** (híbrido) — lo más complejo de mantener. El usuario eligió A.

## Decisiones tomadas

- **Cielo (Fase III):** degradado CSS de amanecer, sin foto, para no competir con los
  equipos (brief §5). En hoja de estilos (CSP).
- **Tarjetas:** ~14 fotos reales del repo (`frontend/assets/power-solar/`): casas al
  atardecer/noche, techos con placas negras, macros de borde/unión, sistema con
  Powerwall, residencias e instalaciones en PR. El anillo se dimensiona a las fotos
  reales; no se fabrican 24.
- **Contadores → 3 pilares** sin números: «Generación solar», «Almacenamiento
  energético», «Respaldo eléctrico» (brief §9, no hay cifras verificadas suficientes).
- **CTAs reales:** «Solicita tu orientación energética» → `/contacto#evaluacion`;
  «Explora nuestras soluciones» → `/soluciones`; «Consulta con R.E.I.G.E.L.» → `/ia`.
- **Matemática preservada** del componente (línea temporal `T`, `cardStart/cardShown`,
  `countAt`, `odometer`, `yawSpeed/ringYaw`, `cameraAt`, `cardGeometry`) por ser la
  parte probada; se simplifica solo la coreografía por-letra del wordmark.
- **Accesibilidad:** titular, subtítulo, CTAs y pilares como HTML real; canvas
  `aria-hidden`; foco, contraste y navegación por teclado conservados.

## Fases (commit por fase)

1. Marcado semántico del hero en `landing.html`.
2. Módulo vanilla: línea temporal + Three.js + arrastre + reloj, animando el DOM real.
3. CSS del hero (anillo, cielo, enmarcado, responsive, reduced-motion/sin-WebGL).
4. CTAs, 3 pilares, nav, Reproducir, fallback.
5. Pruebas (pytest + node), preview y capturas por fase.
6. Informe y registro en `docs/TEAM_CAGUAS_IMPLEMENTATION.md`.

## Lo que queda al criterio del constructor

- Orden exacto de las fotos en el anillo (composición visual).
- Ajuste fino de tiempos de la línea temporal al contenido real.
- Parámetros del degradado del cielo.
