"""Tarjetas en /ia: el modelo elige, el catálogo escribe.

El contenido del sitio vive en ``cards.CARDS``, escrito de antemano. El modelo solo
puede señalar una tarjeta con ``[[tarjeta:id]]``; la marca se retira de su texto
antes de validarlo, un id que no está en el catálogo se descarta, y si el modelo no
eligió ninguna, ``pick`` elige por reglas a partir de lo que preguntó la persona.
Así una tarjeta nunca trae una garantía, un precio o un plazo que el modelo
inventó: su texto es siempre el del sitio.
"""
import re
import unicodedata

MAX_CARDS = 2
MARK = re.compile(r"\[\[\s*tarjeta\s*:\s*([A-Za-z][A-Za-z-]{0,60})\s*\]\]", re.I)


def catalog():
    from .cards import CARDS
    return CARDS


def by_id():
    from .cards import BY_ID
    return BY_ID


def plain(value):
    text = unicodedata.normalize("NFD", str(value or "").lower())
    return "".join(char for char in text if unicodedata.category(char) != "Mn")


def extract(text, start=0):
    """Quita de text[start:] las marcas completas. Devuelve (texto, ids conocidos, retención).

    ``retención`` es el índice de una marca empezada y aún sin cerrar (o None): el
    texto a partir de ahí no se publica hasta saber si era una marca.
    """
    known = by_id()
    found = []

    def take(match):
        card = match.group(1).lower()
        if card in known and card not in found:
            found.append(card)
        return ""

    head, rest = text[:start], text[start:]
    rest = MARK.sub(take, rest)
    hold = None
    opening = rest.rfind("[[")
    if opening != -1 and "]]" not in rest[opening:]:
        hold = start + opening
    return head + rest, found, hold


def scrub(text):
    """Texto final sin marcas ni restos de una marca sin cerrar."""
    text = MARK.sub("", text)
    text = re.sub(r"\[\[[^\]\n]*\]?\]?", "", text)
    text = re.sub(r"[ \t]+\n", "\n", text)
    # Solo por la derecha: este texto puede ser la cola de una respuesta ya
    # publicada en parte, y su espacio inicial separa dos frases.
    return re.sub(r"\n{3,}", "\n\n", text).rstrip()


# Momentos de venta consultiva: cuando la persona duda, objeta o pide un siguiente
# paso, la tarjeta que toca es la de ese paso, no la que más palabras comparte.
# Van por delante del puntaje por palabras clave. Texto sin tildes y en minúscula.
INTENTS = (
    (re.compile(r"\b(?:llam\w*|hablar con|una persona|alguien del equipo|asesor\w*|cita|reserv\w*|agend\w*)"),
     ("citas-y-equipo",)),
    (re.compile(r"\bcertific\w*|\bnormas?\b|\bhomologad\w*"), ("certificaciones-resumen",)),
    (re.compile(r"\b(?:apagon\w*|se va la luz|se fue la luz|sin luz|respaldo)\b"), ("respaldo-energetico",)),
    (re.compile(r"\b(?:car[oa]s?|cuesta|costo\w*|precio\w*|cotiz\w*|presupuesto|pagar|financ\w*)\b"),
     ("evaluacion-gratuita", "pregunta-cuanto-cambia")),
    (re.compile(r"\b(?:conviene|recomiend\w*|vale la pena|no se si|me sirve|que hago)\b"),
     ("evaluacion-gratuita",)),
    (re.compile(r"\b(?:compar\w*|otra compania|competencia|otra empresa)\b"),
     ("empresa-power-solar", "evaluacion-gratuita")),
)


def _stem(key):
    """Raíz para comparar plurales y género: quita una vocal o «s» final si quedan ≥5 letras."""
    if len(key) >= 6 and key[-1] in "aeios":
        return key[:-1]
    return None


def _matches(key, message, words):
    if " " in key:
        return key in message
    stem = _stem(key)
    return any(word == key or (stem and word.startswith(stem)) for word in words)


def pick(incoming, reply=""):
    """Elige por reglas: primero la intención de venta, después las palabras clave.

    Cada palabra clave pesa según lo rara que es en el catálogo: «placas» aparece en
    muchas tarjetas y apenas distingue; «certificado», en pocas, y decide.
    """
    message = plain(incoming)
    words = set(re.findall(r"[a-z]+", message))
    if not words:
        return []
    known = by_id()
    chosen = []
    for pattern, ids in INTENTS:
        if pattern.search(message):
            for card in ids:
                if card in known and card not in chosen:
                    chosen.append(card)
        if len(chosen) >= MAX_CARDS:
            return chosen[:MAX_CARDS]
    cards = catalog()
    frequency = {}
    for card in cards:
        for keyword in {plain(k) for k in card.get("keywords", ())}:
            frequency[keyword] = frequency.get(keyword, 0) + 1
    scored = []
    for order, card in enumerate(cards):
        score = 0.0
        for keyword in {plain(k) for k in card.get("keywords", ())}:
            if _matches(keyword, message, words):
                score += (2.0 if " " in keyword else 1.0) / frequency[keyword]
        if score and card["id"] not in chosen:
            scored.append((-score, order, card["id"]))
    scored.sort()
    chosen.extend(card for _, _, card in scored)
    return chosen[:MAX_CARDS]


def stored_mark(card_id):
    return "[[tarjeta:" + card_id + "]]"


def marks(ids):
    return "\n\n".join(stored_mark(card) for card in ids)


def public(card):
    """Lo que viaja al navegador: solo campos de presentación."""
    return {
        "id": card["id"],
        "kind": card["kind"],
        "title": card["title"],
        "body": card["body"],
        "points": list(card.get("points") or ()),
        "image": card.get("image"),
        "image_alt": card.get("image_alt") or "",
        "action": card.get("action"),
    }


def public_catalog():
    return [public(card) for card in catalog()]


def rule():
    """Instrucción del prompt: la lista corta de tarjetas que el modelo puede mostrar."""
    # El título orienta al modelo, salvo si trae «ahorrar» o «garantía»: voice.py
    # le prohíbe esas palabras y ponérselas delante en el prompt las invitaría.
    def label(card):
        if re.search(r"ahorr|garant", plain(card["title"])):
            return card["id"]
        return card["id"] + " (" + card["title"] + ")"

    listing = "; ".join(label(card) for card in catalog())
    return (
        " Puedes mostrar tarjetas con información verificada del sitio de Power Solar. Si una "
        "ayuda a la persona, escribe al final de tu respuesta, cada una en su propia línea, "
        "[[tarjeta:id]], como máximo dos, y no repitas en el texto lo que ya dice la tarjeta. "
        "Usa solo estos id: " + listing + "."
    )
