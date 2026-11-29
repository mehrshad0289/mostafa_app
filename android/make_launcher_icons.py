#!/usr/bin/env python3
"""ساخت آیکون‌های لانچر اندروید از آیکون‌های PWA موجود در public/pwa/.

- mipmap-*/ic_launcher.png   : آیکون‌های legacy (گرد گوشه‌دار، از icon-512.png)
- mipmap-*/ic_launcher_fg.png: لایهٔ foreground آیکون adaptive (از icon-maskable-512.png)

اجرا از هرجای ریپو:  python3 android/make_launcher_icons.py
نیاز: Pillow
"""
from PIL import Image
import os

HERE = os.path.dirname(os.path.abspath(__file__))
PWA = os.path.join(HERE, "..", "public", "pwa")
RES = os.path.join(HERE, "res")

# (پوشهٔ density، اندازهٔ پیکسلی) — legacy 48dp، adaptive foreground بوم 108dp
LEGACY = [
    ("mipmap-mdpi", 48),
    ("mipmap-hdpi", 72),
    ("mipmap-xhdpi", 96),
    ("mipmap-xxhdpi", 144),
    ("mipmap-xxxhdpi", 192),
]
FOREGROUND = [
    ("mipmap-mdpi", 108),
    ("mipmap-hdpi", 162),
    ("mipmap-xhdpi", 216),
    ("mipmap-xxhdpi", 324),
    ("mipmap-xxxhdpi", 432),
]


def load(path):
    return Image.open(path).convert("RGBA")


def save(img, folder, name):
    d = os.path.join(RES, folder)
    os.makedirs(d, exist_ok=True)
    img.save(os.path.join(d, name), "PNG")
    print(f"{folder}/{name}: {img.size[0]}x{img.size[1]}")


def main():
    any_icon = load(os.path.join(PWA, "icon-512.png"))
    maskable = load(os.path.join(PWA, "icon-maskable-512.png"))

    for folder, size in LEGACY:
        save(any_icon.resize((size, size), Image.LANCZOS), folder, "ic_launcher.png")

    for folder, size in FOREGROUND:
        save(maskable.resize((size, size), Image.LANCZOS), folder, "ic_launcher_fg.png")

    print("done")


if __name__ == "__main__":
    main()
