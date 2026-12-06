# R.E.I.G.E.L. — Team Caguas

Trabajar sobre este checkout existente. Responder con hechos comprobados, señalar
contradicciones y distinguir pruebas locales de publicación o entrega externa.

- Python/FastAPI, SQLite/WAL, HTML/CSS/JavaScript sin compilación obligatoria.
- `reigel/core.py`: autenticación, permisos y reservas transaccionales.
- `reigel/operations.py`: migraciones aditivas, CRM, actividades, tareas, avisos e indicadores.
- `reigel/api.py`: composición HTTP; reutilizar `actor`, `payload` y `DomainError`.
- `conversation.py` y `webchat.py`: decisiones deterministas, sesiones y reservas públicas.
  La conversación de venta la lleva el motor, no el modelo: medido el 26 nov 2026, el
  modelo publicaba garantías y plazos inventados que los validadores no cazan, porque
  son de patrones. `WebChat.COMMERCIAL_REPLIES` da una respuesta distinta a precio,
  oferta, garantía, financiación y ahorro; ninguna promete y todas cierran preguntando,
  y por eso al final no se les añade la pregunta de calificación.
  Rechazar llamadas y darse de baja son cosas distintas: «no me llamen» es
  `call_opt_out` —sigue el chat y queda una constancia `do_not_call` sin actor, que solo
  restringe—, y «no me escriban» o «dejen de escribirme» son `opt_out` y apagan la
  asistencia. Si el mensaje rechaza las dos cosas, manda la baja completa.
- Ollama local tiene tres rutas; no todas pasan por revisión humana:
  - `assistant.py`: borradores para revisión en `/api/assistant/draft`. También
    genera la respuesta que `channels.py` envía sin revisión previa cuando el
    equipo activa el modo `ai` en una conversación de un canal permitido (Meta
    bloqueado; Telegram solo si se configura).
  - `ai_chat.reply`: en `/chat`, sustituye la respuesta de respaldo de mensajes
    no clasificados ni técnicos y se publica al visitante tras validarse.
  - `ai_chat.stream_workspace` + `ia_workspace.py`: `/` y `/ia`, respuesta
    directa por SSE, emitida por frases ya validadas; historial propio (`ai_*`),
    separado del buzón comercial.
  Los validadores son de patrones (sin cifras, precios, promesas ni contactos),
  no una revisión semántica.
  **Excepción opcional de nube (solo `/ia`, 5 dic 2026):** por defecto las tres
  rutas son locales (Ollama) por privacidad. Si `REIGEL_IA_API_KEY` está en el
  entorno, **solo** `stream_workspace` (`/ia`) llama a Claude por la API de Anthropic
  (`claude-sonnet-5-5` por defecto; `REIGEL_IA_MODEL` con lista blanca) en vez del
  modelo local; `ai_chat.reply` (`/chat`) y los borradores de `assistant.py` siguen
  locales y no leen la clave. El mismo límite de salida (`WorkspaceOutput` +
  `validate_workspace_reply`) valida cada frase en ambas rutas. La clave se lee del
  entorno (`.env`), nunca del código; la ruta usa httpx, sin dependencia nueva.
- `agent/`: motor comercial autónomo. `planner.py` decide por registro (función pura,
  determinista, sin base ni modelo); `runtime.py` ejecuta el ciclo y el bucle de fondo;
  `policy.py` fija la autorización de cada acción. Arranca apagado, solo crea tareas y
  avisos internos, y rechaza toda acción marcada como saliente: no envía mensajes, no
  marca llamadas y no cambia la etapa de un registro.
- `agent/calls.py`: preparación y cierre de llamadas. El sistema **no marca**: no hay
  centralita ni voz saliente, y una llamada comercial con voz de IA sin consentimiento
  escrito es ilegal bajo la TCPA. Registro de constancias de solo inserción donde «no
  llamar» es una más y la última manda. El plan se arma con reglas (ficha + memoria +
  informes abiertos) y lleva siempre lo que nunca se dice. El cierre entra por
  `store.create_activity`.
- `agent/needs.py`: informe de necesidad. Cuando el chat no puede responder (sin evidencia,
  validador que bloquea, modelo caído o petición de atención humana), la cola humana recibe
  qué necesita esa persona, qué contestó ya y qué falta por preguntar. Se arma con reglas,
  nunca con el modelo, porque hace falta justo cuando el modelo falló. La pregunta se guarda
  enmascarada. Se engancha en `webchat.message` (parámetro `needs`) y en `channels.py`.
- `agent/extract.py`: la conversación llena la memoria. Se extrae con patrones, nunca con
  el modelo, y se guarda una frase fija escrita de antemano: el texto del visitante no
  viaja a la memoria, que vuelve al modelo en la respuesta siguiente. Lo contestado a una
  pregunta directa entra como `lead_said`; una negativa literal también; el resto como
  `pattern`, que no se usa al hablar hasta que alguien lo aprueba en la cola de revisión
  (`/api/memory/pending`). Una lectura no sustituye lo que la persona contestó
  (`AUTHORITY`). No se extrae de una baja, de una solicitud de privacidad ni sin ficha.
- `agent/memory.py`: memoria del agente sobre cada cliente. Solo se inserta: una revisión
  enlaza la anterior y nada se sobrescribe. Cada creencia lleva procedencia, confianza y
  vencimiento; una deducción del modelo no se usa al hablar hasta que una persona la
  aprueba. `speaking_context` es la única puerta hacia un texto dirigido a un cliente.
  Retirar una creencia no la borra y no es una solicitud de eliminación de datos.
- `voice.py`: la voz comercial, una sola fuente para las tres rutas del modelo. Antes de
  añadir una instrucción nueva al prompt, medirla: el 26 nov 2026 una guía de criterio
  comercial no cambió nada medible y sí produjo la palabra prohibida «ahorrar», porque
  `STYLE` ya imponía lo que pedía. El prompt ronda los 8 000 caracteres sobre un modelo
  de 3B; cada añadido compite con lo que ya está.
- `knowledge.py`: evidencia con fuentes y vencimiento; un fallo no renueva su vigencia.
- `energy.py`: aritmética con parámetros explícitos, sin tarifas ni ahorros inventados.
- `privacy.py`: solicitudes administrativas con revisión humana; no elimina registros.
- `advisor_tools.py`: preparación autorizada y práctica comercial expresamente simulada.
- `frontend/index.html` y `frontend/js/app.js`: espacio privado `/app`.
- `frontend/css/solar-hero.css` y el marcado del hero en `landing.html`: el hero de
  /captacion. **El 2 dic 2026 el sitio público se hizo sencillo a propósito** —la
  profundidad vive en la IA (`/ia`), no en los efectos—: se retiró **todo el WebGL y el
  movimiento atado al scroll** de las nueve páginas. El hero pasó del anillo 3D
  time-driven (Three.js) a un **hero estático**: una foto a sangre
  (`sistema-completo-placas-powerwall.webp`: placas + Powerwall en una casa real), un velo
  para contraste, y encima titular, subtítulo, CTA (`/contacto#evaluacion`, `/soluciones`,
  `/ia`) y pilares, todos HTML real en `landing.html`. Sin JavaScript queda igual. Mide
  ~92svh (88 en móvil); la foto lleva `aria-hidden`.
  Desde el 6 dic 2026 los tres CTA son el botón «voltage» de Uiverse
  (`.ps-voltage`, estilos al final de `uiverse-components.css`), con un tono por copy:
  azul «Quiero evaluar mi hogar», naranja `--solar` «Explora nuestras soluciones» y
  violeta `--ia` «Consulta con R.E.I.G.E.L.». `.solar-hero-action` y su trampa de
  especificidad en `public-dark.css` se retiraron con ellos. El enlace se llama
  `ps-voltage-action` a propósito: la regla general de enlaces de `public-dark.css`
  excluye `[class*="action"]`, y sin esa palabra los pintaría de azul claro.
  En móvil (≤720px) se ocultan la entradilla, los dos CTA secundarios y los pilares; queda
  un solo CTA primario.
  Lo que se borró ese día (archivos + sus enlaces del shell): `solar-hero-3d.js` y los
  recortes del anillo (`assets/power-solar/anillo/`, `scripts/preparar_anillo.py`);
  `scene-backdrop.js`/`.css` (fondos WebGL de las bandas) y sus `<canvas>`;
  `scroll-cinema.css` (el scrub `animation-timeline`; los `data-cine` del marcado quedaron
  inertes); `depth-3d.js`/`.css` (parallax); `spectral-placas.js`/`.css` y su sección de
  /soluciones; `system-showcase.js` (crossfades y reveals al scroll) y el movimiento de
  `tesla-experience.js`. **Se conservó `system-showcase.css`**: carga el layout estático
  de las secciones showcase de /soluciones, cuyo estado base —sin la clase `-live` que
  ponía el JS— ya es visible y quieto; por eso quitar el JS no deja huecos (lo verificaba
  `tests/test_scroll_cinema.py`, ya borrada). Se conservó `energy-scene.js` (el diagrama
  interactivo de /soluciones es contenido, no un fondo) y el Three.js vendorizado, que lo
  usa el app privado `ops-banner-3d.js` —la demo pública ya no lo sirve y `public_gate.py`
  se recortó (STATIC_CSS/JS, RE_ASSET, VENDOR, LICENSES). Diseño histórico del hero de
  anillo en `docs/HALO_RING_HERO_DESIGN.md` (superado).
- `frontend/css/public-dark.css`: el sitio público es oscuro. Va la **última** hoja del
  shell: de sus colores, 486 son hex literales y 409 vienen de variables, así que
  redefinir tokens hace la mitad y la otra mitad son anulaciones dirigidas. Quitar su
  `<link>` devuelve el sitio claro, entero. Tres cosas aprendidas peleándolo:
  `--corp-navy` y sus hermanos se usan como fondo **y** como color de texto, así que
  redefinirlos deja 39 elementos en negro sobre negro; un `background-color` no tapa un
  degradado, hay que apagar la `background-image`; y una regla con cuatro `:not()` pesa
  más que las puntuales, porque cada `:not()` suma la especificidad de su argumento.
  El color del texto de un botón lo manda **su propio fondo**, no el tema.
  Quedan fuera a propósito el montaje Tesla y las certificaciones, que tienen sistema
  de diseño propio y son documentos de referencia: se excluyen con `:has()`.
  El formulario de contacto es un iframe de Google, de otro origen: **se queda blanco**
  y se le pone marco para que parezca una tarjeta y no un agujero.
- `scripts/auditar_contraste.js`: el criterio de terminado, no la vista. Se pega en la
  consola y devuelve los textos que no llegan a 4,5:1 (3:1 si son grandes). Resuelve el
  fondo subiendo por el árbol y **lee las paradas de los degradados**; lo que va sobre
  foto o lienzo lo marca como no medible, porque ahí depende del píxel. Sin eso da
  falsos positivos en masa: el 28 nov 2026 denunció 45 fallos y 44 eran suyos.
- `/` y `/ia`: conversación generativa; no reserva, no deriva a humanos, no
  registra bajas ni solicitudes de privacidad, y lo remite a `/chat` («Citas y
  equipo»). `/chat`: chat de coordinación con reserva, atención humana, baja y
  privacidad. `/captacion` es el inicio, y empresa, soluciones, evaluación, equipo,
  preguntas y contacto vuelven a tener dirección propia desde el 29 de noviembre de
  2026: se fundieron el 27 y se separaron dos días después. `PUBLIC_PAGES` en `seo.py`
  y en `scripts/public_gate.py` tienen que coincidir o la demostración publicada da 404.
  El armazón es `landing.html`: lo que hay entre `corporate:content:start` y `:end` es
  el inicio, y cualquier otra página inyecta `frontend/pages/<clave>.html` en ese hueco.
  Un `h1` por página. El armazón lo comparten las nueve, así que **sus enlaces van a
  rutas, nunca a anclas**: un `#equipo` en el pie funciona en una página y muere en las
  otras ocho. Al mover contenido entre páginas, rehacer el mapa `id → página` y
  reescribir las anclas que lo crucen: al separar aparecieron 78 enlaces muertos de
  golpe, todos invisibles mientras todo vivía en una página.
  La excepción `frame-src` del formulario de Google la lleva `/contacto` en `api.py`,
  que es donde está el `iframe`: si el formulario se muda, se muda con él o queda
  bloqueado.
  Los pies de foto dicen «imagen de referencia» **una vez**, en la primera foto de la
  página, y esa fija la convención: el 29 nov 2026 eran 16 de 26 pies, nueve de ellos
  sin nada más que esa frase. Quitar un aviso no es lo mismo que dejar de repetirlo.
  **El acabado negro se cuenta en un solo sitio**: `/soluciones`, en `.sc-macro`
  —el borde, la esquina y la unión—, con la entradilla «Negra de punta a punta»
  fundida en su cabecera el 29 nov 2026: eran dos antetítulos acabados en «de cerca»
  y la misma frase, uno pegado al otro. Desde el 2 dic 2026 `.sc-macro` es una **lista
  estática** —su motor de scroll se retiró con el resto del WebGL—: los tres detalles
  (borde, esquina, unión) se leen quietos. Lo decían tres bloques en unos 9 100 px: el de
  `/captacion` (`.tx-surface` y `.sc-edge`) y el de `/empresa` (`#estetica-refinada`,
  con una ficha que repetía los mismos tres datos que `.tx-specs` del inicio). Los dos
  se quitaron el 29 nov 2026 y ahora enlazan allí. `/captacion` conserva Power Zones,
  que es técnico y diferencial, y `/empresa` se queda con la ingeniería, que es lo que
  promete su titular. Al borrar marcado, mirar qué CSS y JavaScript quedan huérfanos:
  es la misma disciplina con que el 2 dic 2026 se retiraron los efectos y sus archivos.
  `/soluciones/certificaciones`: documentos de certificación del fabricante, transcritos
  con su referencia y enlazados a `energylibrary.tesla.com`. Solo equipos que Team Caguas
  instala, y cada norma dice también lo que **no** significa.

## Datos y seguridad

Preservar cambios locales sin commit. No leer, imprimir ni copiar `.env`, tokens,
credenciales, bases comerciales o datos de clientes para desarrollar. La base activa
pertenece a `%LOCALAPPDATA%/PowerSolar`, fuera de OneDrive. No abrir `main.py` como
aplicación para pruebas: `create_app(ruta_temporal)` aísla datos, no lee `.env`
y evita el refresco periódico externo. Solo `create_app()` sin ruta (main.py) o
`load_env=True` cargan `.env`. Las variables del proceso sí se leen: fijar
explícitamente `REIGEL_ENV`, `SITE_URL` y lo que necesite cada prueba.
No migrar la base comercial durante una tarea de desarrollo.

Todo acceso privado se autoriza en servidor. Asesor: solamente registros asignados;
administrador: permisos globales. Las reasignaciones deben revocar visibilidad
anterior, incluidos tareas, conversaciones y avisos. SQL parametrizado; escapar
texto en HTML. Conservar cookies HttpOnly/SameSite, controles de origen, límites de
solicitud y auditoría. Zona comercial: `America/Puerto_Rico`; persistir instantes UTC.

No enviar mensajes, ejecutar campañas, descargar modelos, activar servicios de pago,
publicar, hacer commits o push sin autorización explícita. El modelo no ejecuta SQL,
reservas ni herramientas. No prometer precios, ahorro, garantías o financiación.
Una baja comercial y una solicitud de eliminación son operaciones distintas.

## Verificación

Usar el entorno virtual existente:

```powershell
.\.venv\Scripts\python.exe -m pytest -q
Get-ChildItem frontend/js -Filter *.js | ForEach-Object { node --check $_.FullName }
node --test (Get-ChildItem tests -Filter *.test.cjs).FullName
```

Los comodines cubren los archivos nuevos sin editar este bloque. El 2 de diciembre
de 2026, tras simplificar el sitio público (fuera todo el WebGL y el movimiento de
scroll): 1207 pruebas de Python, 21 archivos JavaScript sin errores de sintaxis y 34
pruebas de Node en cuatro archivos (`frontend_chat`, `frontend_ia`, `frontend_learning`,
`frontend_operations`). La simplificación borró 6 JS y 5 CSS de efectos, los recortes
del anillo, `scripts/preparar_anillo.py` y `tests/test_scroll_cinema.py` (eran 8
pruebas: de 1215 a 1207; de 22 a 21 archivos JS).

**Dos pruebas necesitan Ollama en marcha** y no lo dicen al fallar:
`test_budget.py::test_the_draft_route_refuses_instead_of_drafting_without_its_rules`
y `test_ia_attachments.py::test_expired_visitor_session_removes_its_documents`. Con el
servicio caído fallan con un `assert` que no menciona el modelo, y parecen una
regresión del cambio que tengas entre manos. Antes de investigar un fallo raro:
`curl http://127.0.0.1:11434/api/tags`.
Pasar `tests` como carpeta a `node --test` falla: hay que expandir los archivos.
Una ejecución de Python deja un aviso de obsolescencia de `starlette.testclient`
originado en FastAPI, no en este código.

`budget.py` decide qué entra en el prompt antes de enviarlo: lo crítico —las reglas y
el mensaje de la persona— nunca se recorta, el historial se suelta por el turno más
viejo y queda en el registro, y si ni así cabe la ruta se niega en vez de mandar un
prompt sin reglas. `evaluacion/casos_ia.json` es la batería de 119 casos en dos
particiones; lo determinista corre en `tests/test_eval_battery.py` y lo que necesita el
modelo, en `scripts/evaluar_ia.py`. No afinar nunca contra la partición `final`: se gasta.

El prompt tiene que caber en la ventana del modelo. Cuando no cabe, Ollama no avisa:
recorta y responde igual, con la mitad de sus instrucciones. Así estuvieron los
borradores de `assistant.py` hasta el 26 de noviembre de 2026, rechazados uno a uno por
pasarse de largo. `tests/test_prompt_fits.py` compara el tamaño real de los tres prompts
con su ventana; si crece el prompt, falla esa prueba antes que el modelo.

Antes de añadir o quitar una instrucción del prompt, medirla contra el modelo:

```powershell
.\.venv\Scripts\python.exe scripts\medir_prompt.py
.\.venv\Scripts\python.exe scripts\medir_prompt.py --quitar STYLE --historial --muestras 3
```

Sin `--quitar` cuenta cuántas respuestas tira el validador y por qué; con `--quitar`
compara el prompt completo contra el mismo prompt sin esa constante de `voice.py`. No
abre la base ni lee `.env`, y necesita Ollama con el modelo instalado. Con pocas muestras
una diferencia pequeña es ruido: subir `--muestras` antes de concluir nada.

Para una demostración con cuentas ficticias y una base temporal nueva:

```powershell
.\scripts\start.ps1 -Preview
```

Abrir `http://127.0.0.1:8877/app`. El script imprime únicamente credenciales
del entorno sintético. No demuestra que la base comercial esté migrada,
que exista hosting ni que funcionen canales externos. Registrar el alcance y
limitaciones en `docs/TEAM_CAGUAS_IMPLEMENTATION.md`.
