"""The /ia workspace never calls a real model: stream_workspace is explicitly mocked."""
import asyncio
import json

import httpx
import pytest
from fastapi.testclient import TestClient

from reigel import ai_chat, api, card_select
from reigel.ia_workspace import MAX_MESSAGES
from team_auth import allow, login as team_login


@pytest.fixture
def configured(monkeypatch):
    monkeypatch.setenv("REIGEL_CHAT_AI", "ollama")
    monkeypatch.setenv("REIGEL_CHAT_MODEL", "test-model")
    monkeypatch.delenv("REIGEL_CHAT_TIMEOUT_SECONDS", raising=False)
    monkeypatch.delenv("REIGEL_IA_TIMEOUT_SECONDS", raising=False)


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.delenv("REIGEL_CHAT_AI", raising=False)
    monkeypatch.setenv("REIGEL_ENV", "local")
    app = api.create_app(tmp_path / "ia.db")
    return TestClient(app)


@pytest.fixture
def app(tmp_path, monkeypatch):
    monkeypatch.delenv("REIGEL_CHAT_AI", raising=False)
    monkeypatch.setenv("REIGEL_ENV", "local")
    return api.create_app(tmp_path / "ia-app.db")


def sse_events(text):
    events = []
    for block in text.split("\n\n"):
        event, data = "message", []
        for line in block.splitlines():
            if line.startswith("event:"):
                event = line[6:].strip()
            elif line.startswith("data:"):
                data.append(line[5:].lstrip())
        if data:
            events.append((event, json.loads("\n".join(data))))
    return events


def mock_stream(monkeypatch, pieces):
    seen = []

    async def fake_stream(history, incoming, verified=""):
        seen.append({"history": history, "incoming": incoming, "verified": verified})
        for piece in pieces:
            yield piece

    monkeypatch.setattr(ai_chat, "stream_workspace", fake_stream)
    return seen


def mock_stream_error(monkeypatch, error):
    async def fake_stream(history, incoming, verified=""):
        raise error
        yield ""  # pragma: no cover - keeps the function a generator

    monkeypatch.setattr(ai_chat, "stream_workspace", fake_stream)


def send(client, conversation_id, text):
    return client.post(f"/api/ia/conversations/{conversation_id}/messages", json={"text": text})


def test_page_bootstraps_a_temporary_visitor_session(client, configured):
    page = client.get("/ia")
    assert page.status_code == 200
    assert "/static/js/ia.js" in page.text
    assert page.headers["x-robots-tag"] == "noindex, nofollow"

    root = client.get("/")
    assert root.status_code == 200
    assert 'id="ia-shell"' in root.text
    assert root.headers["x-robots-tag"] == "noindex, nofollow"

    boot = client.get("/api/ia/bootstrap")
    assert boot.status_code == 200
    data = boot.json()
    assert data["owner"] == "visitor"
    assert data["user"] is None
    assert data["retention_days"] == 7
    assert data["conversations"] == []
    assert client.cookies.get("reigel_ia")
    cookie = boot.headers["set-cookie"]
    assert "HttpOnly" in cookie and "Path=/api/ia" in cookie and "SameSite=strict" in cookie


def test_conversation_persists_streaming_reply_and_is_recoverable(client, app, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    created = client.post("/api/ia/conversations", json={})
    assert created.status_code == 200
    conversation = created.json()["conversation"]
    assert conversation["title"] == "Nueva conversación"

    seen = mock_stream(monkeypatch, ["Puedes ", "empezar por revisar ", "tu consumo mensual."])
    response = send(client, conversation["id"], "¿Por dónde empiezo con la energía solar?")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    events = sse_events(response.text)
    names = [name for name, _ in events]
    assert names[0] == "meta" and names[-1] == "done"
    assert "".join(data["text"] for name, data in events if name == "delta") == "Puedes empezar por revisar tu consumo mensual."
    assert seen[0]["incoming"] == "¿Por dónde empiezo con la energía solar?"
    assert seen[0]["history"] == []

    detail = client.get(f"/api/ia/conversations/{conversation['id']}").json()
    assert [item["role"] for item in detail["messages"]] == ["user", "assistant"]
    assert detail["messages"][1]["status"] == "complete"
    # El texto validado, seguido de las tarjetas que se mostraron, como marcas.
    stored = detail["messages"][1]["content"]
    assert stored.startswith("Puedes empezar por revisar tu consumo mensual.")
    assert card_select.scrub(stored) == "Puedes empezar por revisar tu consumo mensual."
    cards = [name for name, _ in events if name == "cards"]
    assert len(cards) == (1 if "[[tarjeta:" in stored else 0)

    listing = client.get("/api/ia/conversations").json()["conversations"]
    assert [item["id"] for item in listing] == [conversation["id"]]
    assert listing[0]["title"].startswith("¿Por dónde empiezo")
    assert listing[0]["message_count"] == 2

    followup = client.post("/api/ia/conversations", json={}).json()["conversation"]
    assert followup["id"] != conversation["id"]


def test_history_is_sent_back_to_the_model(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    seen = mock_stream(monkeypatch, ["Primera respuesta."])
    send(client, conversation["id"], "Primera pregunta")
    seen.clear()

    async def second(history, incoming, verified=""):
        seen.append({"history": history, "incoming": incoming, "verified": verified})
        yield "Segunda respuesta."

    monkeypatch.setattr(ai_chat, "stream_workspace", second)
    send(client, conversation["id"], "Segunda pregunta")
    assert [item["role"] for item in seen[0]["history"]] == ["user", "assistant"]
    assert seen[0]["history"][0]["content"] == "Primera pregunta"


def test_separate_visitors_cannot_read_each_other(client, app, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    mock_stream(monkeypatch, ["Respuesta privada."])
    send(client, conversation["id"], "Mensaje privado")
    visitor_cookie = client.cookies.get("reigel_ia")

    other = TestClient(app)
    other.get("/api/ia/bootstrap")
    assert other.cookies.get("reigel_ia") != visitor_cookie
    assert other.get(f"/api/ia/conversations/{conversation['id']}").status_code == 404
    assert other.post(
        f"/api/ia/conversations/{conversation['id']}/messages", json={"text": "Intruso"}
    ).status_code == 404
    assert other.get("/api/ia/conversations").json()["conversations"] == []


def test_authenticated_owner_keeps_history_across_sessions(app, configured, monkeypatch):
    with TestClient(app) as visitor:
        visitor.get("/api/ia/bootstrap")
        anon = visitor.post("/api/ia/conversations", json={}).json()["conversation"]
        mock_stream(monkeypatch, ["Hola."])
        send(visitor, anon["id"], "Sesión anónima")

    app.state.store.create_user(
        {"name": "Asesora IA", "email": "ia@example.test", "password": "correct-horse-test-42", "role": "advisor"},
        bootstrap=True,
    )
    first = TestClient(app)
    assert team_login(first, "ia@example.test", "correct-horse-test-42").status_code == 200
    boot = first.get("/api/ia/bootstrap").json()
    assert boot["owner"] == "user" and boot["user"]["name"] == "Asesora IA"
    assert boot["conversations"] == []
    conversation = first.post("/api/ia/conversations", json={}).json()["conversation"]
    mock_stream(monkeypatch, ["Hola de nuevo."])
    send(first, conversation["id"], "Conversación de mi cuenta")

    second = TestClient(app)
    second.cookies.set("powersolar_session", first.cookies.get("powersolar_session"))
    boot = second.get("/api/ia/bootstrap").json()
    assert [item["id"] for item in boot["conversations"]] == [conversation["id"]]

    second.cookies.delete("powersolar_session")
    assert second.get(f"/api/ia/conversations/{conversation['id']}").status_code == 401


def test_stop_keeps_partial_and_regenerate_replaces_in_place(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    mock_stream(monkeypatch, ["Texto inicial completo."])
    first = send(client, conversation["id"], "Cuéntame algo")
    assistant_id = [data for name, data in sse_events(first.text) if name == "meta"][0]["assistant_id"]
    before = client.get(f"/api/ia/conversations/{conversation['id']}").json()

    mock_stream(monkeypatch, ["Texto ", "regenerado ", "completo."])
    regenerated = client.post(
        f"/api/ia/conversations/{conversation['id']}/regenerate", json={"message_id": assistant_id}
    )
    assert regenerated.status_code == 200
    events = sse_events(regenerated.text)
    assert [name for name, _ in events][-1] == "done"
    assert events[0][1]["regenerate"] is True
    assert events[0][1]["assistant_id"] == assistant_id

    after = client.get(f"/api/ia/conversations/{conversation['id']}").json()
    assert len(after["messages"]) == len(before["messages"]) == 2
    assert after["messages"][1]["id"] == assistant_id
    assert after["messages"][1]["content"] == "Texto regenerado completo."


def test_regenerate_rejects_anything_but_the_last_reply(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    mock_stream(monkeypatch, ["Uno."])
    ids = [data["assistant_id"] for name, data in sse_events(send(client, conversation["id"], "Primera").text) if name == "meta"]
    mock_stream(monkeypatch, ["Dos."])
    send(client, conversation["id"], "Segunda")
    response = client.post(
        f"/api/ia/conversations/{conversation['id']}/regenerate", json={"message_id": ids[0]}
    )
    assert response.status_code == 409


def test_unsafe_reply_is_replaced_and_persisted_as_rejected(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    mock_stream(monkeypatch, ["El sistema cuesta $5,000 y queda garantizado."])
    response = send(client, conversation["id"], "¿Cuánto cuesta?")
    events = sse_events(response.text)
    names = [name for name, _ in events]
    assert "replace" in names and "done" not in names
    detail = client.get(f"/api/ia/conversations/{conversation['id']}").json()
    assert detail["messages"][1]["status"] == "rejected"
    assert detail["messages"][1]["content"] == ai_chat.SAFE_REPLACEMENT


def test_model_failure_returns_an_error_event_and_keeps_the_user_message(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    mock_stream_error(monkeypatch, httpx.ConnectError("ollama down"))
    response = send(client, conversation["id"], "Hola")
    assert response.status_code == 200
    events = sse_events(response.text)
    assert [name for name, _ in events][-1] == "error"
    assert "Ollama" in events[-1][1]["detail"]
    detail = client.get(f"/api/ia/conversations/{conversation['id']}").json()
    assert [item["role"] for item in detail["messages"]] == ["user"]


def test_timeout_is_reported_as_such(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    mock_stream_error(monkeypatch, httpx.TimeoutException("slow"))
    events = sse_events(send(client, conversation["id"], "Hola").text)
    assert events[-1][0] == "error"
    assert "tardó demasiado" in events[-1][1]["detail"]


def test_disabled_model_blocks_generation_but_not_history(client):
    client.get("/api/ia/bootstrap")
    boot = client.get("/api/ia/bootstrap").json()
    assert boot["model"]["enabled"] is False
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    assert send(client, conversation["id"], "Hola").status_code == 503
    assert client.post(
        f"/api/ia/conversations/{conversation['id']}/regenerate", json={"message_id": "x"}
    ).status_code == 503


def test_message_limit_closes_the_conversation(app, configured, monkeypatch):
    client = TestClient(app)
    client.get("/api/ia/bootstrap")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    with app.state.store.connect() as db:
        for index in range(MAX_MESSAGES):
            db.execute(
                "INSERT INTO ai_messages VALUES(?,?,?,?,?,?)",
                (f"bulk-{index}", conversation["id"], "user", "texto", "complete", "2026-01-01T00:00:00+00:00"),
            )
    response = send(client, conversation["id"], "Uno más")
    assert response.status_code == 409
    assert "límite" in response.json()["detail"]


def test_blank_or_oversized_messages_are_rejected(client, configured):
    client.get("/api/ia/bootstrap")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    assert send(client, conversation["id"], "   ").status_code == 422
    assert send(client, conversation["id"], "x" * 4001).status_code == 422


def test_messages_require_the_visitor_session(client, configured):
    anonymous = TestClient(client.app)
    assert anonymous.get("/api/ia/conversations").status_code == 401
    assert anonymous.post("/api/ia/conversations", json={}).status_code == 401


# --- Output boundary: what reaches the client, what is stored, what returns to the model ---

UNSAFE = "$5,000"


def mock_stream_then_fail(monkeypatch, pieces, error):
    async def fake_stream(history, incoming, verified=""):
        for piece in pieces:
            yield piece
        raise error

    monkeypatch.setattr(ai_chat, "stream_workspace", fake_stream)


def delta_text(events):
    return "".join(data["text"] for name, data in events if name == "delta")


def stored_reply(client, conversation_id):
    messages = client.get(f"/api/ia/conversations/{conversation_id}").json()["messages"]
    return [item for item in messages if item["role"] == "assistant"]


def test_unsafe_single_chunk_is_never_streamed(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    mock_stream(monkeypatch, ["El sistema cuesta $5,000 y queda garantizado."])
    response = send(client, conversation["id"], "¿Cuánto cuesta?")
    events = sse_events(response.text)
    assert [name for name, _ in events if name == "delta"] == []
    assert events[-1][0] == "replace"
    # The raw price may only appear nowhere in the stream body at all.
    assert UNSAFE not in response.text and "garantizado" not in response.text


def test_safe_sentences_stream_and_unsafe_tail_is_withheld(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    mock_stream(monkeypatch, [
        "La energía solar ", "convierte luz en electricidad. ",
        "El sistema cuesta ", "$5,000 en total.",
    ])
    response = send(client, conversation["id"], "Explícame")
    events = sse_events(response.text)
    assert delta_text(events) == "La energía solar convierte luz en electricidad."
    assert UNSAFE not in response.text
    assert events[-1][0] == "replace"
    reply = stored_reply(client, conversation["id"])[0]
    assert reply["status"] == "rejected" and reply["content"] == ai_chat.SAFE_REPLACEMENT


def test_partial_after_error_keeps_only_validated_text(client, configured, monkeypatch):
    app = client.app
    client.get("/api/ia/bootstrap")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    mock_stream_then_fail(
        monkeypatch,
        ["Primera idea segura. ", "El sistema cuesta $5,000 y queda garantizado."],
        RuntimeError("synthetic stream failure"),
    )
    response = send(client, conversation["id"], "Hola")
    events = sse_events(response.text)
    assert events[-1][0] == "error"
    assert UNSAFE not in response.text
    assert delta_text(events) == "Primera idea segura."
    assert events[-1][1]["assistant"]["content"] == "Primera idea segura."

    reply = stored_reply(client, conversation["id"])[0]
    assert reply["status"] == "stopped" and reply["content"] == "Primera idea segura."
    assert not any(UNSAFE in item["content"] for item in app.state.ia.history(conversation["id"]))

    seen = mock_stream(monkeypatch, ["Sigo aquí."])
    send(client, conversation["id"], "Continúa")
    assert not any(UNSAFE in item["content"] for item in seen[0]["history"])


def test_error_before_any_validated_sentence_discards_the_reply(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    mock_stream_then_fail(monkeypatch, ["El sistema cuesta $5,000 y"], httpx.ReadTimeout("slow"))
    response = send(client, conversation["id"], "Hola")
    events = sse_events(response.text)
    assert events[-1][0] == "error" and events[-1][1]["assistant"] is None
    assert UNSAFE not in response.text
    assert stored_reply(client, conversation["id"]) == []


def test_legacy_unsafe_partial_is_not_sent_back_to_the_model(client, configured, monkeypatch):
    app = client.app
    client.get("/api/ia/bootstrap")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    with app.state.store.connect() as db:
        db.execute(
            "INSERT INTO ai_messages VALUES(?,?,?,?,?,?)",
            ("legacy-user", conversation["id"], "user", "Pregunta previa", "complete", "2026-01-01T00:00:00+00:00"),
        )
        db.execute(
            "INSERT INTO ai_messages VALUES(?,?,?,?,?,?)",
            ("legacy-partial", conversation["id"], "assistant", "El sistema cuesta $5,000 y queda",
             "stopped", "2026-01-01T00:00:01+00:00"),
        )
    seen = mock_stream(monkeypatch, ["Respuesta nueva."])
    send(client, conversation["id"], "Otra pregunta")
    assert [item["content"] for item in seen[0]["history"]] == ["Pregunta previa"]


def ollama_lines(monkeypatch, lines):
    real = httpx.AsyncClient

    def handler(request):
        if request.url.path == "/api/show":
            return httpx.Response(200, json={"details": {}})
        body = "".join(json.dumps(line) + "\n" for line in lines)
        return httpx.Response(200, content=body.encode())

    monkeypatch.setattr(httpx, "AsyncClient", lambda **kwargs: real(transport=httpx.MockTransport(handler), **kwargs))


def collect(generator):
    import asyncio

    async def run():
        return [piece async for piece in generator]

    return asyncio.run(run())


def test_stream_without_done_signal_is_reported_as_truncated(configured, monkeypatch):
    ollama_lines(monkeypatch, [{"message": {"content": "Texto "}}, {"message": {"content": "cortado"}}])
    with pytest.raises(RuntimeError):
        collect(ai_chat.stream_workspace([], "Hola"))


# --- Conversation management: rename, delete and search, always owner-scoped ---

def conversation_with(client, monkeypatch, question, reply="Respuesta breve."):
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    mock_stream(monkeypatch, [reply])
    send(client, conversation["id"], question)
    return conversation["id"]


def test_owner_can_rename_a_conversation(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    conversation_id = conversation_with(client, monkeypatch, "Pregunta sobre baterías")
    response = client.patch(f"/api/ia/conversations/{conversation_id}", json={"title": "  Respaldo   para mi casa  "})
    assert response.status_code == 200
    assert response.json()["conversation"]["title"] == "Respaldo para mi casa"
    listing = client.get("/api/ia/conversations").json()["conversations"]
    assert listing[0]["title"] == "Respaldo para mi casa"
    assert client.patch(f"/api/ia/conversations/{conversation_id}", json={"title": "   "}).status_code == 422
    assert client.patch(f"/api/ia/conversations/{conversation_id}", json={"title": "x" * 81}).status_code == 422


def test_renamed_title_hides_contact_data(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    conversation_id = conversation_with(client, monkeypatch, "Hola")
    title = client.patch(f"/api/ia/conversations/{conversation_id}", json={"title": "Llamar al 787 555 0100"}).json()["conversation"]["title"]
    assert "555" not in title and "[teléfono omitido]" in title


def test_owner_can_delete_a_conversation_and_its_messages(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    keep = conversation_with(client, monkeypatch, "Conservar esta")
    remove = conversation_with(client, monkeypatch, "Eliminar esta")
    response = client.delete(f"/api/ia/conversations/{remove}")
    assert response.status_code == 200 and response.json() == {"deleted": remove}
    assert client.get(f"/api/ia/conversations/{remove}").status_code == 404
    assert [item["id"] for item in client.get("/api/ia/conversations").json()["conversations"]] == [keep]
    with client.app.state.store.connect() as db:
        assert db.execute("SELECT count(*) FROM ai_messages WHERE conversation_id=?", (remove,)).fetchone()[0] == 0
    assert client.delete(f"/api/ia/conversations/{remove}").status_code == 404


def test_delete_is_refused_while_a_reply_is_streaming(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    conversation_id = conversation_with(client, monkeypatch, "Hola")
    with client.app.state.store.connect() as db:
        from reigel.core import stamp
        db.execute(
            "INSERT INTO ai_messages VALUES(?,?,?,?,?,?)",
            ("live-stream", conversation_id, "assistant", "", "streaming", stamp()),
        )
    assert client.delete(f"/api/ia/conversations/{conversation_id}").status_code == 409


def test_other_owners_cannot_rename_or_delete(client, app, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    conversation_id = conversation_with(client, monkeypatch, "Privada")
    other = TestClient(client.app)
    other.get("/api/ia/bootstrap")
    assert other.patch(f"/api/ia/conversations/{conversation_id}", json={"title": "Ajena"}).status_code == 404
    assert other.delete(f"/api/ia/conversations/{conversation_id}").status_code == 404
    assert client.get(f"/api/ia/conversations/{conversation_id}").status_code == 200


def test_cross_origin_delete_is_rejected(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    conversation_id = conversation_with(client, monkeypatch, "Hola")
    response = client.delete(f"/api/ia/conversations/{conversation_id}", headers={"Origin": "https://ajeno.example"})
    assert response.status_code in {400, 403}
    assert client.get(f"/api/ia/conversations/{conversation_id}").status_code == 200


def test_search_matches_titles_and_messages_of_the_owner_only(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    battery = conversation_with(client, monkeypatch, "¿Cómo funciona la batería?")
    meter = conversation_with(client, monkeypatch, "Medición neta", reply="La medición neta registra la energía.")
    found = lambda q: [item["id"] for item in client.get("/api/ia/conversations", params={"q": q}).json()["conversations"]]
    assert found("batería") == [battery]
    assert found("registra la energía") == [meter]
    assert found("100%") == [] and found("_") == []
    assert set(found("")) == {battery, meter}
    other = TestClient(client.app)
    other.get("/api/ia/bootstrap")
    assert other.get("/api/ia/conversations", params={"q": "batería"}).json()["conversations"] == []


def test_search_returns_the_matching_snippet_for_the_search_window(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    long_reply = "Antes de nada. " * 12 + "La medición neta registra la energía que sobra. " + "Y luego más. " * 12
    conversation_with(client, monkeypatch, "Medición", reply=long_reply)
    listed = lambda q: client.get("/api/ia/conversations", params={"q": q}).json()["conversations"]
    [hit] = listed("registra la energía")
    assert "registra la energía" in hit["match"]
    assert len(hit["match"]) <= 120
    assert all(item["match"] == "" for item in listed(""))


# --- Public buttons ask whether /ia can answer before sending visitors there ---

@pytest.mark.parametrize("model, expected", [
    ({"enabled": True, "status": "available"}, True),
    ({"enabled": True, "status": "unavailable"}, False),
    ({"enabled": True, "status": "model_missing"}, False),
    ({"enabled": False, "status": "disabled"}, False),
])
def test_status_reports_whether_ia_can_answer(client, monkeypatch, model, expected):
    async def fake_status():
        return model

    monkeypatch.setattr(ai_chat, "status", fake_status)
    response = client.get("/api/ia/status")
    assert response.status_code == 200
    assert response.json() == {"available": expected}


def test_status_creates_no_visitor_session(client, monkeypatch):
    async def fake_status():
        return {"enabled": True, "status": "available", "model": "secreto-local"}

    monkeypatch.setattr(ai_chat, "status", fake_status)
    response = client.get("/api/ia/status")
    assert "set-cookie" not in response.headers
    assert "secreto-local" not in response.text
    with client.app.state.store.connect() as db:
        assert db.execute("SELECT count(*) FROM ai_visitors").fetchone()[0] == 0


# --- The model-error notice: sidebar on screen, printed on export ---
# El 6 dic 2026 el titular quitó el aviso del pie de la pantalla. Sigue en la página
# (pie del menú lateral) y en todo PDF exportado.

def test_model_error_notice_is_in_the_sidebar_and_in_every_export(client):
    import re
    from pathlib import Path

    page = client.get("/ia").text
    notice = re.search(r'<p class="ia-sidebar-notice">.*?</p>', page, re.S).group(0)
    assert "puede equivocarse" in notice and "no es un sitio oficial de Power Solar" in notice
    side = re.search(r'<footer class="ia-sidebar-foot">.*?</footer>', page, re.S).group(0)
    assert notice in side
    # Bajo la caja, como en cualquier chat (6 dic 2026): breve, siempre a la vista.
    under = re.search(r'</form>\s*<p class="ia-composer-note">(.*?)</p>', page, re.S)
    assert under and "puede equivocarse" in under.group(1)
    assert "puede equivocarse" in re.search(r'<p class="ia-disclaimer">.*?</p>', page, re.S).group(0)
    css = (Path(__file__).resolve().parent.parent / "frontend" / "css" / "ia.css").read_text(encoding="utf-8")
    printed = re.search(r"@media print\s*\{.*?\.ia-body \.ia-disclaimer\s*\{([^}]*)\}", css, re.S)
    assert printed and "display: block !important" in printed.group(1)


# --- Privacy: /ia has no consent flow, so contact data is hidden before it is stored ---

CONTACT_TEXT = "Escríbeme a persona.ficticia@example.test o llama al (787) 555-0100, mi factura ronda 150."


def test_contact_data_is_hidden_before_storing(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    seen = mock_stream(monkeypatch, ["Gracias por escribir."])
    response = send(client, conversation["id"], CONTACT_TEXT)
    assert "example.test" not in response.text and "555-0100" not in response.text

    detail = client.get(f"/api/ia/conversations/{conversation['id']}").json()
    stored = detail["messages"][0]["content"]
    assert "example.test" not in stored and "555-0100" not in stored
    assert "[correo omitido]" in stored and "[teléfono omitido]" in stored
    assert "ronda 150" in stored  # short figures that are not contacts stay
    assert "example.test" not in detail["conversation"]["title"]
    listing = client.get("/api/ia/conversations").json()["conversations"][0]
    assert "555-0100" not in listing["title"] + listing["preview"]

    assert "example.test" not in seen[0]["incoming"] and "555-0100" not in seen[0]["incoming"]
    with client.app.state.store.connect() as db:
        raw = " ".join(row[0] for row in db.execute("SELECT content FROM ai_messages").fetchall())
        titles = " ".join(row[0] for row in db.execute("SELECT title FROM ai_conversations").fetchall())
    assert "example.test" not in raw + titles and "555-0100" not in raw + titles


def test_contact_data_is_hidden_for_authenticated_owners_too(app, configured, monkeypatch):
    app.state.store.create_user(
        {"name": "Cuenta IA", "email": "privada@example.test", "password": "correct-horse-test-42", "role": "advisor"},
        bootstrap=True,
    )
    client = TestClient(app)
    team_login(client, "privada@example.test", "correct-horse-test-42")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    mock_stream(monkeypatch, ["Recibido."])
    send(client, conversation["id"], CONTACT_TEXT)
    stored = client.get(f"/api/ia/conversations/{conversation['id']}").json()["messages"][0]["content"]
    assert "example.test" not in stored and "555-0100" not in stored


def test_redaction_never_pushes_a_message_past_the_model_limit(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    seen = mock_stream(monkeypatch, ["Recibido."])
    dense = ("a@b.co " * 600)[:4000]
    response = send(client, conversation["id"], dense)
    assert response.status_code == 200
    assert len(seen[0]["incoming"]) <= 4000


def test_ia_tells_visitors_not_to_share_contact_data(client):
    page = client.get("/ia").text
    assert "oculta" in page and "correo" in page and "teléfono" in page


# --- Message limit: a turn (question + reply) fits whole or is refused ---

def fill(app, conversation_id, count):
    with app.state.store.connect() as db:
        for index in range(count):
            db.execute(
                "INSERT INTO ai_messages VALUES(?,?,?,?,?,?)",
                (f"fill-{index}", conversation_id, "user", "texto", "complete", "2026-01-01T00:00:00+00:00"),
            )


def stored_count(app, conversation_id):
    with app.state.store.connect() as db:
        return db.execute("SELECT count(*) FROM ai_messages WHERE conversation_id=?", (conversation_id,)).fetchone()[0]


def test_turn_that_would_exceed_the_limit_is_refused_without_writes(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    fill(client.app, conversation["id"], MAX_MESSAGES - 1)
    mock_stream(monkeypatch, ["Respuesta."])
    response = send(client, conversation["id"], "Mensaje número doscientos")
    assert response.status_code == 409
    assert "límite" in response.json()["detail"]
    assert stored_count(client.app, conversation["id"]) == MAX_MESSAGES - 1


def test_last_complete_turn_reaches_the_limit_exactly(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    fill(client.app, conversation["id"], MAX_MESSAGES - 2)
    mock_stream(monkeypatch, ["Respuesta."])
    assert sse_events(send(client, conversation["id"], "Último turno").text)[-1][0] == "done"
    assert stored_count(client.app, conversation["id"]) == MAX_MESSAGES
    assert send(client, conversation["id"], "Uno más").status_code == 409
    assert stored_count(client.app, conversation["id"]) == MAX_MESSAGES


def test_concurrent_turns_cannot_overrun_the_limit(client, configured):
    from concurrent.futures import ThreadPoolExecutor

    from reigel.core import DomainError

    client.get("/api/ia/bootstrap")
    owner = {"kind": "visitor", "id": client.app.state.ia.visitor(client.cookies.get("reigel_ia"))}
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    fill(client.app, conversation["id"], MAX_MESSAGES - 2)

    def attempt(index):
        try:
            client.app.state.ia.begin_turn(owner, conversation["id"], f"Pestaña {index}")
            return "ok"
        except DomainError as error:
            return error.status

    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(attempt, range(4)))
    assert results.count("ok") == 1 and results.count(409) == 3
    assert stored_count(client.app, conversation["id"]) == MAX_MESSAGES


# --- Visitor retention: seven days from the last activity, in the database and the browser ---

def visitor_row(app):
    with app.state.store.connect() as db:
        return dict(db.execute("SELECT expires_at,last_seen_at FROM ai_visitors").fetchone())


def age_visitor(app, expires_at, last_seen_at="2020-01-01T00:00:00+00:00"):
    with app.state.store.connect() as db:
        db.execute("UPDATE ai_visitors SET expires_at=?,last_seen_at=?", (expires_at, last_seen_at))


def assert_renewed(app, response, token):
    from datetime import UTC, datetime, timedelta

    row = visitor_row(app)
    expires = datetime.fromisoformat(row["expires_at"])
    now = datetime.now(UTC)
    assert now + timedelta(days=7) - timedelta(minutes=1) < expires <= now + timedelta(days=7)
    assert row["last_seen_at"] > "2020-01-01T00:00:00+00:00"
    cookie = response.headers.get("set-cookie", "")
    assert f"reigel_ia={token}" in cookie and "Max-Age=604800" in cookie
    assert "HttpOnly" in cookie and "Path=/api/ia" in cookie and "SameSite=strict" in cookie


def soon():
    from datetime import UTC, datetime, timedelta

    return (datetime.now(UTC) + timedelta(hours=1)).isoformat()


def test_opening_ia_renews_visitor_retention_and_cookie(client, configured):
    client.get("/api/ia/bootstrap")
    token = client.cookies.get("reigel_ia")
    age_visitor(client.app, soon())
    response = client.get("/api/ia/bootstrap")
    assert response.json()["owner"] == "visitor"
    assert_renewed(client.app, response, token)
    assert client.cookies.get("reigel_ia") == token


def test_sending_a_message_renews_visitor_retention_and_cookie(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    token = client.cookies.get("reigel_ia")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    age_visitor(client.app, soon())
    mock_stream(monkeypatch, ["Respuesta breve."])
    response = send(client, conversation["id"], "Hola")
    assert sse_events(response.text)[-1][0] == "done"
    assert_renewed(client.app, response, token)


def test_reading_history_does_not_count_as_activity(client, configured):
    client.get("/api/ia/bootstrap")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    expiry = soon()
    age_visitor(client.app, expiry)
    response = client.get(f"/api/ia/conversations/{conversation['id']}")
    assert response.status_code == 200
    assert visitor_row(client.app)["expires_at"] == expiry
    assert "set-cookie" not in response.headers


def test_expired_visitor_is_not_revived(client, configured):
    client.get("/api/ia/bootstrap")
    token = client.cookies.get("reigel_ia")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    age_visitor(client.app, "2020-01-02T00:00:00+00:00")
    response = client.get("/api/ia/bootstrap")
    assert client.cookies.get("reigel_ia") != token
    assert response.json()["conversations"] == []
    assert client.get(f"/api/ia/conversations/{conversation['id']}").status_code == 404


def test_authenticated_owner_gets_no_visitor_cookie(app, configured):
    app.state.store.create_user(
        {"name": "Cuenta IA", "email": "cuenta@example.test", "password": "correct-horse-test-42", "role": "advisor"},
        bootstrap=True,
    )
    client = TestClient(app)
    team_login(client, "cuenta@example.test", "correct-horse-test-42")
    response = client.get("/api/ia/bootstrap")
    assert response.json()["owner"] == "user"
    assert "reigel_ia" not in response.headers.get("set-cookie", "")


QUANTITATIVE_CLAIMS = [
    # Reproduced in audit_ia_evidence.py: both passed before the quantity policy.
    "Con un sistema solar puedes ahorrar 80% en tu factura.",
    "La bateria te da 24 horas de respaldo.",
    # Same claims without digits.
    "Podrías ahorrar ochenta por ciento de lo que pagas.",
    "La batería dura veinticuatro horas.",
    "Tu factura bajaría a la mitad.",
    "Con un buen diseño reduces el consumo de la red en dos tercios.",
    "Recuperas la inversión en cinco años.",
    "Durante un apagón, una batería puede mantener dos o tres equipos.",
    # Any digit, even educational: the policy admits no quantities.
    "Un panel de 400 W genera bastante energía.",
    "Un kilovatio hora equivale a 1000 vatios durante una hora.",
    # Absolute promises with an implicit quantity.
    "Con paneles tu factura queda en cero.",
    "Así eliminas por completo tu factura de luz.",
    "Nunca más pagarás la luz.",
    "Lograrás independencia energética total.",
    "Tendrás autonomía ilimitada durante los apagones.",
    "El sistema se paga solo.",
    # Observed with qwen2.5:3b (21 nov 2026): benefit promises without figures.
    "Dependiendo del tipo de inversión, el inversor puede recibir una rebaja en sus facturas de luz o incluso recibir dinero de la compañía eléctrica.",
    "También pueden obtener un ahorro en sus facturas de luz a largo plazo.",
    "Con placas solares ahorrarás en tu factura.",
    "Lograrás un buen ahorro cada mes.",
]


@pytest.mark.parametrize("claim", QUANTITATIVE_CLAIMS)
def test_workspace_validator_rejects_quantitative_promises(claim):
    with pytest.raises(ValueError):
        ai_chat.validate_workspace_reply(claim, verified=False)
    with pytest.raises(ValueError):
        ai_chat.validate_workspace_reply(claim, verified=True)


@pytest.mark.parametrize("text", [
    "La energía solar convierte la luz en electricidad mediante celdas fotovoltaicas.",
    "Hay dos o tres aspectos que conviene revisar con el equipo.",
    "Hay tres pasos: revisar el consumo, evaluar el techo y diseñar el sistema.",
    "Durante un apagón, una batería puede respaldar equipos seleccionados.",
    "Puedes respaldar los cuartos que más uses; el equipo evalúa la capacidad necesaria.",
    "Te recomiendo revisar tus facturas de los últimos meses antes de la evaluación.",
    "El ahorro depende de tu consumo, tu tarifa y el diseño; el equipo puede evaluarlo.",
    "Una batería puede respaldar equipos seleccionados durante un apagón; la duración depende de la capacidad y el consumo.",
    "No significa que toda la casa funcione indefinidamente.",
    "Un inversor transforma la corriente continua en corriente alterna.",
    "Para estimar un posible ahorro hace falta una evaluación de tu consumo.",
    "No es posible asegurar ahorros sin revisar tus facturas.".replace("asegurar", "prometer"),
])
def test_workspace_validator_keeps_qualitative_explanations(text):
    assert ai_chat.validate_workspace_reply(text, verified=False) == text


def test_quantitative_promise_mid_stream_is_withheld(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    mock_stream(monkeypatch, [
        "La energía solar aprovecha la luz del día. ",
        "Con un sistema solar puedes ahorrar 80% en tu factura.",
    ])
    response = send(client, conversation["id"], "¿Me conviene?")
    events = sse_events(response.text)
    assert delta_text(events) == "La energía solar aprovecha la luz del día."
    assert "80%" not in response.text
    assert events[-1][0] == "replace"


def test_workspace_prompt_states_the_quantity_policy():
    prompt = ai_chat.workspace_instructions()
    assert "números" in prompt and "porcentajes" in prompt
    assert "no una persona que invierte dinero" in prompt


def test_stream_with_done_signal_completes(configured, monkeypatch):
    ollama_lines(monkeypatch, [{"message": {"content": "Texto "}}, {"message": {"content": "completo."}, "done": True}])
    assert collect(ai_chat.stream_workspace([], "Hola")) == ["Texto ", "completo."]


# Observed with qwen2.5:3b (21 nov 2026): the assistant claimed team actions and hinted savings.
INVENTED_ACTIONS_AND_SAVINGS = [
    "Para evaluar el consumo, primero revisamos cómo usas energía.",
    "Luego, calculamos los costos basándonos en eso.",
    "Si quieres, podemos hacer un estudio de consumo para entender mejor.",
    "Esto incluye identificar áreas donde puedas ahorrar.",
    "Con esto, puedes reducir el consumo y ahorrar.",
    "Entender cómo tu hogar consume energía ayuda a encontrar formas de ahorrar.",
    "Una persona del equipo identifica lo que puede ahorrar.",
    "¿Te interesa saber cómo puede ahorrar?",
    "Te puedo ofrecer dos opciones: una visita a tu casa o una explicación.",
    "¿Te interesa que hagamos eso ahora?",
    # Observed with llama3.2:3b.
    "Primero miramos tus facturas de luz de varios meses.",
    "Queremos ver cuánta luz usas.",
    "¿Podrías traer esas facturas para que veamos cómo se usa la luz?",
]


@pytest.mark.parametrize("text", INVENTED_ACTIONS_AND_SAVINGS)
def test_workspace_validator_rejects_invented_actions_and_savings_hints(text):
    with pytest.raises(ValueError):
        ai_chat.validate_workspace_reply(text, verified=True)


# 6 dic 2026: el primero lo publicó llama3.2:3b en /ia con tarjetas; once de estas
# trece pasaban. El verbo promete; el sustantivo explica.
SAVINGS_VERB_PROMISES = [
    "Muchas personas han visto cómo puede ahorrarles dinero a largo plazo.",
    "El sistema podría ahorrarte bastante en la factura.",
    "Esto te ayuda a ahorrar en tu factura.",
    "Las placas te permiten ahorrar cada mes.",
    "Con baterías ahorras en la factura de luz.",
    "Muchos clientes ahorran dinero desde el primer mes.",
    "Te va a ahorrar mucho.",
    "Le ahorra dinero a tu familia.",
    "Es una forma de ahorrarse la factura.",
    "Puedes ahorrarte el gasto de la planta.",
    "Verás ahorros desde el primer mes.",
    "Vas a notar un gran ahorro en tu factura.",
    "Tendrás un ahorro desde el principio.",
]


@pytest.mark.parametrize("text", SAVINGS_VERB_PROMISES)
def test_all_three_validators_reject_any_form_of_the_savings_verb(text):
    from reigel import assistant

    for validate in (lambda value: ai_chat.validate_workspace_reply(value, verified=True),
                     lambda value: ai_chat.validate_reply(value, verified=True),
                     assistant.validate_draft):
        # Los borradores rechazan con RuntimeError; las rutas públicas, con ValueError.
        with pytest.raises((ValueError, RuntimeError)):
            validate(text)


@pytest.mark.parametrize("text", [
    "El ahorro depende de tu consumo, la producción y las tarifas.",
    "Una cifra de ahorro requiere una evaluación con supuestos explícitos.",
    "Si te interesa el ahorro, lo primero es revisar tu consumo.",
    "¿Qué te preocupa más, el ahorro o el respaldo?",
])
def test_explaining_what_savings_depend_on_stays_allowed(text):
    assert not ai_chat._promises_benefit(text)


@pytest.mark.parametrize("text", [
    "En la evaluación, una persona del equipo revisa la factura y cómo usas la luz en tu casa.",
    "Para saber qué te conviene, el equipo revisa tu caso en una evaluación.",
    "El ahorro depende de tu consumo, tu tarifa y el diseño; el equipo puede evaluarlo.",
    "Lo primero es mirar tus facturas de luz de varios meses.",
    "No hace falta que compartas la factura por aquí.",
])
def test_workspace_validator_keeps_team_language_in_third_person(text):
    assert ai_chat.validate_workspace_reply(text, verified=False) == text


@pytest.mark.parametrize("buffer,expected", [
    ("¡Perfecto! Para evaluar", ("strip", len("¡Perfecto! "))),
    ("¡Súper! Hay opciones", ("strip", len("¡Súper! "))),
    ("¡Excelente pregunta! La batería", ("strip", len("¡Excelente pregunta! "))),
    ("¡Perf", ("wait", 0)),
    ("¡Perfecto!", ("wait", 0)),
    ("Las placas atrapan", ("keep", 0)),
    ("¡Hola, buenas tardes!", ("keep", 0)),
])
def test_opening_acknowledgment_detection(buffer, expected):
    assert ai_chat.opening_ack(buffer) == expected


def test_opening_acknowledgment_is_removed_unless_answering_our_question(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    conversation = client.post("/api/ia/conversations", json={}).json()["conversation"]
    mock_stream(monkeypatch, ["¡Perf", "ecto! las placas ", "atrapan la luz del sol. ", "¿Es para casa o apartamento?"])
    first = sse_events(send(client, conversation["id"], "¿Cómo funcionan las placas?").text)
    assert delta_text(first).startswith("Las placas atrapan")
    assert "Perfecto" not in delta_text(first)
    # The visitor now answers our question: the acknowledgment stays.
    mock_stream(monkeypatch, ["¡Perfecto! ", "¿Qué buscas solucionar?"])
    second = sse_events(send(client, conversation["id"], "Casa").text)
    assert delta_text(second).startswith("¡Perfecto!")


@pytest.mark.parametrize("text", [
    "Solo necesitas limpiarlas ocasionalmente.",
    "Puedes hacerlo con un paño suave.",
    "Puedes subirte al techo y mirarlas.",
    "Debes desconectar el inversor después de la tormenta.",
])
def test_validator_rejects_telling_people_to_handle_equipment(text):
    with pytest.raises(ValueError):
        ai_chat.validate_workspace_reply(text, verified=True)


@pytest.mark.parametrize("text", [
    "No debes subir al techo ni tocar los equipos; llama a un técnico cualificado.",
    "No debes limpiarlas tú; eso lo hace un técnico.",
])
def test_validator_keeps_safety_advice(text):
    assert ai_chat.validate_workspace_reply(text, verified=False) == text


# --- Orientación energética (/api/ia/orientacion) ---------------------------------
# Herramienta determinista para el visitante: calcula con `energy.calculate`, sin
# modelo, sin cuenta de equipo. El modelo no puede dar cifras; esto las muestra el código.

def test_orientacion_needs_a_visitor_session(client):
    """Sin abrir /ia (sin cookie de visitante) no hay sesión: 401, igual que crear conversación."""
    assert client.post("/api/ia/orientacion", json={"monthly_kwh": 500}).status_code == 401


def test_orientacion_returns_preliminary_orientation_without_the_model(client):
    client.get("/api/ia/bootstrap")  # abre la sesión de visitante (fija la cookie)
    response = client.post("/api/ia/orientacion", json={"monthly_kwh": 500})
    assert response.status_code == 200
    data = response.json()
    assert data["results"]["monthly_kwh"] == 500
    assert data["results"]["annual_kwh"] == 6000  # mensual × 12, con su supuesto
    # Honesto: sin un rendimiento documentado no inventa producción ni cobertura.
    assert data["results"]["annual_production_kwh"] is None
    assert data["results"]["coverage_percent"] is None
    assert data["missing"], "nombra lo que determina la evaluación"
    assert data["review_required"] is True
    assert any("cotización" in item for item in data["limitations"])


def test_orientacion_rejects_unknown_fields(client):
    client.get("/api/ia/bootstrap")
    assert client.post("/api/ia/orientacion", json={"precio": 1000}).status_code == 422


# --- /ia por la API de Anthropic (opcional) ---------------------------------------
# Con REIGEL_IA_API_KEY, solo /ia (stream_workspace) llama a Claude por la API; el
# límite de salida y los validadores son los mismos. Nunca se llama a una API real:
# el cliente httpx se simula.

def test_ia_api_model_default_and_allowlist(monkeypatch):
    monkeypatch.delenv("REIGEL_IA_MODEL", raising=False)
    assert ai_chat.ia_api_model() == "claude-sonnet-5-5"
    monkeypatch.setenv("REIGEL_IA_MODEL", "claude-haiku-5-5")
    assert ai_chat.ia_api_model() == "claude-haiku-5-5"
    monkeypatch.setenv("REIGEL_IA_MODEL", "gpt-4o")  # no está en la lista blanca
    with pytest.raises(ValueError):
        ai_chat.ia_api_model()


def test_workspace_enabled_with_key_or_local(monkeypatch):
    monkeypatch.delenv("REIGEL_CHAT_AI", raising=False)
    monkeypatch.delenv("REIGEL_IA_API_KEY", raising=False)
    assert ai_chat.workspace_enabled() is False
    monkeypatch.setenv("REIGEL_IA_API_KEY", "sk-ant-test")
    assert ai_chat.workspace_enabled() is True and ai_chat.ia_api_enabled() is True


def test_ia_status_available_with_api_key(client, monkeypatch):
    monkeypatch.setenv("REIGEL_IA_API_KEY", "sk-ant-test")
    body = client.get("/api/ia/status").json()
    assert body["available"] is True


def test_ia_status_unavailable_without_key_or_local(client, monkeypatch):
    monkeypatch.delenv("REIGEL_CHAT_AI", raising=False)
    monkeypatch.delenv("REIGEL_IA_API_KEY", raising=False)
    assert client.get("/api/ia/status").json()["available"] is False


def test_anthropic_text_delta_only_returns_visible_text():
    text = {"type": "content_block_delta", "delta": {"type": "text_delta", "text": "Hola"}}
    thinking = {"type": "content_block_delta", "delta": {"type": "thinking_delta", "thinking": "..."}}
    assert ai_chat._anthropic_text_delta(text) == "Hola"
    assert ai_chat._anthropic_text_delta(thinking) == ""
    assert ai_chat._anthropic_text_delta({"type": "message_stop"}) == ""
    assert ai_chat._anthropic_text_delta("nope") == ""


def test_anthropic_body_lifts_system_and_starts_with_user(monkeypatch):
    monkeypatch.delenv("REIGEL_IA_MODEL", raising=False)
    body, _ = ai_chat._anthropic_body(
        [{"role": "assistant", "content": "¡Hola! ¿En qué te ayudo?"}],
        "¿Qué es una placa solar?", verified="", reviewed=(), document=None,
    )
    assert body["model"] == "claude-sonnet-5-5"
    assert "R.E.I.G.E.L" in body["system"]        # las reglas van en `system`, no en messages
    assert "temperature" not in body              # Sonnet 5.5 la rechaza fuera del valor por defecto
    assert body["messages"][0]["role"] == "user"  # el turno assistant inicial se descarta
    assert body["stream"] is True


# Cliente httpx simulado para el stream SSE, sin red.
class _FakeResponse:
    def __init__(self, lines):
        self._lines = lines

    def raise_for_status(self):
        return None

    async def aiter_lines(self):
        for line in self._lines:
            yield line


class _FakeStreamCtx:
    def __init__(self, lines):
        self._lines = lines

    async def __aenter__(self):
        return _FakeResponse(self._lines)

    async def __aexit__(self, *args):
        return False


class _FakeClient:
    def __init__(self, lines):
        self._lines = lines

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    def stream(self, *args, **kwargs):
        return _FakeStreamCtx(self._lines)


def _collect(agen_factory):
    async def run():
        out = []
        async for piece in agen_factory():
            out.append(piece)
        return out
    return asyncio.run(run())


def test_stream_workspace_routes_to_the_api_when_key_set(monkeypatch):
    monkeypatch.setenv("REIGEL_IA_API_KEY", "sk-ant-test")
    used = {}

    async def fake_api(history, incoming, verified, reviewed, document):
        used["yes"] = True
        yield "Hola "
        yield "mundo."

    monkeypatch.setattr(ai_chat, "_stream_workspace_api", fake_api)
    out = _collect(lambda: ai_chat.stream_workspace([], "hola"))
    assert used.get("yes") and "".join(out) == "Hola mundo."


def test_stream_workspace_raises_when_neither_local_nor_api(monkeypatch):
    monkeypatch.delenv("REIGEL_CHAT_AI", raising=False)
    monkeypatch.delenv("REIGEL_IA_API_KEY", raising=False)
    with pytest.raises(ValueError):
        _collect(lambda: ai_chat.stream_workspace([], "hola"))


def test_stream_workspace_api_parses_sse_and_ignores_thinking(monkeypatch):
    monkeypatch.setenv("REIGEL_IA_API_KEY", "sk-ant-test")
    lines = [
        'data: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"hmm"}}',
        '',
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hola, "}}',
        '',
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"¿en qué te ayudo?"}}',
        '',
        'data: {"type":"message_stop"}',
    ]
    monkeypatch.setattr(ai_chat.httpx, "AsyncClient", lambda *a, **k: _FakeClient(lines))
    out = _collect(lambda: ai_chat.stream_workspace([], "hola"))
    assert "".join(out) == "Hola, ¿en qué te ayudo?"


def test_stream_workspace_api_incomplete_without_message_stop_raises(monkeypatch):
    monkeypatch.setenv("REIGEL_IA_API_KEY", "sk-ant-test")
    lines = ['data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hola"}}']
    monkeypatch.setattr(ai_chat.httpx, "AsyncClient", lambda *a, **k: _FakeClient(lines))
    with pytest.raises(RuntimeError):
        _collect(lambda: ai_chat.stream_workspace([], "hola"))


def test_search_opens_a_window_instead_of_filtering_the_sidebar(client):
    import re

    page = client.get("/ia").text
    side = re.search(r'<aside class="ia-sidebar".*?</aside>', page, re.S).group(0)
    assert 'id="ia-search-open"' in side and 'aria-controls="ia-search-dialog"' in side
    assert "<input" not in side
    dialog = re.search(r'<dialog class="ia-search-dialog" id="ia-search-dialog".*?</dialog>', page, re.S).group(0)
    assert 'id="ia-search"' in dialog and 'id="ia-search-results"' in dialog
    assert 'role="status"' in dialog


# --- Ajustes: «Eliminar todas las conversaciones», solo las del propio dueño ---

def test_delete_all_removes_only_the_owners_conversations(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    first = conversation_with(client, monkeypatch, "Primera")
    second = conversation_with(client, monkeypatch, "Segunda")
    other = TestClient(client.app)
    other.get("/api/ia/bootstrap")
    mock_stream(monkeypatch, ["Ajena."])
    foreign = other.post("/api/ia/conversations", json={}).json()["conversation"]["id"]
    send(other, foreign, "Ajena")
    response = client.delete("/api/ia/conversations")
    assert response.status_code == 200 and response.json() == {"deleted": 2, "kept": 0}
    assert client.get("/api/ia/conversations").json()["conversations"] == []
    with client.app.state.store.connect() as db:
        left = db.execute("SELECT count(*) FROM ai_messages WHERE conversation_id IN (?,?)", (first, second)).fetchone()[0]
    assert left == 0
    assert [item["id"] for item in other.get("/api/ia/conversations").json()["conversations"]] == [foreign]


def test_delete_all_keeps_a_conversation_that_is_still_answering(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    done = conversation_with(client, monkeypatch, "Terminada")
    live = conversation_with(client, monkeypatch, "En curso")
    with client.app.state.store.connect() as db:
        from reigel.core import stamp
        db.execute(
            "INSERT INTO ai_messages VALUES(?,?,?,?,?,?)",
            ("live-stream-all", live, "assistant", "", "streaming", stamp()),
        )
    assert client.delete("/api/ia/conversations").json() == {"deleted": 1, "kept": 1}
    assert [item["id"] for item in client.get("/api/ia/conversations").json()["conversations"]] == [live]
    assert client.get(f"/api/ia/conversations/{done}").status_code == 404


def test_cross_origin_delete_all_is_rejected(client, configured, monkeypatch):
    client.get("/api/ia/bootstrap")
    conversation_id = conversation_with(client, monkeypatch, "Hola")
    response = client.delete("/api/ia/conversations", headers={"Origin": "https://ajeno.example"})
    assert response.status_code in {400, 403}
    assert client.get(f"/api/ia/conversations/{conversation_id}").status_code == 200


def test_settings_window_has_its_sections_and_opens_from_the_sidebar(client):
    import re

    page = client.get("/ia").text
    foot = re.search(r'<footer class="ia-sidebar-foot">.*?</footer>', page, re.S).group(0)
    assert 'id="ia-settings-open"' in foot and 'id="ia-owner"' in foot
    dialog = re.search(r'<dialog class="ia-settings" id="ia-settings".*?</dialog>', page, re.S).group(0)
    assert dialog.count('role="tab"') == 3 and 'role="tablist"' in dialog
    assert re.findall(r'<option value="(\w+)">', dialog) == ["system", "light", "dark"]
    assert 'id="ia-settings-clear"' in dialog and 'role="status"' in dialog
    # Borrar el historial no es una baja ni una solicitud de privacidad: lo dice y remite a /chat.
    assert "No es una baja ni una solicitud de privacidad" in dialog and 'href="/chat"' in dialog
    assert "no es un sitio oficial de Power Solar" in dialog


def test_profile_menu_hides_team_only_items_from_visitors(client):
    import re

    page = client.get("/ia").text
    foot = re.search(r'<footer class="ia-sidebar-foot">.*?</footer>', page, re.S).group(0)
    assert 'aria-haspopup="menu"' in foot and 'aria-controls="ia-profile-menu"' in foot
    menu = re.search(r'<div class="ia-profile-menu" id="ia-profile-menu" role="menu".*?</footer>', page, re.S).group(0)
    assert re.findall(r'data-profile="(\w+)"', menu) == ["settings", "app", "team", "about", "logout"]
    # El panel y el cierre de sesión solo existen para una cuenta del equipo: llegan ocultos.
    for action in ("app", "logout"):
        tag = re.search(rf'<[^>]*data-profile="{action}"[^>]*>', menu).group(0)
        assert 'data-owner-only="user"' in tag and " hidden" in tag
