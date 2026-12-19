"""Write the game's readable texts for the site: emails, books, newspapers, bulletins and datacubes.

usage: python texts.py "<game folder>" "<site folder>"
Reads System/DeusExText.u and the maps (read-only) and writes <site folder>/js/texts.js.
"""
import html
import json
import pathlib
import re
import sys

from upkg import Pkg

KINDS = {"Email": "email", "Book": "book", "Newspaper": "newspaper", "Bulletin": "bulletin", "Datacube": "datacube"}
NAME = re.compile(r"^(\d\d)_(Email|Book|Newspaper|Bulletin|Datacube)\d+$")
MENU = re.compile(r"^(\d\d)_(EmailMenu|BulletinMenu)(?:_(.+))?$")
HEADER = re.compile(r"^\s*<B>\s*(From|To|Cc|Subject)\s*:\s*</B>\s*(.*)$", re.I | re.S)
INLINE = re.compile(r"<(/?)(B|I|PLAYERNAME|PLAYERFIRSTNAME)>", re.I)


def strings(pkg: Pkg) -> dict:
    """Every ExtString in the package: name -> text."""
    out = {}
    for e in pkg.exports:
        if pkg.class_name(e["class"]) == "ExtString" and e["size"] > 0:
            pkg.p = e["off"]
            pkg.ci()  # end of the (empty) property list
            n = pkg.ci()
            out[e["name"]] = pkg.d[pkg.p:pkg.p + n - 1].decode("latin-1") if n > 0 else ""
    return out


def plain(s: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]*>", "", s)).strip()


def inline(s: str) -> str:
    """One paragraph's text as safe HTML: only bold, italics and the player's name survive."""
    out, open_ = [], []
    pos = 0
    for m in INLINE.finditer(s):
        out.append(html.escape(re.sub(r"<[^>]*>", "", s[pos:m.start()]), quote=False))
        pos = m.end()
        closing, tag = m.group(1), m.group(2).upper()
        if tag == "PLAYERNAME":
            out.append('<span class="pn" title="The real name you typed when you started a new game">[your name]</span>')
        elif tag == "PLAYERFIRSTNAME":
            out.append('<span class="pn" title="The first name you typed when you started a new game">[your first name]</span>')
        elif closing:
            if tag.lower() in open_:
                open_.remove(tag.lower())
                out.append(f"</{tag.lower()}>")
        elif tag.lower() not in open_:
            open_.append(tag.lower())
            out.append(f"<{tag.lower()}>")
    out.append(html.escape(re.sub(r"<[^>]*>", "", s[pos:]), quote=False))
    out += [f"</{t}>" for t in reversed(open_)]
    return "".join(out).strip()


def parse(raw: str) -> dict:
    """Split a text into its designer note, email header fields and body paragraphs."""
    note = " ".join(plain(m) for m in re.findall(r"<COMMENT>(.*?)(?:</COMMENT>|$)", raw, re.I | re.S))
    t = re.sub(r"<COMMENT>.*?(?:</COMMENT>|$)", "", raw, flags=re.I | re.S)
    t = re.sub(r"<(DC|FILE|EMAIL)=[^>]*>|<LOG>", "", t, flags=re.I)
    paras = [p.strip("\r\n") for p in re.split(r"<P>", t, flags=re.I)]
    if paras and not paras[0].strip():
        paras = paras[1:]
    head = {}
    while paras and len(head) < 4 and (m := HEADER.match(paras[0])):
        head[m.group(1).lower()] = plain(m.group(2))
        paras = paras[1:]
    body, blank = [], True
    for p in paras:
        align = ""
        for tag, cls in (("JC", "c"), ("JR", "r"), ("JL", "")):
            if re.search(f"<{tag}>", p, re.I):
                align = cls or align
                p = re.sub(f"<{tag}>", "", p, flags=re.I)
        h = inline(p)
        if not plain(h):
            if not blank:
                body.append('<p class="gap"></p>')
            blank = True
            continue
        body.append(f'<p class="{align}">{h}</p>' if align else f"<p>{h}</p>")
        blank = False
    while body and body[-1] == '<p class="gap"></p>':
        body.pop()
    first = next((p for p in paras if plain(p)), "")
    return {"note": note, "head": head, "html": "".join(body), "first": first}


def title_of(kind: str, doc: dict, menu_title: str | None) -> str:
    if menu_title:
        return menu_title
    if kind == "email":
        return doc["head"].get("subject") or "(no subject)"
    first = doc["first"]
    bold = re.fullmatch(r"\s*(?:<J[CLR]>)?\s*<B>(.*?)(?:</B>)?\s*", first, re.I | re.S)
    text = plain(bold.group(1) if bold and kind != "datacube" else first)
    return text if len(text) <= 70 else text[:67].rsplit(" ", 1)[0] + "…"


def main() -> None:
    game, site = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
    texts = strings(Pkg(str(game / "System" / "DeusExText.u")))

    # mailboxes and bulletin boards list their items with titles
    mailbox: dict[str, list[str]] = {}
    menu_titles: dict[str, str] = {}
    accounts: dict[str, list[str]] = {}  # "06" -> account names with a mailbox in that mission
    for name, t in texts.items():
        m = MENU.match(name)
        if not m:
            continue
        if m.group(2) == "EmailMenu":
            accounts.setdefault(m.group(1), []).append(m.group(3))
            for e in re.findall(r"<EMAIL=([^,>]+),([^,>]*),", t, re.I):
                mailbox.setdefault(e[0], []).append(m.group(3))
                menu_titles.setdefault(e[0], e[1].strip())
        else:
            for f in re.findall(r"<FILE=([^,>]+),([^>]*)>", t, re.I):
                menu_titles[f[0]] = f[1].strip()

    # where things are: a map lists the name of every datacube, book or bulletin board placed in it,
    # and the user names of its computers' accounts
    maps = {p.stem: p.read_bytes().lower() for p in sorted((game / "Maps").glob("*.dx"))}

    def maps_naming(name: str) -> list[str]:
        key = name.lower().encode("latin-1") + b"\x00"
        return [m for m, b in maps.items() if key in b]

    def maps_with_account(mission: str, account: str) -> list[str]:
        a = account.lower().encode("latin-1")
        key = bytes([len(a) + 1]) + a + b"\x00"  # stored as a length-prefixed string
        return [m for m, b in maps.items() if m.startswith(mission) and key in b]

    bulletin_maps = {}
    for name in texts:
        m = MENU.match(name)
        if m and m.group(2) == "BulletinMenu":
            for f in re.findall(r"<FILE=([^,>]+),", texts[name], re.I):
                bulletin_maps[f] = maps_naming(name)

    out = []
    for name, raw in texts.items():
        m = NAME.match(name)
        if not m:
            continue
        mission, kind = m.group(1), KINDS[m.group(2)]
        doc = parse(raw)
        item = {"id": name, "kind": kind, "mission": mission, "title": title_of(kind, doc, menu_titles.get(name))}
        if kind == "email":
            item.update({k: v for k, v in doc["head"].items() if v})
            boxes = mailbox.get(name, [])
            item["mailboxes"] = boxes
            item["maps"] = sorted({mp for a in boxes for mp in maps_with_account(mission, a)})
        elif kind == "bulletin":
            item["maps"] = bulletin_maps.get(name, [])
        else:
            item["maps"] = maps_naming(name)
        if doc["note"]:
            item["note"] = doc["note"]
        item["html"] = doc["html"]
        out.append(item)

    out.sort(key=lambda x: (x["mission"], list(KINDS.values()).index(x["kind"]), x["id"]))
    dest = site / "js" / "texts.js"
    dest.parent.mkdir(parents=True, exist_ok=True)
    blob = json.dumps(out, ensure_ascii=False, separators=(",", ":"))
    dest.write_text("// Generated by conversation_tools/texts.py from the game's DeusExText.u. Do not edit.\n"
                    f"window.DX_TEXTS={blob};\n", encoding="utf-8", newline="\n")

    from collections import Counter
    print(f"{len(out)} texts: {dict(Counter(x['kind'] for x in out))}")
    print(f"not found in any map: {dict(Counter(x['kind'] for x in out if not x['maps']))}")
    print(f"emails in no mailbox: {sum(1 for x in out if x['kind'] == 'email' and not x['mailboxes'])}")
    print(f"{dest} is {dest.stat().st_size / 1e3:.0f} KB")


if __name__ == "__main__":
    main()
