"""Renders the extension icons (16, 48, 128 px) from the Sophr mark in brand/logo.svg: the green mark on the dark
rounded square. Also brand/avatar.png (640 px, square, for the Telegram bot's profile picture, which Telegram crops to
a circle), store/images/icon-128.png for the Chrome Web Store, and the site's favicons. usage (from the repo root): python3 extension/tools/make_icons.py"""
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
    # site favicons, under names of their own so browsers that cached the old icon fetch these
    paths = ''.join(f'<path d="{d}"/>' for d in re.findall(r' d="([^"]+)"', open('brand/logo.svg').read()))
    k = 0.55  # mark height / tile height, as the 48 px icon
    sc = 64 * k / 76
    tx, ty = (64 - 60 * sc) / 2, (64 - 76 * sc) / 2
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="13" fill="#07100c"/>'
           f'<g fill="#3ee08f" transform="translate({tx:.2f} {ty:.2f}) scale({sc:.4f})">{paths}</g></svg>\n')
    open('site/assets/favicon.svg', 'w').write(svg)
    icon(32, 22).save('site/assets/favicon-32.png')
    icon(180, 104, radius=0).convert('RGB').save('site/assets/apple-touch-icon.png')
    icon(48, 30).save('site/favicon.ico', sizes=[(16, 16), (32, 32), (48, 48)])
    print('wrote site favicons')
