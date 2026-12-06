"""Catálogo de tarjetas de /ia: el contenido del sitio público, escrito de antemano.

El modelo elige una tarjeta por su id con [[tarjeta:id]]; nunca redacta su texto.
"""

_IMG = "/static/assets/power-solar/"

CARDS = (
    {
        "id": "inicio-propuesta",
        "kind": "inicio",
        "title": "¿Pagas demasiado por una luz que no siempre tienes?",
        "body": (
            "Descubre cómo placas solares con batería podrían mantener tu casa encendida "
            "durante los apagones y darte una factura más predecible. Genera tu propia "
            "energía y reduce tu dependencia de LUMA."
        ),
        "points": ("Generación solar", "Almacenamiento energético", "Respaldo eléctrico"),
        "image": _IMG + "sistema-completo-placas-powerwall.webp",
        "image_alt": (
            "Casa moderna gris con placas solares negras en el techo inclinado y una "
            "batería Powerwall blanca instalada en la pared exterior"
        ),
        "action": {"label": "Quiero evaluar mi hogar", "href": "/contacto#evaluacion"},
        "source": "/captacion",
        "keywords": ("inicio", "luma", "apagon", "factura", "placas", "bateria", "energia", "hogar"),
    },
    {
        "id": "consumo-y-factura",
        "kind": "inicio",
        "title": "Ahorro mensual",
        "body": (
            "Reduce tu dependencia de las tarifas eléctricas. Lo que puedes ahorrar depende "
            "de tu consumo y se calcula en tu evaluación; las opciones de pago se revisan "
            "con el equipo."
        ),
        "points": (),
        "image": None,
        "image_alt": "",
        "action": {"label": "Ver el proceso de evaluación", "href": "/proceso"},
        "source": "/captacion",
        "keywords": ("ahorro", "ahorrar", "tarifas", "factura", "luz", "consumo", "costos", "mensual"),
    },
    {
        "id": "respaldo-energetico",
        "kind": "solucion",
        "title": "Respaldo cuando la red falla",
        "body": (
            "Almacena la energía que produces durante el día y utilízala cuando más la "
            "necesites. El respaldo puede cubrir circuitos seleccionados o toda la vivienda, "
            "según el diseño y los equipos instalados. Su duración depende de la carga "
            "disponible y de lo que tengas conectado."
        ),
        "points": ("Equipos esenciales encendidos, según la capacidad de tu sistema",),
        "image": _IMG + "casa-iluminada-tormenta-noche.webp",
        "image_alt": (
            "De noche, durante una tormenta eléctrica, una casa moderna mantiene las luces "
            "encendidas mientras las casas vecinas están a oscuras"
        ),
        "action": {"label": "Se calcula en tu evaluación", "href": "/contacto#evaluacion"},
        "source": "/captacion",
        "keywords": ("respaldo", "apagon", "apagones", "bateria", "red", "interrupcion", "circuitos", "luz"),
    },
    {
        "id": "energia-solar-residencial",
        "kind": "solucion",
        "title": "Energía solar residencial",
        "body": (
            "Lo que se revisa antes de poner placas solares: consumo, superficie disponible, "
            "condiciones del techo y producción esperada. La capacidad del sistema y su "
            "conveniencia requieren una evaluación particular."
        ),
        "points": (),
        "image": _IMG + "residencia-paneles-puerto-rico.jpg",
        "image_alt": "Paneles solares sobre una residencia en Puerto Rico",
        "action": {"label": "Ver soluciones", "href": "/soluciones"},
        "source": "/soluciones",
        "keywords": ("solar", "placas", "paneles", "residencial", "hogar", "techo", "produccion", "sistema"),
    },
    {
        "id": "placas-tesla-negras",
        "kind": "solucion",
        "title": "Placas solares Tesla, negras y de perfil bajo",
        "body": (
            "Power Solar instala placas solares Tesla con acabado completamente negro, de "
            "perfil bajo y con una apariencia limpia sobre el techo. Cómo se sujetan a tu "
            "techo se define en la evaluación."
        ),
        "points": (
            "Negro uniforme que acompaña tu techo",
            "Perfil bajo, cerca del techo",
            "Ecosistema Tesla: placas, inversores y baterías Powerwall",
            "Modelo y disponibilidad se confirman en tu evaluación",
        ),
        "image": _IMG + "techo-placas-negras-perfil-bajo.webp",
        "image_alt": (
            "Conjunto de placas solares negras de perfil bajo sobre un techo inclinado de "
            "tejas asfálticas, al atardecer"
        ),
        "action": {"label": "Evaluar mi techo", "href": "/contacto#evaluacion"},
        "source": "/captacion",
        "keywords": ("tesla", "placas", "negras", "perfil", "bajo", "estetica", "acabado", "techo"),
    },
    {
        "id": "power-zones",
        "kind": "solucion",
        "title": "Power Zones: menos sombra perdida",
        "body": (
            "La placa Tesla se divide en dieciocho zonas; una placa estándar, en seis. "
            "Cuando una sombra cubre parte de la placa, la porción afectada es más pequeña. "
            "Es un dato de la ficha del fabricante; cuánto influye en tu techo se revisa en "
            "la evaluación."
        ),
        "points": (),
        "image": _IMG + "comparacion-power-zones-fabricante.webp",
        "image_alt": (
            "Gráfico del fabricante con dos placas: a la izquierda, una placa solar estándar; "
            "a la derecha, una placa solar Tesla con más Power Zones"
        ),
        "action": {"label": "Evaluar mi techo", "href": "/contacto#evaluacion"},
        "source": "/captacion",
        "keywords": ("power", "zones", "sombra", "zonas", "placa", "tesla", "rendimiento", "estandar"),
    },
    {
        "id": "powerwall-sistema-completo",
        "kind": "solucion",
        "title": "Placas y batería Powerwall, juntas",
        "body": (
            "Un ejemplo completo: placas solares negras en el techo y una batería Powerwall "
            "blanca en la pared exterior, trabajando juntas. Lo que cubre en un apagón "
            "depende del diseño y de los equipos conectados al respaldo."
        ),
        "points": ("Funciones según el modelo de Powerwall, su configuración y la región",),
        "image": _IMG + "casa-placas-baterias-garaje.webp",
        "image_alt": (
            "Casa blanca con placas solares negras en el techo de tejas y baterías blancas "
            "junto a la pared, cerca del garaje"
        ),
        "action": {"label": "Ver soluciones", "href": "/soluciones"},
        "source": "/soluciones",
        "keywords": ("powerwall", "bateria", "baterias", "placas", "almacenamiento", "tesla", "pared", "respaldo"),
    },
    {
        "id": "como-funciona-sistema",
        "kind": "solucion",
        "title": "Cómo funciona un sistema con batería",
        "body": (
            "Un sistema solar reparte la energía entre las placas, tu hogar y la red. El "
            "tamaño de cada parte se decide en la evaluación de tu casa."
        ),
        "points": (
            "Placas: convierten la luz del sol en electricidad",
            "Inversor: deja la electricidad lista para los enseres de tu casa",
            "Batería: guarda parte de la energía de día para la noche o un apagón",
            "En un apagón, solo funcionan los equipos conectados a la batería",
        ),
        "image": None,
        "image_alt": "",
        "action": {"label": "Ver cómo funciona", "href": "/soluciones"},
        "source": "/soluciones",
        "keywords": ("funciona", "sistema", "inversor", "bateria", "placas", "red", "enseres", "recorrido"),
    },
    {
        "id": "medicion-neta",
        "kind": "solucion",
        "title": "Medición neta",
        "body": (
            "El contador cuenta la luz que tu casa coge de la calle y la que le devuelve. "
            "Lo que devuelves puede darte créditos, según las reglas que tenga la compañía "
            "de luz en ese momento."
        ),
        "points": (),
        "image": None,
        "image_alt": "",
        "action": {"label": "Ver cómo funciona", "href": "/soluciones"},
        "source": "/soluciones",
        "keywords": ("medicion", "neta", "contador", "creditos", "compania", "luz", "red", "luma"),
    },
    {
        "id": "app-tesla",
        "kind": "solucion",
        "title": "Controla tu energía desde la aplicación Tesla",
        "body": (
            "Supervisa, administra y personaliza el funcionamiento de tu sistema energético "
            "desde la aplicación Tesla. Las funciones dependen del modelo de Powerwall, de "
            "su configuración y de la región."
        ),
        "points": (
            "Personaliza tus preferencias",
            "Monitorea tu energía",
            "Recibe alertas importantes",
        ),
        "image": _IMG + "app-tesla-tres-telefonos.webp",
        "image_alt": (
            "Tres teléfonos con la aplicación Tesla en modo oscuro: maquetas de una casa con "
            "placas solares y batería, y gráficas de energía"
        ),
        "action": {"label": "Ver soluciones", "href": "/soluciones"},
        "source": "/soluciones",
        "keywords": ("aplicacion", "app", "tesla", "monitoreo", "alertas", "telefono", "control", "monitorear"),
    },
    {
        "id": "areas-soluciones",
        "kind": "solucion",
        "title": "Soluciones publicadas por Power Solar",
        "body": (
            "Tres áreas para empezar la conversación: solar para tu hogar, baterías para "
            "apartamentos y soluciones comerciales. La evaluación define el alcance para tu "
            "propiedad."
        ),
        "points": (
            "Hogar: consumo, superficie disponible y condiciones del techo",
            "Apartamentos: equipos esenciales y tiempo de respaldo",
            "Negocio: consumo del negocio y espacio disponible",
        ),
        "image": _IMG + "paneles-solares-edificio-comercial-puerto-rico.jpg",
        "image_alt": "Paneles solares instalados en el techo de un edificio comercial",
        "action": {"label": "Preparar la evaluación", "href": "/proceso"},
        "source": "/equipo",
        "keywords": ("apartamento", "apartamentos", "comercial", "negocio", "hogar", "bateria", "ecoflow", "soluciones"),
    },
    {
        "id": "montaje-segun-techo",
        "kind": "solucion",
        "title": "Montaje según tu techo",
        "body": (
            "La seguridad estructural decide el montaje; la estética viene después. El "
            "equipo y el montaje de tu casa se definen en la evaluación."
        ),
        "points": (
            "Techo inclinado: las placas se montan cerca del techo",
            "Madera de baja pendiente: Tesla Panel Mount Flat",
            "Concreto y otras superficies: se define en la evaluación",
        ),
        "image": _IMG + "borde-placa-perfil-bajo-tejas.webp",
        "image_alt": (
            "Vista lateral del borde negro de dos placas solares, con un contorno oscuro "
            "entre las placas y las tejas del techo"
        ),
        "action": {
            "label": "Ver Tesla Panel Mount Flat",
            "href": "/soluciones/tesla-panel-mount-flat",
        },
        "source": "/proceso",
        "keywords": ("montaje", "techo", "tejas", "madera", "concreto", "perfil", "estructura", "pendiente"),
    },
    {
        "id": "panel-mount-flat",
        "kind": "solucion",
        "title": "Tesla Panel Mount Flat",
        "body": (
            "Solución de montaje para techos residenciales de baja pendiente: una estructura "
            "elevada, no al ras del techo. Power Solar la instala únicamente en techos de "
            "madera de baja pendiente, sujeto a evaluación estructural."
        ),
        "points": (
            "Agarra tu techo, sostiene tus placas y conecta todo el sistema",
            "Sistema listado UL 2703",
            "Si el techo no es de madera, este sistema no aplica",
            "Si aplica a tu techo lo determina la evaluación estructural",
        ),
        "image": _IMG + "panel-mount/sistema-1400.webp",
        "image_alt": "Placas solares montadas sobre barras, tubos y bases de metal",
        "action": {
            "label": "Ver la ficha completa",
            "href": "/soluciones/tesla-panel-mount-flat",
        },
        "source": "/soluciones/tesla-panel-mount-flat",
        "keywords": ("panel", "mount", "flat", "madera", "baja", "pendiente", "montaje", "estructura"),
    },
    {
        "id": "panel-mount-piezas",
        "kind": "solucion",
        "title": "Las piezas de Panel Mount Flat",
        "body": (
            "El sistema se arma con dieciocho piezas en tres funciones: agarra (se fija a la "
            "madera del techo), sostiene (mantiene las placas firmes) y conecta (une las "
            "placas y ordena los cables)."
        ),
        "points": (
            "Agarra: Base Foot, Sealing Ring, Lag Screw e I-Joist Adapter",
            "Sostiene: tubo, Cross Brace, Post Mount, Spanner Bar y Leveling Foot",
            "Conecta: Interlock, Ground Lockit, clips de cable y Combiner Box",
        ),
        "image": _IMG + "panel-mount/sistema-800.webp",
        "image_alt": "El sistema completo: placas solares montadas sobre barras, tubos y bases de metal",
        "action": {
            "label": "Ver el montaje pieza por pieza",
            "href": "/soluciones/tesla-panel-mount-flat",
        },
        "source": "/soluciones/tesla-panel-mount-flat",
        "keywords": ("piezas", "panel", "mount", "base", "tornillo", "barra", "interlock", "tierra"),
    },
    {
        "id": "paso-comparte-y-coordina",
        "kind": "paso",
        "title": "Comparte tus prioridades y coordina la evaluación",
        "body": (
            "Cuéntanos qué deseas resolver, tu municipio y cómo prefieres que te "
            "contactemos, por el formulario de interés o en una conversación en el chat. "
            "El equipo revisa tu solicitud para orientar los próximos pasos; la cita queda "
            "confirmada cuando el sistema muestra su confirmación."
        ),
        "points": (),
        "image": None,
        "image_alt": "",
        "action": {"label": "Solicitar evaluación", "href": "/contacto#evaluacion"},
        "source": "/proceso",
        "keywords": ("paso", "primer", "prioridades", "coordinar", "evaluacion", "cita", "formulario", "chat"),
    },
    {
        "id": "paso-revisa-condiciones",
        "kind": "paso",
        "title": "Revisa las condiciones de tu hogar",
        "body": (
            "La evaluación considera consumo, propiedad, espacio disponible y necesidades de "
            "respaldo. Los datos que falten deben verificarse antes de definir una solución."
        ),
        "points": (),
        "image": _IMG + "placas-negras-techo-tejas.webp",
        "image_alt": "Conjunto de placas solares negras sobre un techo inclinado de tejas",
        "action": {"label": "Ver el proceso", "href": "/proceso"},
        "source": "/proceso",
        "keywords": ("evaluacion", "condiciones", "consumo", "propiedad", "techo", "espacio", "respaldo", "datos"),
    },
    {
        "id": "paso-comprende-propuesta",
        "kind": "paso",
        "title": "Comprende la propuesta",
        "body": (
            "Revisa el diseño, alcance, costos y condiciones que se presenten. Una "
            "evaluación no implica aprobación de financiación ni contratación, y no promete "
            "ninguna cifra de ahorro."
        ),
        "points": (),
        "image": None,
        "image_alt": "",
        "action": {"label": "Ver preguntas frecuentes", "href": "/preguntas"},
        "source": "/proceso",
        "keywords": ("propuesta", "alcance", "costos", "condiciones", "financiacion", "contratacion", "diseno", "paso"),
    },
    {
        "id": "documentacion-aprobaciones",
        "kind": "paso",
        "title": "Documentación y aprobaciones",
        "body": (
            "Tu propuesta indica qué permisos y trámites aplican y quién gestiona cada uno. "
            "Los trámites dependen de tu propiedad y del sistema propuesto. Pregunta al "
            "equipo lo que no quede claro antes de aceptar la propuesta. Ninguna aprobación "
            "está asegurada de antemano."
        ),
        "points": (),
        "image": None,
        "image_alt": "",
        "action": {"label": "Ver preguntas frecuentes", "href": "/preguntas"},
        "source": "/proceso",
        "keywords": ("permisos", "tramites", "aprobaciones", "documentacion", "propuesta", "autoridad", "paso", "luma"),
    },
    {
        "id": "instalacion-etapas",
        "kind": "paso",
        "title": "Instalación y activación",
        "body": (
            "El equipo instala los componentes y realiza las verificaciones necesarias antes "
            "de la puesta en funcionamiento. El método de sujeción depende de tu techo y se "
            "te explica antes de instalar. El ritmo lo marca la seguridad, no la prisa."
        ),
        "points": (
            "Evaluación de la propiedad",
            "Preparación de la superficie",
            "Instalación de los componentes",
            "Verificación y puesta en funcionamiento",
        ),
        "image": None,
        "image_alt": "",
        "action": {"label": "Ver el proceso completo", "href": "/proceso"},
        "source": "/proceso",
        "keywords": ("instalacion", "instalar", "activacion", "etapas", "verificacion", "superficie", "componentes", "paso"),
    },
    {
        "id": "despues-instalacion",
        "kind": "paso",
        "title": "Después de la instalación",
        "body": (
            "Las garantías de los equipos y de la instalación, y los canales de asistencia, "
            "se entregan por escrito con tu propuesta. El monitoreo se hace con la "
            "aplicación del fabricante, según el equipo instalado; sus funciones dependen "
            "del modelo, de su configuración y de la región."
        ),
        "points": (),
        "image": None,
        "image_alt": "",
        "action": {"label": "Ver la aplicación", "href": "/soluciones"},
        "source": "/proceso",
        "keywords": ("despues", "asistencia", "monitoreo", "aplicacion", "soporte", "propuesta", "escrito", "paso"),
    },
    {
        "id": "pregunta-cuanto-cambia",
        "kind": "pregunta",
        "title": "¿Pueden decirme cuánto voy a ahorrar?",
        "body": (
            "Para estimarlo hay que revisar tu consumo, la producción esperada, las tarifas "
            "y las condiciones de la propuesta. El resultado cambia según cada hogar; una "
            "cifra de ahorro requiere evaluación y supuestos explícitos."
        ),
        "points": (),
        "image": None,
        "image_alt": "",
        "action": {"label": "Solicitar evaluación", "href": "/contacto#evaluacion"},
        "source": "/preguntas",
        "keywords": ("ahorro", "ahorrar", "cuanto", "estimar", "tarifas", "consumo", "cifra", "factura"),
    },
    {
        "id": "pregunta-respaldo-apagon",
        "kind": "pregunta",
        "title": "¿La energía solar me dará respaldo en un apagón?",
        "body": (
            "El respaldo depende del diseño, de la batería, de las cargas que deseas "
            "mantener y de la instalación. Un sistema conectado a la red no implica respaldo "
            "por sí solo. Confirma estas características en la propuesta que evalúes."
        ),
        "points": (),
        "image": None,
        "image_alt": "",
        "action": {"label": "Ver opciones de respaldo", "href": "/soluciones"},
        "source": "/preguntas",
        "keywords": ("apagon", "respaldo", "bateria", "red", "cargas", "solar", "luz", "interrupcion"),
    },
    {
        "id": "pregunta-despues-de-datos",
        "kind": "pregunta",
        "title": "¿Qué pasa después de dejar mis datos?",
        "body": (
            "La información del formulario se envía al titular para atender tu solicitud. "
            "Completarlo expresa interés y no confirma una cita. Si reservas un horario "
            "disponible desde el chat de coordinación, verás la confirmación cuando la cita "
            "quede registrada."
        ),
        "points": (),
        "image": None,
        "image_alt": "",
        "action": {"label": "Abrir el chat de coordinación", "href": "/chat"},
        "source": "/preguntas",
        "keywords": ("datos", "formulario", "cita", "confirmacion", "despues", "solicitud", "privacidad", "reservar"),
    },
    {
        "id": "pregunta-preparar-evaluacion",
        "kind": "pregunta",
        "title": "¿Qué debo preparar para la evaluación?",
        "body": (
            "Ten una idea de tu consumo, las características de la propiedad y tus "
            "prioridades. El equipo puede orientarte sobre los datos necesarios. No "
            "compartas documentos personales, cuentas ni información bancaria por el "
            "formulario o el chat."
        ),
        "points": (
            "Una idea de tu consumo y factura mensual",
            "Las características generales de tu propiedad",
            "Los equipos que quieres respaldar durante un apagón",
            "Tus preguntas sobre diseño, alcance y condiciones",
        ),
        "image": None,
        "image_alt": "",
        "action": {"label": "Ver el proceso", "href": "/proceso"},
        "source": "/preguntas",
        "keywords": ("preparar", "evaluacion", "consumo", "factura", "propiedad", "documentos", "tener", "mano"),
    },
    {
        "id": "pregunta-obliga-contratar",
        "kind": "pregunta",
        "title": "¿La evaluación me obliga a contratar?",
        "body": (
            "Una evaluación permite conversar sobre tus opciones. Cualquier contratación o "
            "financiación requiere una propuesta y condiciones que debes revisar por "
            "separado."
        ),
        "points": (),
        "image": None,
        "image_alt": "",
        "action": {"label": "Solicitar evaluación", "href": "/contacto#evaluacion"},
        "source": "/preguntas",
        "keywords": ("obliga", "contratar", "compromiso", "evaluacion", "contratacion", "financiacion", "propuesta", "opciones"),
    },
    {
        "id": "pregunta-atencion-equipo",
        "kind": "pregunta",
        "title": "¿Cómo solicito atención del equipo?",
        "body": (
            "Abre el chat de coordinación y elige «Hablar con el equipo». El equipo puede "
            "leer y responder en esa conversación; mantén el chat abierto o regresa desde el "
            "mismo navegador para consultar la respuesta."
        ),
        "points": (),
        "image": None,
        "image_alt": "",
        "action": {"label": "Abrir el chat de coordinación", "href": "/chat"},
        "source": "/preguntas",
        "keywords": ("atencion", "equipo", "humano", "persona", "hablar", "chat", "ayuda", "asesor"),
    },
    {
        "id": "equipo-team-caguas",
        "kind": "equipo",
        "title": "Team Caguas: orientación con contexto",
        "body": (
            "La conversación empieza por tu consumo, las características de tu propiedad y "
            "lo que necesitas resolver. No llegamos con una solución cerrada. Una evaluación "
            "permite revisar alternativas y condiciones."
        ),
        "points": (
            "Escuchar tu caso: consumo, propiedad y prioridades antes de recomendar",
            "Verificar: los datos que falten se confirman, no se asumen",
            "Explicar el alcance: diseño, costos y condiciones, en la propuesta",
        ),
        "image": _IMG + "residencia-paneles-puerto-rico.jpg",
        "image_alt": "Paneles solares sobre una residencia en Puerto Rico",
        "action": {"label": "Conocer al equipo", "href": "/equipo"},
        "source": "/equipo",
        "keywords": ("equipo", "team", "caguas", "asesores", "quienes", "orientacion", "escuchar", "nosotros"),
    },
    {
        "id": "contacto-directo",
        "kind": "contacto",
        "title": "Contacto directo con el equipo",
        "body": (
            "Joniel L. Martínez Rosario, Consultor Profesional con capacitación en sistemas "
            "solares. Escribe o llama para orientar tu caso; la evaluación se coordina con "
            "el equipo. Una llamada, correo o mensaje no confirma una cita."
        ),
        "points": (
            "Teléfono +1 (939) 210-4722",
            "Correo joniel.powersolar@gmail.com",
            "Sitio web www.powersolarpr.com",
        ),
        "image": _IMG + "joniel-martinez.jpg",
        "image_alt": "Joniel L. Martínez Rosario, Consultor Profesional",
        "action": {"label": "Llamar al equipo", "href": "tel:+19392104722"},
        "source": "/equipo",
        "keywords": ("telefono", "llamar", "correo", "email", "contacto", "joniel", "consultor", "sitio"),
    },
    {
        "id": "empresa-power-solar",
        "kind": "empresa",
        "title": "Sobre Power Solar",
        "body": (
            "Empresa netamente puertorriqueña, establecida en dos mil dieciocho, que forma "
            "parte de Power Group. Team Caguas es un equipo de ventas; no es un sitio "
            "oficial de Power Solar."
        ),
        "points": (
            "Power Group: soluciones de energía para hogares en Puerto Rico",
            "Líneas: hogar, apartamentos, comercial y techos",
        ),
        "image": None,
        "image_alt": "",
        "action": {"label": "Conocer la empresa", "href": "/empresa"},
        "source": "/empresa",
        "keywords": ("empresa", "power", "solar", "grupo", "puertorriquena", "historia", "mision", "quienes"),
    },
    {
        "id": "socios-tecnologicos",
        "kind": "empresa",
        "title": "Equipo Tesla y socios tecnológicos",
        "body": (
            "Power Solar, instalador certificado, instala los equipos Tesla: placas solares, "
            "inversores y baterías Powerwall. Los componentes de cada sistema se definen en "
            "la propuesta."
        ),
        "points": (
            "Tesla: placas solares, inversores y baterías Powerwall",
            "UNIRAC: sistemas de anclaje",
            "EcoFlow: baterías portátiles para apartamentos",
            "La marca de un equipo no determina por sí sola el diseño",
        ),
        "image": _IMG + "placa-solar-negra-producto.webp",
        "image_alt": "Placa solar negra de pie sobre un fondo blanco",
        "action": {"label": "Conocer la empresa", "href": "/empresa"},
        "source": "/empresa",
        "keywords": ("tesla", "unirac", "ecoflow", "socios", "marcas", "instalador", "certificado", "powerwall"),
    },
    {
        "id": "certificaciones-resumen",
        "kind": "certificacion",
        "title": "Certificaciones de los equipos Tesla",
        "body": (
            "Documentos del fabricante para los equipos Tesla que instala Team Caguas, con "
            "su número de referencia y su fecha, enlazados a energylibrary.tesla.com. Un "
            "certificado habla del producto, no de la instalación en tu propiedad."
        ),
        "points": (
            "Placas: IEC 61215, IEC 61730 y UL 61730",
            "Inversor: UL 1741 y UL 1699B",
            "Powerwall 3: UL 1741, UL 9540 y UL 1973",
        ),
        "image": None,
        "image_alt": "",
        "action": {"label": "Ver las certificaciones", "href": "/soluciones/certificaciones"},
        "source": "/soluciones/certificaciones",
        "keywords": ("certificaciones", "certificado", "normas", "tesla", "seguridad", "documentos", "laboratorio", "fabricante"),
    },
    {
        "id": "certificaciones-no-significan",
        "kind": "certificacion",
        "title": "Qué no dice un certificado",
        "body": (
            "Un laboratorio evaluó ese producto frente a una norma concreta, en una fecha "
            "concreta. No certifica la instalación en tu propiedad: el permiso y la "
            "inspección los hace la autoridad local. Tampoco dice cuánto vas a producir ni "
            "cuánto vas a ahorrar."
        ),
        "points": (
            "Cubre el producto que nombra el documento, no el sistema completo",
            "Las garantías del fabricante van por escrito con tu propuesta",
            "Qué equipos entran en tu sistema se define en la evaluación",
        ),
        "image": None,
        "image_alt": "",
        "action": {"label": "Ver las certificaciones", "href": "/soluciones/certificaciones"},
        "source": "/soluciones/certificaciones",
        "keywords": ("certificado", "norma", "significa", "limites", "instalacion", "permiso", "inspeccion", "ul"),
    },
    {
        "id": "evaluacion-gratuita",
        "kind": "contacto",
        "title": "Evaluación gratuita y sin compromiso",
        "body": (
            "Revisamos tu consumo, tu propiedad, el espacio disponible y tus necesidades de "
            "respaldo para orientarte con información clara. Sin compromiso: el resultado "
            "depende de tu consumo y de tu propiedad."
        ),
        "points": (
            "Envías tu solicitud por el formulario",
            "Coordinamos tu orientación energética",
            "Revisamos tu consumo y tus prioridades de respaldo",
        ),
        "image": _IMG + "techo-paneles-solares-hd.webp",
        "image_alt": "Paneles solares sobre el techo oscuro de una vivienda en un día soleado",
        "action": {"label": "Quiero evaluar mi hogar", "href": "/contacto#evaluacion"},
        "source": "/contacto",
        "keywords": ("evaluacion", "gratuita", "evaluar", "formulario", "solicitar", "compromiso", "hogar", "contacto"),
    },
    {
        "id": "citas-y-equipo",
        "kind": "contacto",
        "title": "Citas y atención del equipo",
        "body": (
            "En el chat de coordinación puedes consultar los horarios publicados por el "
            "equipo, reservar uno o pedir atención del equipo. La cita queda confirmada solo "
            "cuando el chat muestra su referencia."
        ),
        "points": (
            "Reservar un horario disponible",
            "Pedir atención del equipo",
            "Solicitar que se detenga el contacto",
            "Pedir la revisión de tus datos; requiere revisión humana",
        ),
        "image": None,
        "image_alt": "",
        "action": {"label": "Abrir el chat de coordinación", "href": "/chat"},
        "source": "/contacto",
        "keywords": ("cita", "citas", "reservar", "horario", "chat", "equipo", "baja", "privacidad"),
    },
    {
        "id": "centros-servicio",
        "kind": "contacto",
        "title": "Centros de servicio de Power Solar",
        "body": (
            "Ubicaciones que publica Power Solar en su sitio oficial: San Juan, Bayamón, "
            "Caguas, Fajardo, Guayama, Ponce, Yauco, Mayagüez, Moca, Hatillo e Isabela. "
            "Confirma dirección y horario antes de visitar."
        ),
        "points": (),
        "image": _IMG + "mapa-centros-servicio-power-solar.png",
        "image_alt": "Mapa de Puerto Rico con los centros de servicio de Power Solar",
        "action": {"label": "Ir a Contacto", "href": "/contacto"},
        "source": "/contacto",
        "keywords": ("centros", "servicio", "ubicaciones", "oficinas", "direccion", "visitar", "caguas", "tienda"),
    },
)

BY_ID = {card["id"]: card for card in CARDS}
