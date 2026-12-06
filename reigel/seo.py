"""Public metadata is derived from the configured origin, never an invented domain."""

from html import escape
from ipaddress import ip_address
from pathlib import Path
from urllib.parse import urlsplit

from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, PlainTextResponse, RedirectResponse, Response
from starlette.exceptions import HTTPException as StarletteHTTPException

FRONTEND = Path(__file__).resolve().parent.parent / "frontend"
FAVICON = FRONTEND / "assets" / "power-solar" / "favicon-32.png"

# El 6 de diciembre de 2026 el sitio de presentación se retiró entero: lo que contaba
# vive en el catálogo de tarjetas (cards.py) y lo enseña la IA en /ia. Cada dirección
# vieja redirige con 302 a /ia con su tarjeta abierta. 302 y no 301 a propósito: el 29
# de noviembre una vuelta atrás salió barata justo porque nada quedó cacheado con fuerza.
# Conjunto cerrado: ningún parámetro de la petición elige el destino.
LEGACY_PAGES = {
    "/captacion": "inicio-propuesta",
    "/empresa": "empresa-power-solar",
    "/equipo": "equipo-team-caguas",
    "/soluciones": "areas-soluciones",
    "/proceso": "evaluacion-gratuita",
    "/contacto": "contacto-directo",
    "/preguntas": "pregunta-preparar-evaluacion",
    "/soluciones/tesla-panel-mount-flat": "panel-mount-flat",
    "/soluciones/certificaciones": "certificaciones-resumen",
}

# Hasta la fase de la portada indexable no hay página pública que indexar.
INDEXABLE = ()

NOT_FOUND_HTML = """<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Página no encontrada | Power Solar · Team Caguas</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0b1530;
         color: #eef3ff; font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 32rem; padding: 2rem; text-align: center; }
  h1 { font-size: 1.6rem; margin: 0 0 .5rem; }
  p { color: #c5d2f0; margin: 0 0 1.5rem; }
  a { display: inline-block; padding: .75rem 1.25rem; border-radius: 999px; background: #2f6bff;
      color: #fff; text-decoration: none; font-weight: 600; }
  a:focus-visible { outline: 3px solid #ffb36b; outline-offset: 3px; }
</style>
</head>
<body>
<main>
  <h1>Esta página ya no existe</h1>
  <p>Todo lo que buscas sobre energía solar y respaldo para tu hogar te lo cuenta R.E.I.G.E.L.</p>
  <a href="/ia">Conversar con R.E.I.G.E.L.</a>
</main>
</body>
</html>
"""


def public_origin(store):
    value = store.settings().get("site_url", "").rstrip("/")
    try:
        parsed = urlsplit(value)
        parsed.port
    except ValueError:
        return ""
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or not host or host in {"localhost", "testserver"}:
        return ""
    try:
        if not ip_address(host).is_global:
            return ""
    except ValueError:
        if "." not in host or host.endswith((".local", ".localhost", ".internal")):
            return ""
    return value if not parsed.query and not parsed.fragment and parsed.path in {"", "/"} else ""


def not_found_response(store=None):
    # The requested path is never reflected back into the response.
    return HTMLResponse(NOT_FOUND_HTML, status_code=404,
                        headers={"X-Robots-Tag": "noindex, nofollow", "Cache-Control": "no-store"})


def legacy_target(page_path):
    return "/ia?tarjeta=" + LEGACY_PAGES[page_path]


def _wants_html(request):
    path = request.url.path
    if path.startswith(("/api/", "/webhooks/")):
        return False
    return "text/html" in request.headers.get("accept", "").lower()


def register_routes(app):
    @app.exception_handler(StarletteHTTPException)
    async def http_error(request, exc):
        if exc.status_code == 404 and _wants_html(request):
            return not_found_response(app.state.store)
        headers = dict(exc.headers or {})
        if exc.status_code >= 500:
            headers.setdefault("Cache-Control", "no-store")
        return JSONResponse({"detail": exc.detail}, status_code=exc.status_code, headers=headers)

    # Closures expose no page/file selector as a FastAPI query parameter.
    def legacy_endpoint(page_path):
        target = legacy_target(page_path)

        async def legacy_page():
            return RedirectResponse(target, status_code=302, headers={"Cache-Control": "no-store"})
        return legacy_page

    for page_path, card in LEGACY_PAGES.items():
        app.add_api_route(page_path, legacy_endpoint(page_path), methods=["GET"],
                          include_in_schema=False, name="legacy_" + card)

    @app.get("/favicon.ico", include_in_schema=False)
    def favicon():
        return FileResponse(FAVICON, media_type="image/png",
                            headers={"Cache-Control": "public, max-age=86400"})

    @app.get("/robots.txt", include_in_schema=False)
    def robots():
        origin = public_origin(app.state.store)
        text = "User-agent: *\nDisallow: /\n"
        if origin:
            allows = "".join(f"Allow: {path}\n" for path in INDEXABLE)
            text = (f"User-agent: *\n{allows}Disallow: /$\nDisallow: /app\nDisallow: /api/\n"
                    f"Disallow: /webhooks/\nSitemap: {origin}/sitemap.xml\n")
        return PlainTextResponse(text)

    @app.get("/sitemap.xml", include_in_schema=False)
    def sitemap():
        origin = public_origin(app.state.store)
        body = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
        if origin:
            body += "".join(f"<url><loc>{escape(origin + path)}</loc></url>" for path in INDEXABLE)
        body += "</urlset>"
        return Response(body, media_type="application/xml")
