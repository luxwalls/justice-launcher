#!/usr/bin/env python3
"""Generate the built-in Justice Wardrobe: 20 capes + 20 matching skins.

Run:  python3 scripts/gen_wardrobe.py
Needs Pillow (pip install pillow).

Outputs:
  public/wardrobe/capes/<id>.png     64x32 cape textures (cape face at 0,0 10x16)
  public/wardrobe/skins/<id>.png     64x64 classic skins
  src/lib/wardrobe.ts                design list used by the UI
Edit DESIGNS or the glyphs below and run again to add or change designs.
"""

from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
CAPES = ROOT / "public" / "wardrobe" / "capes"
SKINS = ROOT / "public" / "wardrobe" / "skins"

# 6x6 glyph bitmaps used on the cape and the back of the matching skin.
GLYPHS = {
    "moon": [".####.", "##....", "#.....", "#.....", "##....", ".####."],
    "flame": ["..#...", ".##...", ".###..", "#####.", "####..", ".#...."],
    "snow": ["#.#.#.", ".###..", "#####.", ".###..", "#.#.#.", "......"],
    "wave": ["......", ".###..", "##..##", "#....#", "......", "##..##"],
    "bolt": ["...###", "..##..", ".###..", "...##.", "...##.", "..##.."],
    "petal": ["..#...", ".###..", "##.##.", ".###..", "..#...", "...#.."],
    "eye": ["......", ".####.", "#.##.#", "#.##.#", ".####.", "......"],
    "crown": ["#..#..", "#.#.#.", "#####.", "#####.", ".#.#..", "..#..."],
    "spiral": [".####.", "#....#", "#.##.#", "#.##.#", "#....#", ".###.."],
    "star": ["..##..", "..##..", "######", ".####.", "..##..", ".#..#."],
    "diamond": [".####.", "##..##", "##..##", ".####.", "..##..", "......"],
    "leaf": ["...###", "..###.", ".###..", "###...", ".#....", "#....."],
    "ring": [".####.", "#....#", "#....#", "#....#", "#....#", ".####."],
    "mask": [".####.", "##..##", "######", ".####.", ".#..#.", "......"],
    "orb": [".####.", "######", "######", "######", "######", ".####."],
    "grid": ["#.#.#.", ".#.#.#", "#.#.#.", ".#.#.#", "#.#.#.", "......"],
    "sun": ["#.##.#", ".####.", "######", "######", ".####.", "#.##.#"],
    "drop": ["..##..", "..##..", ".####.", "######", "######", ".####."],
    "wing": ["##....", "###...", "####..", ".###..", ".##...", "..#..."],
    "cross": ["##..##", ".##.#.", "..##..", "..##..", ".##.#.", "##..##"],
    "heart": [".#..#.", "######", "######", ".####.", "..##..", "......"],
    "tree": ["..##..", ".####.", "######", "..##..", "..##..", ".####."],
}

# id, name, tagline, dark, base, bright, glow, glyph
DESIGNS = [
    ("ender", "Ender", "Violet void walker", "#150a30", "#4c1d95", "#a78bfa", "#f0abfc", "moon"),
    ("ember", "Ember", "Born in the Nether", "#260806", "#b91c1c", "#fb923c", "#fde047", "flame"),
    ("frost", "Frostbite", "Cold as the peaks", "#0a2238", "#0e7490", "#7dd3fc", "#e0f2fe", "snow"),
    ("tide", "Tide", "Ruler of the deep", "#04202c", "#0e7490", "#22d3ee", "#a5f3fc", "wave"),
    ("thunder", "Thunder", "Strike fast", "#12122a", "#4338ca", "#facc15", "#fef9c3", "bolt"),
    ("sakura", "Sakura", "Spring blade", "#3a0d24", "#db2777", "#f9a8d4", "#fff1f2", "petal"),
    ("shadow", "Shadow", "Silent step", "#0b0b12", "#374151", "#9ca3af", "#e5e7eb", "eye"),
    ("gold", "Royal Gold", "Crown of fortune", "#2a1a04", "#b45309", "#f5c542", "#fef3c7", "crown"),
    ("neon", "Neon Pulse", "Turn it up", "#06131a", "#0d9488", "#39ff14", "#ecfccb", "spiral"),
    ("aurora", "Aurora", "Night sky lights", "#081a2f", "#0d9488", "#34d399", "#c7f9e3", "star"),
    ("crimson", "Crimson", "Blade dancer", "#2a050d", "#be123c", "#ef4444", "#fecdd3", "heart"),
    ("emerald", "Emerald", "Jungle guardian", "#04241a", "#047857", "#10b981", "#d1fae5", "leaf"),
    ("galaxy", "Galaxy", "Across the stars", "#0d0628", "#6d28d9", "#a78bfa", "#fde68a", "ring"),
    ("nether", "Nether", "Ash and fire", "#1a0505", "#7f1d1d", "#f97316", "#fed7aa", "flame"),
    ("prism", "Prism", "Every color at once", "#12122a", "#db2777", "#f472b6", "#fde68a", "diamond"),
    ("void", "Void", "Nothing remains", "#05050a", "#312e81", "#6366f1", "#c7d2fe", "orb"),
    ("circuit", "Circuit", "Wired for speed", "#03140f", "#0f766e", "#2dd4bf", "#99f6e4", "grid"),
    ("sunset", "Sunset", "Golden hour", "#2b0f2e", "#c2410c", "#fb923c", "#fde68a", "sun"),
    ("toxic", "Toxic", "Handle with care", "#101a04", "#4d7c0f", "#a3e635", "#ecfccb", "drop"),
    ("royal", "Royal Blue", "Knight of the realm", "#0a1235", "#1d4ed8", "#3b82f6", "#bfdbfe", "wing"),
]


def rgb(hex_color):
    if isinstance(hex_color, (tuple, list)):
        return tuple(hex_color[:3])
    h = hex_color.lstrip("#")
    return tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))


def mix(a, b, t):
    ca, cb = rgb(a), rgb(b)
    return tuple(round(ca[i] + (cb[i] - ca[i]) * t) for i in range(3)) + (255,)


def alpha(color, a=255):
    if isinstance(color, str):
        return rgb(color) + (a,)
    return (color[0], color[1], color[2], a)


def fill(img, x, y, w, h, color):
    px = img.load()
    for yy in range(y, y + h):
        for xx in range(x, x + w):
            if 0 <= xx < img.width and 0 <= yy < img.height:
                px[xx, yy] = color


def grad(img, x, y, w, h, c1, c2, vertical=True):
    px = img.load()
    n = (h if vertical else w) - 1
    for yy in range(h):
        for xx in range(w):
            t = (yy if vertical else xx) / n if n > 0 else 0.0
            tx, ty = x + xx, y + yy
            if 0 <= tx < img.width and 0 <= ty < img.height:
                px[tx, ty] = mix(c1, c2, t)


def open_side(img, x, y, w, h, c_dark, c_base, c_bright, c_glow, edge="right", stripe=True):
    """A 4px wide, 12px tall side face (arms, legs, body sides)."""
    grad(img, x, y, w, h, c_dark, c_base, vertical=True)


def make_cape(design):
    _id, _name, _tag, dark, base, bright, glow, glyph = design
    img = Image.new("RGBA", (64, 32), (0, 0, 0, 0))
    px = img.load()
    # Cape face: 10 x 16 at (0, 0)
    for y in range(16):
        t = y / 15
        for x in range(10):
            c = mix(dark, base, 0.25 + 0.75 * t)
            if x in (0, 9):
                c = mix(base, bright, 0.75)
            if x in (1, 8) and y > 1:
                c = mix(c, bright, 0.25)
            if y == 0:
                c = mix(bright, glow, 0.35)
            elif y == 1:
                c = mix(base, bright, 0.5)
            elif y == 14:
                c = mix(base, dark, 0.25)
                if x in (2, 4, 5, 7):
                    c = mix(bright, glow, 0.4)
            elif y == 15:
                c = mix(dark, "#000000", 0.35)
            px[x, y] = alpha(c)
    # Stars near the shoulders
    for (sx, sy) in ((2, 2), (5, 3), (7, 2), (3, 12), (6, 13)):
        px[sx, sy] = alpha(mix(glow, base, 0.35))
    # Emblem with a soft shadow underneath
    rows = GLYPHS[glyph]
    gx, gy = 2, 4
    for dy, row in enumerate(rows):
        for dx, ch in enumerate(row):
            if ch != "#":
                continue
            if gy + dy + 1 < 14:
                px[gx + dx, gy + dy + 1] = alpha(mix(dark, "#000000", 0.4))
            px[gx + dx, gy + dy] = alpha(mix(glow, bright, 0.2))
    # Clasp pixels on the collar
    px[4, 0] = alpha(glow)
    px[5, 0] = alpha(glow)
    return img


def make_skin(design):
    _id, _name, _tag, dark, base, bright, glow, glyph = design
    img = Image.new("RGBA", (64, 64), (0, 0, 0, 0))

    skin = "#e9b48b"
    skin_sh = "#c68b64"
    hair = mix(dark, base, 0.35)
    hair_hi = mix(hair, bright, 0.45)
    jacket_top = mix(base, bright, 0.25)
    jacket_bot = mix(dark, base, 0.55)
    pants_top = mix(dark, "#000000", 0.15)
    pants_bot = mix(dark, "#000000", 0.45)
    shoe = mix(dark, "#000000", 0.6)
    sleeve_top = mix(base, bright, 0.18)
    sleeve_bot = mix(dark, base, 0.6)

    # ---- Head ----
    # top / bottom / right / front / left / back
    fill(img, 8, 0, 8, 8, hair)
    for i in range(8):
        img.putpixel((8 + i, 0 + i // 2), alpha(hair_hi))
        img.putpixel((8 + i, 7 - i // 2), alpha(mix(hair, dark, 0.35)))
    img.putpixel((11, 3), alpha(glow))
    img.putpixel((12, 3), alpha(glow))
    fill(img, 16, 0, 8, 8, alpha(rgb(skin_sh)))
    fill(img, 0, 8, 8, 8, alpha(rgb(skin)))
    fill(img, 0, 8, 8, 3, hair)
    fill(img, 7, 11, 1, 2, alpha(rgb(skin_sh)))  # ear
    fill(img, 16, 8, 8, 8, alpha(rgb(skin)))
    fill(img, 16, 8, 8, 3, hair)
    fill(img, 16, 11, 1, 2, alpha(rgb(skin_sh)))  # ear
    # front face (8,8)
    fill(img, 8, 8, 8, 8, alpha(rgb(skin)))
    fill(img, 8, 8, 8, 2, hair)
    img.putpixel((9, 10), alpha(hair))
    img.putpixel((14, 10), alpha(hair))
    img.putpixel((11, 9), alpha(glow))  # accent hair strand
    img.putpixel((12, 9), alpha(glow))
    img.putpixel((11, 10), alpha(glow))
    # eyes: white + colored pupil
    w = alpha((245, 248, 255))
    p = alpha(mix(bright, glow, 0.4))
    img.putpixel((9, 12), w)
    img.putpixel((10, 12), p)
    img.putpixel((13, 12), p)
    img.putpixel((14, 12), w)
    img.putpixel((11, 13), alpha(rgb(skin_sh)))
    img.putpixel((12, 13), alpha(rgb(skin_sh)))
    img.putpixel((11, 14), alpha(mix(skin_sh, "#5b2b2b", 0.5)))
    img.putpixel((12, 14), alpha(mix(skin_sh, "#5b2b2b", 0.5)))
    # back of head (24,8): hair + bright streak
    fill(img, 24, 8, 8, 8, hair)
    for y in range(8):
        img.putpixel((27, 8 + y), alpha(hair_hi))
        img.putpixel((28, 8 + y), alpha(hair_hi))
    img.putpixel((27, 11), alpha(glow))
    img.putpixel((28, 11), alpha(glow))

    # ---- Body ----
    fill(img, 20, 16, 8, 4, alpha(mix(jacket_top, bright, 0.15)))  # top
    fill(img, 28, 16, 8, 4, alpha(mix(jacket_bot, "#000000", 0.2)))  # bottom
    # front (20,20): jacket + zip + emblem
    grad(img, 20, 20, 8, 12, jacket_top, jacket_bot)
    fill(img, 23, 20, 2, 10, alpha(mix(dark, bright, 0.35)))  # zipper strip
    fill(img, 23, 22, 2, 1, alpha(glow))
    fill(img, 20, 30, 8, 2, alpha(mix(bright, dark, 0.55)))  # hem
    rows = GLYPHS[glyph]
    for dy, row in enumerate(rows[:5]):
        for dx, ch in enumerate(row[:4]):
            if ch == "#":
                img.putpixel((26 + dx, 21 + dy), alpha(mix(glow, bright, 0.2)))
    # back (32,20): jacket + large emblem matching the cape
    grad(img, 32, 20, 8, 12, jacket_top, jacket_bot)
    fill(img, 32, 30, 8, 2, alpha(mix(bright, dark, 0.55)))
    rows = GLYPHS[glyph]
    for dy, row in enumerate(rows):
        for dx, ch in enumerate(row):
            if ch != "#":
                continue
            xx, yy = 33 + dx, 22 + dy
            if yy < 30:
                img.putpixel((xx, yy), alpha(mix(glow, bright, 0.2)))
    # body sides
    grad(img, 16, 20, 4, 12, jacket_top, jacket_bot)
    grad(img, 28, 20, 4, 12, jacket_top, jacket_bot)
    fill(img, 16, 29, 4, 3, alpha(mix(bright, dark, 0.55)))
    fill(img, 28, 29, 4, 3, alpha(mix(bright, dark, 0.55)))

    # ---- Arms (classic 4px) ----
    def arm(x, y):
        # top
        fill(img, x + 4, y, 4, 4, alpha(sleeve_top))
        # front + back
        grad(img, x + 4, y + 4, 4, 8, sleeve_top, sleeve_bot)
        grad(img, x + 12, y + 4, 4, 8, sleeve_top, sleeve_bot)
        # sides
        grad(img, x, y + 4, 4, 8, sleeve_top, sleeve_bot)
        grad(img, x + 8, y + 4, 4, 8, sleeve_top, sleeve_bot)
        # cuff + hand
        for ox in (x, x + 4, x + 8, x + 12):
            fill(img, ox, y + 12, 4, 2, alpha(mix(bright, glow, 0.15)))
            fill(img, ox, y + 14, 4, 2, alpha(rgb(skin)))
        fill(img, x + 8, y, 4, 4, alpha(rgb(skin)))  # palm

    arm(40, 16)  # right arm: top(44,16) front(44,20) back(52,20) right(40,20) left(48,20)
    arm(32, 48)  # left arm: top(36,48) front(36,52) back(44,52) right(32,52) left(40,52)

    # ---- Legs ----
    def leg(x, y):
        fill(img, x + 4, y, 4, 4, alpha(pants_top))
        grad(img, x + 4, y + 4, 4, 8, pants_top, pants_bot)
        grad(img, x + 12, y + 4, 4, 8, pants_top, pants_bot)
        grad(img, x, y + 4, 4, 8, pants_top, pants_bot)
        grad(img, x + 8, y + 4, 4, 8, pants_top, pants_bot)
        fill(img, x, y + 12, 16, 3, alpha(shoe))
        fill(img, x, y + 12, 4, 1, alpha(mix(shoe, glow, 0.25)))
        fill(img, x + 8, y + 4, 1, 7, alpha(mix(bright, pants_top, 0.45)))  # side stripe
        fill(img, x + 12, y + 4, 1, 7, alpha(mix(bright, pants_top, 0.45)))

    leg(0, 16)  # right leg
    leg(16, 48)  # left leg

    return img


def main():
    CAPES.mkdir(parents=True, exist_ok=True)
    SKINS.mkdir(parents=True, exist_ok=True)
    for design in DESIGNS:
        did = design[0]
        make_cape(design).save(CAPES / f"{did}.png")
        make_skin(design).save(SKINS / f"{did}.png")

    lines = [
        "// Built by scripts/gen_wardrobe.py. Edit the script and run it again to change the wardrobe.",
        "export interface WardrobeDesign {",
        "  id: string;",
        "  name: string;",
        "  tagline: string;",
        "  /** Main colors, also used for the tile glow. */",
        "  dark: string;",
        "  base: string;",
        "  bright: string;",
        "  glow: string;",
        "}",
        "",
        "export const WARDROBE: WardrobeDesign[] = [",
    ]
    for (did, name, tag, dark, base, bright, glow, _glyph) in DESIGNS:
        lines.append(
            f"  {{ id: '{did}', name: '{name}', tagline: '{tag}', dark: '{dark}', base: '{base}', bright: '{bright}', glow: '{glow}' }},"
        )
    lines += [
        "];",
        "",
        "export const capeUrl = (id: string) => `/wardrobe/capes/${id}.png`;",
        "export const skinUrl = (id: string) => `/wardrobe/skins/${id}.png`;",
        "",
        "export function findDesign(id?: string | null) {",
        "  if (!id) return null;",
        "  return WARDROBE.find((d) => d.id === id) ?? null;",
        "}",
        "",
    ]
    (ROOT / "src" / "lib" / "wardrobe.ts").write_text("\n".join(lines), encoding="utf-8")
    print(f"wrote {len(DESIGNS)} capes, {len(DESIGNS)} skins and src/lib/wardrobe.ts")


if __name__ == "__main__":
    main()
