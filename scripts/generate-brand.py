"""Render Payload's folded P, download cutout and Android launcher layers."""

from pathlib import Path

from PIL import Image, ImageDraw


ASSETS = Path(__file__).resolve().parents[1] / "mobile" / "assets"
COBALT = "#0D39A8"


def render(name, size, scale, background=None, monochrome=False):
    canvas = size * 3
    clear = background or (0, 0, 0, 0)
    image = Image.new("RGBA", (canvas, canvas), clear)
    draw = ImageDraw.Draw(image)

    def point(x, y):
        return tuple(round(canvas * (0.5 + (v - 500) * scale / 1000)) for v in (x, y))

    # The stem and circular bowl share a flat left edge.
    draw.rounded_rectangle([point(268, 246), point(550, 630)], radius=round(canvas * scale * .039), fill="white")
    draw.ellipse([point(358, 246), point(742, 630)], fill="white")
    draw.rectangle([point(268, 366), point(418, 705)], fill="white")
    draw.rounded_rectangle([point(268, 632), point(418, 778)], radius=round(canvas * scale * .024),
                           fill="white" if monochrome else "#598CFF")
    draw.polygon([point(268, 629), point(418, 629), point(268, 752)], fill="white")

    draw.rounded_rectangle([point(457, 317), point(566, 447)], radius=round(canvas * scale * .006), fill=clear)
    draw.polygon([point(377, 429), point(646, 429), point(511, 569)], fill=clear)
    image = image.resize((size, size), Image.Resampling.LANCZOS)
    if background:
        image = image.convert("RGB")
    image.save(ASSETS / name, optimize=True)


if __name__ == "__main__":
    ASSETS.mkdir(parents=True, exist_ok=True)
    render("icon.png", 1024, 1.06, background=COBALT)
    render("adaptive-icon.png", 1024, .85)
    render("adaptive-monochrome.png", 1024, .85, monochrome=True)
    render("logo.png", 192, 1.22, background="#1048D3")
