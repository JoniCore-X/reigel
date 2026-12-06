"""Every promise of booking or human attention leads to the surface that performs it.

/ and /ia answer with the generative model and register no booking, human
handover, opt-out or privacy request. Those flows exist only in /chat
(WebChat + conversation.py). Text that offers them must link to /chat.
"""
import re
from html.parser import HTMLParser

import pytest
from fastapi.testclient import TestClient

from reigel import ai_chat
from reigel.api import create_app

TEAM_LABEL = "Citas y equipo"
# Wording that offers an action only /chat can perform.
COMMERCIAL_PROMISE = re.compile(
    r"reserv|hablar con el equipo|atención del equipo|horarios? disponibles?|coordinaci[oó]n de citas", re.I
)


class Links(HTMLParser):
    def __init__(self, content):
        super().__init__()
        self.links = []
        self.chat_openers = []
        self._link = None
        self.feed(content)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if "data-open-chat" in attrs:
            self.chat_openers.append(attrs)
        if tag == "a":
            self._link = {"href": attrs.get("href"), "attrs": attrs, "text": ""}

    def handle_data(self, data):
        if self._link is not None:
            self._link["text"] += data

    def handle_endtag(self, tag):
        if tag == "a" and self._link is not None:
            self._link["text"] = " ".join(self._link["text"].split())
            self.links.append(self._link)
            self._link = None


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr("reigel.api.load_environment", lambda path=None: None)
    monkeypatch.setenv("REIGEL_ENV", "local")
    monkeypatch.delenv("SITE_URL", raising=False)
    return TestClient(create_app(tmp_path / "actions.sqlite3"))


def test_cards_that_offer_booking_or_humans_lead_to_chat():
    """Desde el 6 dic 2026 el texto del sitio vive en las tarjetas de /ia. La regla es
    la de siempre: lo que ofrece una cita o atención humana lleva a /chat, que es donde
    se hace; /ia no reserva ni deriva."""
    from reigel.cards import CARDS

    promising = []
    for card in CARDS:
        text = " ".join([card["title"], card["body"], *(card.get("points") or ())])
        if COMMERCIAL_PROMISE.search(text):
            promising.append(card["id"])
            assert (card.get("action") or {}).get("href") == "/chat", card["id"]
    assert promising, "alguna tarjeta tiene que llevar a citas y equipo"


def test_chat_page_keeps_the_booking_and_human_actions(client):
    page = client.get("/chat").text
    assert "data-chat-book" in page and "data-chat-human" in page and 'id="chat-book-form"' in page


@pytest.mark.parametrize("path", ["/", "/ia"])
def test_ia_offers_an_explicit_route_to_booking_and_humans(client, path):
    page = client.get(path).text
    parsed = Links(page)
    team = [link for link in parsed.links if link["href"] == "/chat"]
    assert {link["text"] for link in team} >= {TEAM_LABEL}
    assert any(link["attrs"].get("role") == "menuitem" for link in team)
    assert any(link["attrs"].get("id") == "ia-team" for link in team)
    assert "no registra esas solicitudes" in page


def test_ia_never_offers_a_review_it_cannot_register():
    # The replacement used when a reply is withheld points to the real route
    # instead of offering an in-conversation review by the team.
    assert TEAM_LABEL in ai_chat.SAFE_REPLACEMENT
    assert "¿Quieres que el equipo" not in ai_chat.SAFE_REPLACEMENT
    ai_chat.validate_workspace_reply(ai_chat.SAFE_REPLACEMENT, verified=False)


def test_workspace_prompt_sends_commercial_requests_to_the_real_flow():
    prompt = ai_chat.workspace_instructions()
    assert TEAM_LABEL in prompt
    for request in ("reservar", "hablar con una persona", "dejar de recibir mensajes", "sus datos"):
        assert request in prompt
