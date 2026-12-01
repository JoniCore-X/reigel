"""Prepara las fotos del anillo del hero de /captacion: recorte 9:16 (object-fit:
cover, centrado) y WebP a 540x960. No toca las fotos originales del repo —escribe
copias en `frontend/assets/power-solar/anillo/`— y solo usa fotos reales ya presentes.

Herramienta de build (no de ejecución): necesita Pillow con soporte WebP
(`pip install Pillow`). No forma parte de `requirements.txt` del servidor.

Uso (desde la raíz del proyecto, con el entorno virtual):
    python scripts/preparar_anillo.py
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "frontend" / "assets" / "power-solar"
OUT = SRC / "anillo"

# Mismo orden curado que `solar-hero-3d.js`. Solo producto/instalación reales, y solo
# fuentes de resolución suficiente (se descartaron cuatro de <=600px: se veían borrosas
# al recortarlas a vertical). El sitio oficial de Power Solar no tenía más fotos de
# instalación usables —su única foto es un banner de 1200x450 y los productos son
# miniaturas de 340px—, así que se suma un asset de alta resolución del repo que no se
# usaba: el retrato del representante.
CARDS = [
    "casa-blanca-placas-atardecer.webp",
    "placa-esquina-faldon-macro.webp",
    "sistema-completo-placas-powerwall.webp",
    "casa-iluminada-tormenta-noche.webp",
    "placas-borde-tejas-macro.webp",
    "techo-paneles-solares-hd.webp",
    "representante-power-solar.png",
    "casa-placas-baterias-garaje.webp",
    "placas-union-faldon-macro.webp",
    "techo-placas-negras-perfil-bajo.webp",
    "borde-placa-perfil-bajo-tejas.webp",
]

TARGET_W = 720
TARGET_H = 1280  # 9:16 vertical, más nítido que antes (era 540x960)
QUALITY = 85


def cover_crop(img: Image.Image, w: int, h: int) -> Image.Image:
    """Escala para cubrir w×h y recorta el centro (como object-fit: cover)."""
    img = img.convert("RGB")
    scale = max(w / img.width, h / img.height)
    nw, nh = round(img.width * scale), round(img.height * scale)
    img = img.resize((nw, nh), Image.LANCZOS)
    left = (nw - w) // 2
    top = (nh - h) // 2
    return img.crop((left, top, left + w, top + h))


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    total = 0
    for name in CARDS:
        src = SRC / name
        if not src.is_file():
            print(f"FALTA: {name}")
            return 1
        stem = Path(name).stem
        dest = OUT / f"{stem}.webp"
        with Image.open(src) as im:
            cover_crop(im, TARGET_W, TARGET_H).save(dest, "WEBP", quality=QUALITY, method=6)
        kb = dest.stat().st_size / 1024
        total += kb
        print(f"{kb:6.1f} KB  {dest.name}")
    print(f"--- {len(CARDS)} tarjetas, {total:.1f} KB ({total / 1024:.2f} MB) ---")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
