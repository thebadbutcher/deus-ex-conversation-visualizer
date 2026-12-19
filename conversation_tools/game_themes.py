"""Write the game's colour themes as page themes: the menu themes and the HUD themes, kept apart as in the game.

usage: python game_themes.py "<game folder>" "<output .ts file>"
Reads the ColorThemeMenu_* and ColorThemeHUD_* classes in System/DeusEx.u (read-only). Each theme colours
its kind of screen: backgrounds, borders or title bars, titles, buttons (face, normal, focus and disabled
text), body text, lists (text, highlighted text, highlight, focus) and the cursor. Every one of those becomes
a page colour with the same job. Text that would be too faint to read on the page is lightened just enough.
"""
import json
import re
import sys

from upkg import Pkg

# the order of each kind's colours (ColorThemeMenu.colorNames / ColorThemeHUD.colorNames)
SLOTS = {
    "Menu": ["Background", "TitleBackground", "TitleText", "ButtonFace", "ButtonTextNormal", "ButtonTextFocus",
             "ButtonTextDisabled", "HelpText", "ListText", "ListTextHighlight", "ListHighlight", "ListFocus",
             "Cursor"],
    "HUD": ["Background", "Borders", "TitleText", "ButtonFace", "ButtonTextNormal", "ButtonTextFocus",
            "ButtonTextDisabled", "HeaderText", "NormalText", "ListText", "ListTextHighlight", "ListHighlight",
            "ListFocus", "Cursor"],
}


def class_defaults(p: Pkg, e: dict) -> dict:
    """A class's default properties sit at the end of its export: find the start that parses to the end."""
    end = e["off"] + e["size"]
    for start in range(e["off"], end):
        p.exports.append({"off": start, "size": end - start, "flags": 0, "class": 0, "name": "x"})
        idx = len(p.exports)
        try:
            out = p.props(idx)
        except Exception:
            out = None
        p.exports.pop()
        p.cache.pop(idx, None)
        if out and "Colors" in out and p.p == end:
            return out
    raise ValueError("no default properties in " + e["name"])


# ---- colour maths (sRGB, WCAG contrast) ----
BLACK, WHITE = (0, 0, 0), (255, 255, 255)


def rgb(h: str) -> tuple:
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def hexc(c) -> str:
    return "#" + "".join(f"{max(0, min(255, round(v))):02x}" for v in c)


def mix(a, b, t: float):
    """t of a, the rest b"""
    return tuple(x * t + y * (1 - t) for x, y in zip(a, b))


def lum(c) -> float:
    f = [v / 255 for v in c]
    f = [v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4 for v in f]
    return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]


def contrast(a, b) -> float:
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def readable(c, on, ratio: float = 4.5):
    """The colour itself if it reads on `on`; otherwise lightened towards white just until it does."""
    t = 0.0
    while contrast(mix(WHITE, c, t), on) < ratio and t < 1:
        t += 0.02
    return mix(WHITE, c, t)


def page_colours(kind: str, c: dict) -> dict:
    """The page's colour roles from one theme's colours (c: slot name -> rgb)."""
    # the game draws its windows as dark textures tinted by the background colour
    bg = mix(c["Background"], BLACK, 0.10)
    band = mix(c["Background"], BLACK, 0.16)
    card = mix(c["Background"], BLACK, 0.23)
    btn = mix(c["ButtonFace"], BLACK, 0.30)
    list_hi = mix(c["ListHighlight"], band, 0.45)
    if kind == "HUD":
        titlebar = band
        line = readable(mix(c["Borders"], bg, 0.6), bg, 3)
        title = readable(c["TitleText"], band)
        head = readable(c["HeaderText"], band)
        ink = readable(c["NormalText"], card)
        dim = readable(mix(ink, bg, 0.62), card)
        accent = c["HeaderText"]
    else:
        titlebar = mix(c["TitleBackground"], BLACK, 0.35)
        line = readable(mix(c["TitleBackground"], bg, 0.7), bg, 3)
        title = readable(readable(c["TitleText"], titlebar), band)
        head = title
        # menus use list text only in lists; their other text is help text
        ink = readable(c["HelpText"], card)
        dim = readable(mix(ink, bg, 0.62), card)
        accent = c["TitleText"]
    jc = readable(accent, card)
    return {
        "bg": bg, "band": band, "card": card, "line": line, "titlebar": titlebar,
        "title": title, "head": head, "ink": ink, "dim": dim,
        "btn-bg": btn,
        "btn-ink": readable(c["ButtonTextNormal"], btn),
        "btn-ink-hi": readable(c["ButtonTextFocus"], btn),
        "btn-ink-off": readable(c["ButtonTextDisabled"], btn, 2.5),
        "list-ink": readable(c["ListText"], band),
        "list-hi": list_hi,
        "list-hi-ink": readable(c["ListTextHighlight"], list_hi),
        "list-focus": mix(c["ListFocus"], band, 0.14),
        "cursor": readable(c["Cursor"], band, 3),
        "jc": jc, "jcbg": mix(jc, bg, 0.16),
        "chart": readable(accent, band, 3),
    }


def offered(p: Pkg) -> set:
    """The themes the game puts in its menus: DeusExPlayer.CreateColorThemeManager() adds each one with
    ThemeManager.AddTheme(Class'ColorTheme..._...'). Classes it doesn't add (ColorThemeMenu_Blue, a leftover
    whose colours are red) can't be picked in the game. Names are compared in lower case, as Unreal does."""
    return {n.decode().lower() for n in re.findall(rb"AddTheme\(Class'(ColorTheme(?:Menu|HUD)_\w+)'\)", p.d)}


def read_kind(p: Pkg, kind: str) -> list:
    prefix = f"ColorTheme{kind}_"
    slots = SLOTS[kind]
    in_game = offered(p)
    themes = []
    for e in p.exports:
        if not e["name"].startswith(prefix) or p.class_name(e["class"]) != "Class":
            continue
        if e["name"].lower() not in in_game:
            continue
        props = class_defaults(p, e)
        cols = {}
        for i, slot in enumerate(slots):
            v = props.get("Colors" if i == 0 else f"Colors[{i}]")
            if isinstance(v, bytes):
                cols[slot] = rgb(v.hex())
        key = e["name"][len(prefix):]
        name = re.sub(r"([a-z])([A-Z])", r"\1 \2", key).replace("Nightvision", "Night Vision")
        name = name.replace("And", "and")
        themes.append({"id": key, "name": name, "cols": cols})
    # a colour a theme leaves out is its Default theme's
    base = next(t for t in themes if t["id"] == "Default")["cols"]
    out = []
    for t in sorted(themes, key=lambda t: (t["id"] != "Default", t["name"])):
        cols = {s: t["cols"].get(s, base.get(s, WHITE)) for s in slots}
        out.append({
            "id": t["id"], "name": t["name"],
            "game": {s: hexc(v) for s, v in cols.items()},
            "page": {k: hexc(v) for k, v in page_colours(kind, cols).items()},
        })
    return out


def main() -> None:
    p = Pkg(sys.argv[1] + "/System/DeusEx.u")
    menu, hud = read_kind(p, "Menu"), read_kind(p, "HUD")
    with open(sys.argv[2], "w", encoding="utf-8", newline="\n") as f:
        f.write("// Generated by conversation_tools/game_themes.py from the colour themes in the game's DeusEx.u.\n"
                "// \"game\" holds a theme's own colours; \"page\" the page colours made from them. Do not edit.\n"
                "export interface GameTheme {\n  id: string;\n  name: string;\n"
                "  game: Record<string, string>;\n  page: Record<string, string>;\n}\n\n"
                f"export const MENU_THEMES: GameTheme[] = {json.dumps(menu, indent=2)};\n\n"
                f"export const HUD_THEMES: GameTheme[] = {json.dumps(hud, indent=2)};\n")
    print(f"{len(menu)} menu themes: " + ", ".join(t["name"] for t in menu))
    print(f"{len(hud)} HUD themes: " + ", ".join(t["name"] for t in hud))


if __name__ == "__main__":
    main()
