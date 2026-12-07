"""Official Power Solar material is local, attributed and free of figures or offers."""
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from reigel.api import create_app

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "frontend" / "assets" / "power-solar"


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("REIGEL_ENV", "local")
    monkeypatch.delenv("SITE_URL", raising=False)
    return TestClient(create_app(tmp_path / "official.sqlite3"))


def test_ia_starters_ask_without_figures(client):
    # 6 dic 2026: el inicio de /ia es un saludo, la caja y unas preguntas debajo; el
    # mosaico de ilustraciones se fue. Las ilustraciones siguen en las tarjetas.
    page = client.get("/ia").text
    assert 'id="ia-start"' in page and "¿En qué puedo ayudarte?" in page
    prompts = re.findall(r'data-ia-prompt="([^"]+)"', page)
    assert len(prompts) >= 3
    # The /ia reply policy rejects figures; starters must not invite them.
    assert not any(re.search(r"\d|%|kWh|\bkW\b", prompt) for prompt in prompts)
    assert not any(re.search(r"\d|%|kWh|\bkW\b", prompt) for prompt in prompts)

def test_every_official_asset_has_a_recorded_source():
    sources = (ASSETS / "SOURCES.md").read_text(encoding="utf-8")
    files = [path.relative_to(ASSETS).as_posix() for path in ASSETS.rglob("*") if path.suffix in {".png", ".jpg"}]
    own = {"reigel-logo.png", "favicon-32.png", "favicon-180.png"}
    for name in files:
        if name in own:
            continue
        assert Path(name).name in sources, name


def test_ia_says_it_is_not_an_official_power_solar_site(client):
    """Con el sitio de presentación se fue la página de empresa, que lo decía. /ia es
    ahora toda la cara pública y lleva la marca: el aviso va en el pie del menú lateral,
    y no depende de que el modelo elija la tarjeta de empresa."""
    page = client.get("/ia").text
    footer = re.search(r'<p class="ia-sidebar-notice">.*?</p>', page, re.S).group(0)
    assert "no es un sitio oficial de Power Solar" in footer
    assert "Team Caguas es un equipo de ventas" in footer


def test_discontinued_panel_brand_is_absent_from_every_public_and_private_surface():
    """Canadian Solar, Enphase y Fortress Power ya no se ofrecen (noviembre de 2026): los equipos son Tesla."""
    roots = [ROOT / "frontend", ROOT / "reigel"]
    offenders = [
        str(path.relative_to(ROOT))
        for base in roots
        for path in base.rglob("*")
        if path.suffix in {".html", ".js", ".css", ".py", ".json", ".md", ".txt"}
        and any(brand in path.read_text(encoding="utf-8", errors="ignore").lower() for brand in ("canadian", "enphase", "fortress"))
    ]
    assert offenders == []


@pytest.mark.parametrize("path", ["/captacion", "/app", "/ia", "/chat"])
def test_solar_theme_follows_every_module_stylesheet(client, path):
    page = client.get(path).text
    sheets = re.findall(r'<link rel="stylesheet" href="([^"]+)"', page)
    # The solar theme follows every module sheet; only theme sheets may follow it.
    # `public-dark.css` is one: it goes last on purpose, because half the public site's
    # colours are hex literals that no token redefinition reaches, so it needs the
    # cascade's last word. Moving it earlier silently returns the site to light.
    temas = {"/static/css/theme-switch.css", "/static/css/dark-mode.css",
             "/static/css/public-dark.css"}
    position = next(i for i, sheet in enumerate(sheets) if sheet.startswith("/static/css/solar-theme.css"))
    assert all(sheet.split("?")[0] in temas for sheet in sheets[position + 1:]), sheets
    theme = client.get(sheets[position])
    assert theme.status_code == 200
    # Paleta pedida por el titular; los colores claros no se usan como color de texto.
    for color in ("#ffc100", "#ffdd02", "#68a9f4", "#3785ea", "#2266de", "#cbf3f0", "#ffbf69", "#2ec4b6", "#ff9f1c"):
        assert color in theme.text.lower(), color
    assert not re.search(r"(?<![-\w])color:\s*var\(--sol-(?:gold|sun|sky|mint|peach|orange|teal)\)", theme.text)


@pytest.mark.parametrize("path", ["/app"])
def test_theme_switch_is_credited_accessible_and_loads_before_paint(client, path):
    page = client.get(path).text
    head = page.split("</head>")[0]
    assert '<script src="/static/js/theme.js?v=1"></script>' in head  # sin defer: tema antes de pintar
    assert "From Uiverse.io by Galahhad - https://uiverse.io/Galahhad/strong-squid-82" in page
    assert 'class="ui-theme-switch__checkbox" role="switch" aria-label="Modo oscuro"' in page
    css = client.get("/static/css/theme-switch.css?v=1").text
    assert "MIT License, Copyright (c) https://youtu.be/S6T6hrc8cQo, Galahhad (Galahad)" in css
    assert "display: none" not in css.split(".ui-theme-switch__checkbox {")[1].split("}")[0]
    assert "prefers-reduced-motion" in css
    assert client.get("/static/js/theme.js?v=1").status_code == 200
    assert client.get("/static/css/dark-mode.css?v=1").status_code == 200


def test_ia_keeps_the_theme_in_settings_like_a_chat(client):
    # 6 dic 2026: /ia copia la barra de arriba de un chat, sin interruptor; el tema se
    # elige en Ajustes y se aplica antes de pintar.
    page = client.get("/ia").text
    head = page.split("</head>")[0]
    assert '<script src="/static/js/theme.js?v=1"></script>' in head
    assert "ui-theme-switch" not in page and "theme-switch.css" not in page
    assert 'id="ia-theme-choice"' in page


def test_public_site_does_not_load_the_theme_switch(client):
    for path in ("/chat",):
        page = client.get(path).text
        assert "theme.js" not in page and "ui-theme-switch" not in page
    notice = client.get("/static/assets/licenses/uiverse-components.txt").text
    assert "Galahhad/strong-squid-82" in notice


def test_visible_illustration_credits_were_removed_but_the_source_is_kept(client):
    # Retirados por el titular (21 nov 2026); la procedencia queda en SOURCES.md.
    for path in ("/soluciones", "/ia", "/"):
        assert "Ilustraciones: Power Solar" not in client.get(path).text, path
    assert "powersolarpr.com" in (ASSETS / "SOURCES.md").read_text(encoding="utf-8")
