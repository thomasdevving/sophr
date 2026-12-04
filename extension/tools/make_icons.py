"""Draw the Tilt mark (a tilted rounded square with a slot) as PNG icons without any image library."""
import zlib, struct, math
def png(n, path):
    ang = math.radians(-12); ca, sa = math.cos(ang), math.sin(ang)
    def inside(x, y):   # coordinates in [-1, 1], rotated
        u, v = x * ca + y * sa, -x * sa + y * ca
        def rrect(u, v, w, h, r):
            dx, dy = max(abs(u) - (w - r), 0), max(abs(v) - (h - r), 0)
            return dx * dx + dy * dy <= r * r
        outer = rrect(u, v, .86, .86, .28)
        slot = rrect(u, v + .06, .5, .18, .08)
        return outer and not slot
    rows = []
    ss = 4
    for j in range(n):
        row = bytearray([0])
        for i in range(n):
            c = sum(inside((i + (a + .5) / ss) / n * 2 - 1, (j + (b + .5) / ss) / n * 2 - 1) for a in range(ss) for b in range(ss)) / ss ** 2
            row += bytes([0x6f, 0xd3, 0x8a, int(255 * c)])
        rows.append(bytes(row))
    raw = b''.join(rows)
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', n, n, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))
for n in (16, 48, 128): png(n, f'icons/{n}.png')
print('icons written')
