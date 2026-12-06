"""Tarjetas de /ia: el modelo elige, el catálogo escribe.

Lo que se protege aquí: que una marca [[tarjeta:id]] nunca llegue al visitante como
texto ni pase por el validador, que un id inventado no pinte nada, y que el texto de
las tarjetas —que sustituye al sitio— no traiga lo que el validador le prohíbe al
modelo.
"""
import re
from pathlib import Path

import pytest

from reigel import ai_chat, card_select
from reigel.cards import BY_ID, CARDS

ROOT = Path(__file__).resolve().parents[1]
KINDS = {"inicio", "empresa", "solucion", "paso", "pregunta", "equipo", "certificacion", "contacto"}
FORBIDDEN = re.compile(
    r"garantiz|sin riesgo|\bprecios?\b|\boferta|promoci[oó]n|descuento|incentivo|mensualidad|"
    r"\bcuesta\b|\bgratis\b|financiamiento aprobado|aprobaci[oó]n (?:inmediata|garantizada)",
    re.I,
)


def first_card():
    return CARDS[0]["id"]


# ---- El catálogo ---------------------------------------------------------------

def test_the_catalog_has_unique_ids_and_known_kinds():
    assert 20 <= len(CARDS) <= 40
    assert len(BY_ID) == len(CARDS)
    for card in CARDS:
        assert re.fullmatch(r"[a-z][a-z-]*", card["id"]), card["id"]
        assert card["kind"] in KINDS, card["id"]
        assert card["title"] and len(card["title"]) <= 60, card["id"]
        assert card["body"] and len(card["body"]) <= 320, card["id"]
        assert len(card.get("points") or ()) <= 4, card["id"]
        assert card.get("source", "").startswith("/"), card["id"]
        assert card.get("keywords"), card["id"]


def test_card_text_never_promises_what_the_model_may_not():
    for card in CARDS:
        text = " ".join([card["title"], card["body"], *(card.get("points") or ())])
        assert not FORBIDDEN.search(text), (card["id"], FORBIDDEN.search(text).group(0))


def test_every_card_image_exists():
    for card in CARDS:
        if card.get("image"):
            assert card["image"].startswith("/static/"), card["id"]
            path = ROOT / "frontend" / card["image"][len("/static/"):]
            assert path.is_file(), (card["id"], card["image"])
            assert card.get("image_alt"), card["id"]


def test_no_card_action_points_at_a_retired_page():
    # Una acción a una página retirada rebotaría a /ia con otra tarjeta: un círculo.
    from reigel.seo import LEGACY_PAGES

    for card in CARDS:
        href = (card.get("action") or {}).get("href", "")
        assert href.split("#")[0].split("?")[0] not in LEGACY_PAGES, (card["id"], href)


def test_card_actions_only_go_to_safe_destinations():
    for card in CARDS:
        action = card.get("action")
        if not action:
            continue
        href = action["href"]
        assert action["label"], card["id"]
        assert re.match(r"/(?!/)|tel:|mailto:|https://", href), (card["id"], href)


def test_the_two_next_step_cards_exist():
    # Desde el 6 dic 2026 no hay página de contacto que enmarque el formulario: la
    # tarjeta de evaluación abre el formulario de Google en su propia pestaña.
    assert BY_ID["evaluacion-gratuita"]["action"]["href"].startswith("https://docs.google.com/forms/")
    assert BY_ID["citas-y-equipo"]["action"]["href"] == "/chat"


# ---- El protocolo ----------------------------------------------------------------

def test_a_complete_mark_leaves_the_text_and_is_recorded():
    card = first_card()
    text, found, hold = card_select.extract("Te cuento lo básico.\n[[tarjeta:" + card + "]]")
    assert "[[" not in text
    assert found == [card]
    assert hold is None


def test_an_invented_id_is_dropped():
    text, found, _ = card_select.extract("Hola. [[tarjeta:descuento-especial]]")
    assert found == []
    assert "[[" not in text


def test_a_mark_still_arriving_holds_the_text_behind_it():
    text, found, hold = card_select.extract("Hola. [[tarje", 0)
    assert hold == text.index("[[")
    assert found == []


def test_the_stream_never_shows_a_mark_split_across_chunks():
    card = first_card()
    output = ai_chat.WorkspaceOutput("¿Qué es una batería de respaldo?")
    shown = ""
    for piece in ["La batería guarda energía para usarla después. ", "[[tarj", "eta:" + card + "]]", "\n"]:
        shown += output.feed(piece)
    tail, closing, final = output.finish()
    shown += tail + closing
    assert "[[" not in shown and "tarjeta" not in shown
    assert "[[" not in final
    assert output.cards == [card]


def test_without_a_model_mark_the_rules_pick_a_card():
    output = ai_chat.WorkspaceOutput("¿Qué pasa con mi casa en un apagón? ¿Sirve una batería?")
    output.feed("Una batería guarda energía para cuando falta la luz. ")
    output.finish()
    assert output.cards, "el selector por reglas no eligió ninguna tarjeta"
    assert all(card in BY_ID for card in output.cards)


def test_at_most_two_cards_per_reply():
    ids = [card["id"] for card in CARDS[:4]]
    output = ai_chat.WorkspaceOutput("Hola")
    output.feed("Te dejo información. " + " ".join("[[tarjeta:" + card + "]]" for card in ids) + "\n")
    output.finish()
    assert output.cards == ids[:card_select.MAX_CARDS]


def test_a_greeting_alone_gets_no_card():
    assert card_select.pick("hola") == []


def test_the_prompt_lists_every_card_id():
    rule = card_select.rule()
    for card in CARDS:
        assert card["id"] in rule


def test_the_local_models_never_get_the_card_list(monkeypatch):
    # Medido el 6 dic 2026: con la lista, llama3.2:3b y qwen2.5:3b no marcaron ni una
    # tarjeta en 24 respuestas. Solo gastaba ventana; en la ruta local elige `pick`.
    monkeypatch.setattr(ai_chat, "ia_api_enabled", lambda: False)
    messages = ai_chat.workspace_messages([], "¿Qué es Powerwall?")
    assert "[[tarjeta:" not in messages[0]["content"]


def test_the_workspace_prompt_still_fits_with_the_card_list(monkeypatch):
    monkeypatch.setattr(ai_chat, "ia_api_enabled", lambda: True)
    _, history, options = ai_chat._workspace_settings()
    turns = [{"role": "user" if index % 2 == 0 else "assistant",
              "text": ("Turno anterior del espacio de IA. " * 20)[:360]} for index in range(history)]
    messages = ai_chat.workspace_messages(turns, "a" * 4000, "Evidencia verificada. " * 40)
    total = sum(len(str(item.get("content", ""))) for item in messages)
    assert "[[tarjeta:id]]" in messages[0]["content"]
    assert ai_chat.prompt_fits(total, options["num_ctx"], options["num_predict"]), total


def test_public_card_carries_only_presentation_fields():
    data = card_select.public(CARDS[0])
    assert set(data) == {"id", "kind", "title", "body", "points", "image", "image_alt", "action"}


@pytest.mark.parametrize("message", ["¿Cuánto cuesta?", "Quiero evaluar mi casa"])
def test_picked_cards_always_exist(message):
    assert all(card in BY_ID for card in card_select.pick(message))


def test_every_intent_points_at_real_cards():
    for _, ids in card_select.INTENTS:
        for card in ids:
            assert card in BY_ID, card


@pytest.mark.parametrize("message, first", [
    ("Me interesa pero me parece muy caro", "evaluacion-gratuita"),
    ("No sé si esto de verdad me conviene", "evaluacion-gratuita"),
    ("Quiero que me llamen", "citas-y-equipo"),
    ("¿Puedo hablar con alguien del equipo?", "citas-y-equipo"),
    ("¿Las placas son certificadas?", "certificaciones-resumen"),
    ("¿Funciona la nevera en un apagón?", "respaldo-energetico"),
    ("¿Qué es la medición neta?", "medicion-neta"),
    ("¿Qué son las Power Zones?", "power-zones"),
])
def test_the_sales_moment_decides_the_first_card(message, first):
    assert card_select.pick(message)[0] == first


def test_a_stem_does_not_match_a_different_word():
    # «parece» no es «pared», y «power» no es «Powerwall».
    assert "powerwall-sistema-completo" not in card_select.pick("Me parece interesante")
