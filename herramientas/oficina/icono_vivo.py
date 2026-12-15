"""Ícono de "DIMACO en VIVO" (oficina/icon.png) — 15-dic-2026 (Moisés): nombre del tablero y un ícono que aluda a "en vivo":
fondo oscuro, logo DIMACO en caja blanca, punto rojo de transmisión con ondas y la leyenda EN VIVO."""
from PIL import Image, ImageDraw, ImageFont
W = H = 512
im = Image.new('RGBA', (W, H), (10, 16, 24, 255)); d = ImageDraw.Draw(im)
d.rounded_rectangle([0, 0, W - 1, H - 1], radius=96, fill=(14, 23, 35, 255))
logo = Image.open('logos/dimaco.png').convert('RGBA'); lw, lh = logo.size
bw = W - 96; bh = int(bw * lh / lw) + 28
d.rounded_rectangle([48, 40, 48 + bw, 40 + bh], radius=28, fill='white')
lg = logo.resize((bw - 40, int((bw - 40) * lh / lw))); im.alpha_composite(lg, (68, 54))
cx, cy = W // 2 - 110, 335
for r, a in [(92, 70), (66, 120), (40, 200)]:
    d.arc([cx - r, cy - r, cx + r, cy + r], 300, 60, fill=(255, 77, 79, a), width=12)
    d.arc([cx - r, cy - r, cx + r, cy + r], 120, 240, fill=(255, 77, 79, a), width=12)
d.ellipse([cx - 22, cy - 22, cx + 22, cy + 22], fill=(255, 59, 48, 255))
f = ImageFont.truetype('/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf', 74)
d.text((cx + 120, cy - 82), 'EN', font=f, fill='white')
d.text((cx + 120, cy - 2), 'VIVO', font=f, fill=(255, 77, 79, 255))
f2 = ImageFont.truetype('/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf', 50)
t = 'DIMACO'; w = d.textlength(t, font=f2); d.text(((W - w) / 2, 432), t, font=f2, fill=(201, 214, 230, 255))
im.save('oficina/icon.png'); print('oficina/icon.png', im.size)
