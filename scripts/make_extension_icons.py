from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "resources" / "icon.png"
TARGET = ROOT / "extensions" / "public" / "icons"
SIZES = (16, 32, 48, 96, 128)


def main() -> None:
    image = Image.open(SOURCE).convert("RGBA")
    TARGET.mkdir(parents=True, exist_ok=True)
    for size in SIZES:
        resized = image.resize((size, size), Image.Resampling.LANCZOS)
        resized.save(TARGET / f"{size}.png", "PNG", optimize=True)
        print(f"{TARGET / f'{size}.png'} ({size}x{size})")


if __name__ == "__main__":
    main()
