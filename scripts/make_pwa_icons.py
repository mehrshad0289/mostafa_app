#!/usr/bin/env python3
"""ساخت آیکون‌های اپ موبایل (PWA) فم بانک از public/logo.png — جلسه ۷۱.

خروجی‌ها:
- public/pwa/icon-512.png و icon-192.png  → purpose=any؛ مربع سرمه‌ای لوگو
  به‌صورت full-bleed با گوشهٔ گرد (شفاف) — آیکون اصلی اپ.
- public/pwa/icon-maskable-512.png و -192.png → purpose=maskable؛ مربع لوگو
  در ناحیهٔ امن (~۷۶٪ وسط) روی پس‌زمینهٔ گرادیان سرمه‌ای هم‌رنگ لبه‌های لوگو.
- app/apple-icon.png → مربع کاملِ مات ۱۸۰×۱۸۰ (iOS خودش گردگوشه می‌کند؛
  گوشهٔ شفاف روی iOS سیاه می‌شود، پس آیکون مات full-bleed می‌سازیم).

اجرا: python3 scripts/make_pwa_icons.py  (از ریشهٔ پروژه)
"""
import os

from PIL import Image, ImageDraw

SRC = "public/logo.png"
OUT_DIR = "public/pwa"

im = Image.open(SRC).convert("RGBA")
w, h = im.size
px = im.load()

# ---------- ۱) مرز مربع سرمه‌ایِ لوگو (پس‌زمینه سفید/شفاف حذف می‌شود) ----------
navy = Image.new("L", (w, h), 0)
np_ = navy.load()
for y in range(h):
    for x in range(w):
        r, g, b, a = px[x, y]
        if a > 200 and (r + g + b) / 3 < 150:
            np_[x, y] = 255
bbox = navy.getbbox()
square = im.crop(bbox)
sw, sh = square.size
print(f"bbox={bbox} size={sw}x{sh}")

# ---------- ۲) رنگ لبهٔ بالا/پایین مربع (برای گرادیان maskable) ----------
def row_color(img: Image.Image, y: int, frac: float = 0.3):
    w2, _ = img.size
    p2 = img.load()
    xs = range(int(w2 * frac), int(w2 * (1 - frac)))
    rows = [p2[x, y] for x in xs if p2[x, y][3] > 200]
    if not rows:
        return (20, 40, 90)
    n = len(rows)
    return tuple(sum(c[i] for c in rows) // n for i in range(3))

top = row_color(square, 3)
bot = row_color(square, sh - 4)
print(f"edge colors: top={top} bottom={bot}")

os.makedirs(OUT_DIR, exist_ok=True)

# ---------- ۳) آیکون any — full-bleed گوشه‌گرد ----------
def rounded(img: Image.Image, radius_ratio: float = 0.20) -> Image.Image:
    s = img.size[0]
    mask = Image.new("L", (s, s), 0)
    d = ImageDraw.Draw(mask)
    d.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * radius_ratio), fill=255)
    out = img.convert("RGBA")
    out.putalpha(mask)
    return out

big = square.resize((512, 512), Image.LANCZOS)
rounded(big).save(f"{OUT_DIR}/icon-512.png")
rounded(big.resize((192, 192), Image.LANCZOS)).save(f"{OUT_DIR}/icon-192.png")

# ---------- ۴) آیکون maskable — گرادیان + لوگو در ناحیهٔ امن ----------
grad = Image.new("RGBA", (512, 512))
gp = grad.load()
for y in range(512):
    t = y / 511
    col = tuple(round(top[i] + (bot[i] - top[i]) * t) for i in range(3)) + (255,)
    for x in range(512):
        gp[x, y] = col
inner = square.resize((389, 389), Image.LANCZOS)  # ۷۶٪ — امن برای ماسک دایره‌ای
grad.alpha_composite(inner, ((512 - 389) // 2, (512 - 389) // 2))
grad.save(f"{OUT_DIR}/icon-maskable-512.png")
grad.resize((192, 192), Image.LANCZOS).save(f"{OUT_DIR}/icon-maskable-192.png")

# ---------- ۵) apple-touch-icon — مربع مات full-bleed ----------
square.resize((180, 180), Image.LANCZOS).save("app/apple-icon.png")

# ---------- گزارش ----------
for path in [
    f"{OUT_DIR}/icon-192.png",
    f"{OUT_DIR}/icon-512.png",
    f"{OUT_DIR}/icon-maskable-192.png",
    f"{OUT_DIR}/icon-maskable-512.png",
    "app/apple-icon.png",
]:
    with Image.open(path) as chk:
        # نسبت پیکسل غیرشفاف — نشان می‌دهد آیکون خالی نیست
        alpha = chk.convert("RGBA").getchannel("A")
        filled = sum(1 for v in alpha.getdata() if v > 0) / (chk.size[0] * chk.size[1])
        print(f"OK {path} {chk.size} mode={chk.mode} filled={filled:.2f}")
