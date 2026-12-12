"""Create 5 synthetic test images for Photo Check."""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent / "test_images"
OUT.mkdir(parents=True, exist_ok=True)


def watered_plant(path: Path) -> None:
    img = Image.new("RGB", (320, 240), (210, 230, 200))
    d = ImageDraw.Draw(img)
    d.rectangle((120, 140, 200, 220), fill=(139, 90, 43))  # pot
    d.ellipse((110, 100, 210, 160), fill=(40, 140, 60))  # leaves
    d.ellipse((140, 70, 180, 110), fill=(50, 160, 70))
    for x, y in ((130, 120), (170, 115), (155, 95), (145, 130)):
        d.ellipse((x, y, x + 8, y + 10), fill=(60, 140, 220))  # water drops
    img.save(path)


def set_table(path: Path) -> None:
    img = Image.new("RGB", (320, 240), (245, 230, 200))
    d = ImageDraw.Draw(img)
    d.rectangle((40, 100, 280, 200), fill=(160, 110, 60))  # table
    d.ellipse((70, 120, 130, 160), fill=(240, 240, 240))  # plate
    d.ellipse((190, 120, 250, 160), fill=(240, 240, 240))
    d.rectangle((95, 125, 105, 155), fill=(180, 180, 190))  # spoon
    d.rectangle((215, 125, 225, 155), fill=(180, 180, 190))
    img.save(path)


def unrelated_car(path: Path) -> None:
    img = Image.new("RGB", (320, 240), (180, 200, 230))
    d = ImageDraw.Draw(img)
    d.rectangle((60, 110, 260, 170), fill=(200, 40, 40))  # car body
    d.rectangle((100, 80, 200, 110), fill=(220, 80, 80))
    d.ellipse((80, 155, 120, 195), fill=(30, 30, 30))
    d.ellipse((200, 155, 240, 195), fill=(30, 30, 30))
    img.save(path)


def blank(path: Path) -> None:
    Image.new("RGB", (320, 240), (255, 255, 255)).save(path)


def dark(path: Path) -> None:
    Image.new("RGB", (320, 240), (5, 5, 5)).save(path)


def main() -> None:
    watered_plant(OUT / "01_watered_plant.png")
    set_table(OUT / "02_set_table.png")
    unrelated_car(OUT / "03_unrelated.png")
    blank(OUT / "04_blank.png")
    dark(OUT / "05_dark.png")
    print("wrote", OUT)
    for p in sorted(OUT.glob("*.png")):
        print(" ", p.name, p.stat().st_size)


if __name__ == "__main__":
    main()
