"""Turn Deus Ex conversations (DeusExConText.u) into node/edge graphs."""
import csv, os
from upkg import Pkg

SKIP = {"ConEventMoveCamera", "ConEventComment", "ConEventAnimation"}
PERSONA = ["credits", "health", "skill points"]
COND = ["less than", "at most", "more than", "at least", "exactly"]


ITEMS = {
    "WeaponGEPGun": "GEP gun", "WeaponRifle": "sniper rifle", "WeaponMiniCrossbow": "mini-crossbow",
    "WeaponLAM": "LAM grenade", "WeaponEMPGrenade": "EMP grenade", "WeaponGasGrenade": "gas grenade",
    "WeaponNanoVirusGrenade": "scramble grenade", "WeaponLAW": "LAW rocket", "WeaponPepperGun": "pepper gun",
    "WeaponProd": "riot prod", "WeaponHideAGun": "PS20", "WeaponNanoSword": "Dragon's Tooth sword",
    "WeaponPlasmaRifle": "plasma rifle", "WeaponFlamethrower": "flamethrower", "WeaponShuriken": "throwing knives",
    "Multitool": "multitool", "Lockpick": "lockpick", "NanoKey": "nano key", "MedKit": "medkit",
    "BioelectricCell": "bioelectric cell", "AugmentationCannister": "augmentation canister",
    "AugmentationUpgradeCannister": "augmentation upgrade canister", "Ammo10mm": "10mm ammo",
    "Ammo3006": "30.06 ammo", "Ammo762mm": "7.62mm ammo", "AmmoShell": "shotgun shells", "AmmoRocket": "rockets",
    "AmmoDartPoison": "tranquilizer darts", "AmmoDart": "darts", "VialAmbrosia": "vial of Ambrosia",
}

def split_camel(s):
    import re
    return re.sub(r"(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|(?<=[a-z])(?=[0-9])", " ", s)

def item_name(cls):
    if cls in ITEMS:
        return ITEMS[cls]
    if cls.startswith("Image"):
        return "image of " + split_camel(cls.split("_", 1)[-1])
    base = cls[6:] if cls.startswith("Weapon") else cls[4:] + " ammo" if cls.startswith("Ammo") else cls
    words = split_camel(base).split()
    return " ".join(w if w.isupper() else w.lower() for w in words)

def article(noun):
    if noun.endswith(("ammo", "darts", "shells", "rockets", "knives")) or noun[:1].isupper() or noun.startswith("image of"):
        return noun
    return ("an " if noun[:1].lower() in "aeiou" else "a ") + noun

def person(s):
    return "JC" if s == "JCDenton" else split_camel(s)


import re as _re
NAMES = set()

def flag_phrase(name):
    """Plain-English reading of a flag name, e.g. M01BoughtScope -> 'bought scope'."""
    m = _re.match(r"(.+)_Played$", name)
    if m:
        return f'already had "{split_camel(m.group(1))}"'
    m = _re.match(r"(.+?)_(Dead|Unconscious|Hostile|Wandering)$", name)
    if m:
        return f'{split_camel(m.group(1))} is {m.group(2).lower()}'
    base = _re.sub(r"^M\d\d_?", "", name)
    words = split_camel(base.replace("_", " ")).split()
    out = []
    for i, w in enumerate(words):
        if w.lower() == "player":
            out.append("JC")
        elif w.isupper() or w in NAMES:
            out.append(w)
        else:
            out.append(w.lower())
    return " ".join(out)

def flag_cond(name, value):
    p = flag_phrase(name)
    if value:
        return p
    if p.startswith("already had"):
        return "hasn't had" + p[len("already had"):] + " yet"
    if p.endswith(" is dead"):
        return p[:-len("dead")] + "alive"
    if " is " in p:
        return p.replace(" is ", " is not ", 1)
    first, _, rest = p.partition(" ")
    if first == "can":
        return "can't " + rest
    if first == "has":
        return "hasn't " + rest
    if first in ("bought", "got", "met", "found", "gave", "saw", "told", "knows") or first.endswith("ed"):
        return "hasn't " + p if first != "knows" else "doesn't know " + rest
    return "not " + p

def flag_question(name):
    return flag_phrase(name) + "?"

def conds(fl):
    return " and ".join(flag_cond(f, v) for f, v in fl)

def raw(fl):
    return " and ".join(f'{f} = {"true" if v else "false"}' for f, v in fl)

def set_text(fl):
    on = list(dict.fromkeys(flag_phrase(f) for f, v in fl if v))
    off = list(dict.fromkeys(flag_phrase(f) for f, v in fl if not v))
    parts = (["Remember: " + ", ".join(on)] if on else []) + (["Clear: " + ", ".join(off)] if off else [])
    return "; ".join(parts)

def nice(ident):
    """Readable form of a goal/trigger identifier, e.g. GetEquippedForNSFPursuit -> get equipped for NSF pursuit."""
    words = split_camel(_re.sub(r"^M\d\d_?", "", ident).replace("_", " ")).split()
    return " ".join(w if w.isupper() or w in NAMES else w.lower() for w in words)

def cap(s):
    return s[:1].upper() + s[1:]


def simplify(nodes, edges, start):
    """Merge duplicate lines and collapse 'what does JC carry' check ladders into one menu."""
    byid = {n["id"]: n for n in nodes}
    def outs(i): return [e for e in edges if e["from"] == i]
    def indeg(i): return sum(1 for e in edges if e["to"] == i)
    def dedupe_edges():
        seen, res = set(), []
        for e in edges:
            k = (e["from"], e["to"], e["label"])
            if k not in seen:
                seen.add(k); res.append(e)
        return res
    # 1. identical speech lines (same speaker, text and exits) recorded several times
    changed = True
    while changed:
        changed = False
        groups = {}
        for n in nodes:
            if n["kind"] != "speech" or n["id"] == start:
                continue
            k = (n["s"], n["text"], n["label"].startswith("ChoiceSpeechLabel"),
                 tuple(sorted((e["to"], e["label"]) for e in outs(n["id"]))))
            groups.setdefault(k, []).append(n)
        for g in groups.values():
            if len(g) < 2:
                continue
            keep = g[0]
            keep["alts"] = keep.get("alts", [keep["sid"]]) + [x["sid"] for x in g[1:]]
            drop = {x["id"] for x in g[1:]}
            for e in edges:
                if e["to"] in drop:
                    e["to"] = keep["id"]
            edges[:] = [e for e in edges if e["from"] not in drop]
            nodes[:] = [n for n in nodes if n["id"] not in drop]
            changed = True
        edges[:] = dedupe_edges()
    byid = {n["id"]: n for n in nodes}
    # 2. check ladders: has X? yes->menu A, no-> has Y? yes->menu B ... no->menu Z
    def target(c, lab):
        t = [e["to"] for e in outs(c) if e["label"] == lab]
        return byid.get(t[0]) if t else None
    for top in list(nodes):
        if top["id"] not in byid or top.get("sub") != "object":
            continue
        if any(byid[e["from"]].get("sub") == "object" and e["label"] == "no" for e in edges if e["to"] == top["id"]):
            continue  # not the top of a ladder
        steps, cur, last = [], top, None
        while True:
            y, n = target(cur["id"], "yes"), target(cur["id"], "no")
            if not y or not n or y["kind"] != "choice" or indeg(y["id"]) != 1:
                steps = []; break
            steps.append((f'if JC has {article(cur["item"])}', y))
            if n["kind"] == "choice" and indeg(n["id"]) == 1:
                last = n; break
            if n.get("sub") == "object" and indeg(n["id"]) == 1:
                cur = n; continue
            steps = []; break
        if not steps:
            continue
        groups = steps + [("if JC has none of those", last)]
        ladder, cur = [top["id"]], top
        while True:
            n = target(cur["id"], "no")
            if n["kind"] == "choice":
                break
            ladder.append(n["id"]); cur = n
        opts = {}
        for cond, menu in groups:
            for e in outs(menu["id"]):
                opts.setdefault(e["to"], {"conds": [], "label": e["label"]})["conds"].append(cond)
        drop = set(ladder[1:]) | {m["id"] for _, m in groups}
        edges[:] = [e for e in edges if e["from"] not in drop and e["from"] != top["id"]]
        nodes[:] = [n for n in nodes if n["id"] not in drop]
        top.update(kind="choice", text="Player choice", note="Options depend on what JC carries")
        top.pop("sub", None)
        for to, o in opts.items():
            conds = o["conds"]
            lab = "" if len(conds) == len(groups) else " or ".join([conds[0]] + [c[3:] for c in conds[1:]])
            if o["label"]:
                lab = f'{lab} and {o["label"][3:]}' if lab else o["label"]
            edges.append({"from": top["id"], "to": to, "label": lab})
        byid = {n["id"]: n for n in nodes}
    return nodes, edges


class ConGraphs:
    def __init__(self, context_path, csv_path, audio_root):
        self.p = Pkg(context_path)
        self.audio_root = audio_root
        self.cls = lambda i: self.p.class_name(self.p.exports[i - 1]["class"])
        self.convs = {}
        for i in range(1, len(self.p.exports) + 1):
            if self.cls(i) == "Conversation":
                self.convs[i] = self.p.props(i)
        for c in self.convs.values():
            NAMES.update(w for w in split_camel(c.get("conOwnerName", "")).split() if len(w) > 2)
        NAMES.difference_update({"JC", "Terrorist", "Commander", "Trooper", "Guard", "Boat", "Police", "Bum", "Male", "Female", "Barks", "Bark"})
        self.by_name = {}
        for i, c in self.convs.items():
            self.by_name.setdefault(c["conName"], i)
        self.csv = {}
        with open(csv_path, encoding="utf-8-sig", newline="") as f:
            for r in csv.DictReader(f):
                self.csv[r["mp3_file"].replace("\\", "/")] = r

    def ref(self, v):
        return v[1] if isinstance(v, tuple) and v[1] > 0 else None

    def flags(self, ref):
        out = []
        while ref:
            fp = self.p.props(ref)
            out.append((fp.get("FlagName", "?"), bool(fp.get("Value", False))))
            ref = self.ref(fp.get("nextFlagRef"))
        return out

    def audio(self, pkg, sid):
        rel = f"DeusExConAudio{pkg}/ConAudio{pkg}_{sid}.mp3"
        r = self.csv.get(rel)
        return rel if r and r["file_exists"] == "yes" else ""

    def build(self, ci):
        conv = self.convs[ci]
        pkg = conv["audioPackageName"]
        # linear event list + label index
        events, labels = [], {}
        e = self.ref(conv.get("eventList"))
        seen = set()
        while e and e not in seen:
            seen.add(e)
            events.append(e)
            pr = self.p.props(e)
            if pr.get("Label"):
                labels.setdefault(pr["Label"].lower(), e)  # Unreal names are case-insensitive
            e = self.ref(pr.get("nextEvent"))
        nxt = {events[k]: (events[k + 1] if k + 1 < len(events) else None) for k in range(len(events))}
        nodes, edges = {}, []

        def resolve(ev, guard=0):
            """First visible event from ev, following skipped events and same-conversation jumps."""
            while ev and guard < 500:
                guard += 1
                c = self.cls(ev)
                pr = self.p.props(ev)
                if c in SKIP:
                    ev = nxt.get(ev)
                elif c == "ConEventJump":
                    tgt = self.ref(pr.get("jumpCon"))
                    if tgt and tgt != ci:
                        return ev  # cross-conversation: visible node
                    lab = pr.get("jumpLabel", "")
                    ev = labels.get(lab.lower()) if lab else (events[0] if events else None)
                    if ev is None:
                        return ("missing", lab)
                else:
                    return ev
            return None

        def label_target(lab):
            ev = labels.get(lab.lower())
            return resolve(ev) if ev else ("missing", lab)

        def nid(t):
            if t is None:
                return None
            if isinstance(t, tuple):
                k = f"missing:{t[1]}"
                nodes.setdefault(k, {"id": k, "kind": "end", "text": f'Jumps to label "{t[1]}", which doesn\'t exist: conversation ends'})
                return k
            visit(t)
            return f"e{t}"

        def link(a, t, label=""):
            b = nid(t)
            if b is None:
                b = "end"
                nodes.setdefault("end", {"id": "end", "kind": "end", "text": "End"})
            edges.append({"from": a, "to": b, "label": label})

        def visit(ev):
            k = f"e{ev}"
            if k in nodes:
                return
            c = self.cls(ev)
            pr = self.p.props(ev)
            n = {"id": k}
            nodes[k] = n
            after = resolve(nxt.get(ev))
            if c == "ConEventSpeech":
                sp = self.p.props(self.ref(pr["ConSpeech"]))
                n.update(kind="speech", s=pr.get("speakerName", ""), to=pr.get("speakingToName", ""),
                         text=sp.get("Speech", ""), sid=sp.get("soundID"), a=self.audio(pkg, sp.get("soundID")),
                         label=pr.get("Label", ""))
                if not self.ref(pr.get("nextEvent")):
                    after = None
                link(k, after)
            elif c == "ConEventChoice":
                n.update(kind="choice", text="Player choice")
                ch = self.ref(pr.get("ChoiceList"))
                while ch:
                    cp = self.p.props(ch)
                    cond = self.flags(self.ref(cp.get("flagRef")))
                    link(k, label_target(cp.get("choiceLabel", "")), ("if " + conds(cond)) if cond else "")
                    ch = self.ref(cp.get("nextChoice"))
            elif c == "ConEventCheckFlag":
                f = self.flags(self.ref(pr.get("flagRef")))
                n["raw"] = raw(f)
                if len(f) == 1 and not f[0][1]:
                    # ask the positive question and swap the exits
                    n.update(kind="check", text=cap(flag_question(f[0][0])))
                    link(k, after, "yes")
                    link(k, label_target(pr.get("setLabel", "")), "no")
                else:
                    n.update(kind="check", text=cap(flag_question(f[0][0])) if len(f) == 1 else cap(conds(f)) + "?")
                    link(k, label_target(pr.get("setLabel", "")), "yes")
                    link(k, after, "no")
            elif c == "ConEventCheckObject":
                item = item_name(pr.get("ObjectName", "?"))
                n.update(kind="check", sub="object", item=item, text=f"Does JC have {article(item)}?")
                link(k, after, "yes")
                link(k, label_target(pr.get("failLabel", "")), "no")
            elif c == "ConEventCheckPersona":
                pt = PERSONA[pr.get("personaType", 0)] if pr.get("personaType", 0) < 3 else "?"
                cd = COND[pr.get("condition", 0)] if pr.get("condition", 0) < 5 else "?"
                n.update(kind="check", text=f'Does JC have {cd} {pr.get("Value", 0)} {pt}?')
                link(k, label_target(pr.get("jumpLabel", "")), "yes")
                link(k, after, "no")
            elif c == "ConEventRandomLabel":
                n.update(kind="check", random=True, text="Picks one at random" + (", in turn" if pr.get("bCycleEvents") else ""))
                for lab in pr.get("labels", []):
                    link(k, label_target(lab), "")
            elif c == "ConEventTransferObject":
                n.update(kind="action", text=f'{person(pr.get("fromName", "?"))} gives {person(pr.get("toName", "?"))} {article(item_name(pr.get("ObjectName", "?")))}')
                if pr.get("failLabel"):
                    link(k, after, "ok")
                    link(k, label_target(pr["failLabel"]), "no room")
                else:
                    link(k, after)
            elif c == "ConEventJump":
                tgt = self.convs.get(self.ref(pr.get("jumpCon")), {})
                n.update(kind="end", text=f'Continues in {tgt.get("conName", "?")}' + (f' at "{pr["jumpLabel"]}"' if pr.get("jumpLabel") else ""))
            elif c == "ConEventEnd":
                n.update(kind="end", text="End")
            else:
                txt = {
                    "ConEventSetFlag": lambda: set_text(self.flags(self.ref(pr.get("flagRef")))),
                    "ConEventAddGoal": lambda: ("Goal done: " if pr.get("bGoalCompleted") else "New goal: ") + nice(pr.get("goalName", "")),
                    "ConEventAddNote": lambda: "Note: " + pr.get("noteText", ""),
                    "ConEventTrigger": lambda: "Triggers event: " + nice(pr.get("triggerTag", "")),
                    "ConEventAddCredits": lambda: f'Credits {pr.get("creditsToAdd", 0):+d}',
                    "ConEventAddSkillPoints": lambda: f'Skill points +{pr.get("pointsToAdd", 0)}',
                }.get(c, lambda: c.replace("ConEvent", ""))()
                n.update(kind="action", text=txt)
                if c == "ConEventSetFlag":
                    n["raw"] = raw(self.flags(self.ref(pr.get("flagRef"))))
                link(k, after)

        start = nid(resolve(events[0] if events else None))
        nodes, edges = simplify(list(nodes.values()), edges, start)
        used = {sid for n in nodes if n["kind"] == "speech" for sid in n.get("alts", [n["sid"]])}
        unused = []
        for ev in events:
            if self.cls(ev) == "ConEventSpeech":
                pr = self.p.props(ev)
                sp = self.p.props(self.ref(pr["ConSpeech"]))
                if sp.get("soundID") not in used:
                    unused.append({"id": f"u{sp.get('soundID')}", "kind": "speech", "s": pr.get("speakerName", ""),
                                   "text": sp.get("Speech", ""), "sid": sp.get("soundID"), "label": pr.get("Label", ""),
                                   "a": self.audio(pkg, sp.get("soundID"))})
        return {
            "id": conv["conName"], "owner": conv.get("conOwnerName", ""), "pkg": pkg,
            "needs": conds(self.flags(self.ref(conv.get("flagRefList")))),
            "start": start, "nodes": nodes, "edges": edges,
            "infolink": bool(conv.get("bDataLinkCon")), "unused": unused,
        }
