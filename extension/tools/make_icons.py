"""Renders the extension icons (16, 48, 128 px) from the Sophr mark in brand/logo.svg: the green mark on the dark
rounded square. Also brand/avatar.png (640 px, square, for the Telegram bot's profile picture, which Telegram crops to
a circle), and store/images/icon-128.png for the Chrome Web Store. usage (from the repo root): python3 extension/tools/make_icons.py"""
import re
from PIL import Image, ImageDraw

BG, MARK = (7, 16, 12, 255), (62, 224, 143, 255)
SS = 16  # supersampling


def shapes():
    """The paths of brand/logo.svg as point lists (M, L, Q and Z only), in its 60 x 76 box."""
    svg = open('brand/logo.svg').read()
    out = []
    for d in re.findall(r' d="([^"]+)"', svg):
        tok = re.findall(r'[MLQZ]|-?[\d.]+', d)
        pts, i, cmd = [], 0, None
        while i < len(tok):
            if tok[i] in 'MLQZ':
                cmd = tok[i]; i += 1
                if cmd == 'Z': continue
            if cmd in 'ML':
                pts.append((float(tok[i]), float(tok[i + 1]))); i += 2
            elif cmd == 'Q':
                (x0, y0), cx, cy, x1, y1 = pts[-1], *map(float, tok[i:i + 4]); i += 4
                for k in range(1, 9):
                    t = k / 8
                    pts.append(((1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x1, (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y1))
        out.append(pts)
    return out


def icon(size, mark_h, radius=0.2):
    S = size * SS
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, S - 1, S - 1), radius=round(S * radius), fill=BG) if radius else d.rectangle((0, 0, S - 1, S - 1), fill=BG)
    k = mark_h * SS / 76
    ox, oy = (S - 60 * k) / 2, (S - 76 * k) / 2
    for pts in shapes():
        d.polygon([(ox + x * k, oy + y * k) for x, y in pts], fill=MARK)
    return im.resize((size, size), Image.LANCZOS)


if __name__ == '__main__':
    for size, h in ((16, 11.5), (48, 30), (128, 76)):
        icon(size, h).save(f'extension/icons/{size}.png')
        print(f'wrote extension/icons/{size}.png')
    icon(640, 300, radius=0).save('brand/avatar.png')
    print('wrote brand/avatar.png')
    # Chrome Web Store icon: 96 x 96 artwork centred on a transparent 128 x 128 canvas
    store = Image.new('RGBA', (128, 128), (0, 0, 0, 0))
    store.alpha_composite(icon(96, 57), (16, 16))
    store.save('store/images/icon-128.png')
    print('wrote store/images/icon-128.png')
