// The Statistics tab: who talks the most, how long conversations are, and so on.
// Everything is counted from the conversation data; the filters at the top scope every figure below them.
import { el, esc, name } from "./dom";
import { kindOf, missionName, storyIndex } from "./picker";
import type { TextItem } from "./texts";
import type { Conv } from "./types";

/** Speaker ids that are the same person in another spot of the game. */
const ALIASES: Record<string, string> = {
  JockInHelicopter: "Jock",
  M11WaltonButton: "WaltonSimons",
  SimonsButton: "WaltonSimons",
  SmugglerDoorBell: "Smuggler",
};
const speakerName = (s: string) => name(ALIASES[s] || s).replace(/_/g, " ");

const TYPES: Record<string, string> = {
  "": "All types",
  talk: "Conversations",
  infolink: "Infolinks (radio messages)",
  bark: "Barks",
  written: "Written texts (emails, books, newspapers…)",
};

interface Line {
  speaker: string;
  seconds: number;
  words: number;
  text: string;
  conv: Conv;
}
interface Speaker {
  name: string;
  seconds: number;
  lines: number;
  words: number;
  convs: Set<string>;
}
interface ConvTotal {
  conv: Conv;
  lines: number;
  seconds: number;
}
interface Row {
  label: string;
  value: number;
  shown: string;
  /** tooltip: [value, what it is] pairs, the first one leads */
  tip: [string, string][];
}

// ---- formatting ----
const n0 = (n: number) => Math.round(n).toLocaleString("en-US");
const n1 = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
/** 45 s · 4.5 min · 72 min · 8 h 52 min */
function duration(sec: number): string {
  if (sec < 60) return `${Math.round(sec)} s`;
  if (sec < 600) return `${n1(sec / 60)} min`;
  if (sec < 3600) return `${n0(sec / 60)} min`;
  const m = Math.round(sec / 60);
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}
/** 0:45 · 2:05 */
const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;
const wordCount = (t: string) => t.split(/\s+/).filter(Boolean).length;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
};
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const convLink = (c: Conv) => `<a href="#${esc(encodeURIComponent(c.id))}">${esc(c.title)}</a>`;
const clip = (t: string, n = 140) => (t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t);

// ---- state ----
let all: Conv[] = [];
let typeFilter = "";
let missionFilter = "";
/** What the selected type calls one item and many, for headings, buttons and table columns. */
const NOUNS: Record<string, { one: string; many: string }> = {
  "": { one: "conversation", many: "conversations" },
  talk: { one: "conversation", many: "conversations" },
  infolink: { one: "infolink", many: "infolinks" },
  bark: { one: "bark", many: "barks" },
};
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
let noun = NOUNS[""];
let measure: "seconds" | "lines" | "words" | "convs" = "seconds";
let built = false;
const root = el("stats");
const tips = new WeakMap<Element, [string, string][]>();

/** Spoken lines in the conversations (each recording once; lines no path reaches are left out). */
function linesOf(cs: Conv[]): Line[] {
  const out: Line[] = [];
  const seen = new Set<string>();
  for (const c of cs)
    for (const n of c.nodes)
      if (n.kind === "speech" && n.a && !seen.has(n.a)) {
        seen.add(n.a);
        out.push({
          speaker: speakerName(n.s || "?"),
          seconds: n.d || 0,
          words: wordCount(n.text),
          text: n.text,
          conv: c,
        });
      }
  return out;
}

// ---- charts: plain HTML so they read and scale like the rest of the page ----
function bars(rows: Row[], label: string): string {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    `<div class="hbars" role="list" aria-label="${esc(label)}">` +
    rows
      .map(
        (r, i) =>
          `<div class="hb" role="listitem" tabindex="0" data-tip="${i}" aria-label="${esc(r.label)}: ${esc(r.shown)}">` +
          `<span class="hb-l">${esc(r.label)}</span><span class="hb-t"><span class="hb-b" style="width:${(r.value / max) * 84}%"></span>` +
          `<span class="hb-v">${esc(r.shown)}</span></span></div>`,
      )
      .join("") +
    "</div>"
  );
}

function columns(rows: Row[], label: string): string {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    `<div class="cols" role="list" aria-label="${esc(label)}">` +
    rows
      .map(
        (r, i) =>
          `<div class="col" role="listitem" tabindex="0" data-tip="${i}" aria-label="${esc(r.label)}: ${esc(r.shown)}">` +
          `<span class="col-v">${esc(r.shown)}</span><span class="col-b" style="height:${(r.value / max) * 100}%"></span>` +
          `<span class="col-l">${esc(r.label)}</span></div>`,
      )
      .join("") +
    "</div>"
  );
}

function table(head: string[], body: string[][], numeric: number[] = []): string {
  const cell = (tag: string, i: number, v: string) =>
    `<${tag}${numeric.includes(i) ? ' class="num"' : ""}>${v}</${tag}>`;
  return (
    `<table><thead><tr>${head.map((h, i) => cell("th", i, esc(h))).join("")}</tr></thead><tbody>` +
    body.map((r) => `<tr>${r.map((v, i) => cell("td", i, v)).join("")}</tr>`).join("") +
    "</tbody></table>"
  );
}
const asTable = (html: string) => `<details class="tbl"><summary>Show as a table</summary>${html}</details>`;

/** Put a chart into its slot and give its marks their tooltips. */
function mount(slot: string, html: string, rows: Row[]): void {
  const box = root.querySelector<HTMLElement>(`[data-slot="${slot}"]`)!;
  box.innerHTML = html;
  for (const m of box.querySelectorAll<HTMLElement>("[data-tip]")) tips.set(m, rows[Number(m.dataset.tip)].tip);
}

// ---- the tab ----
function filtered(): Conv[] {
  return all.filter((c) => (!typeFilter || kindOf(c) === typeFilter) && (!missionFilter || c.pkg === missionFilter));
}

function render(): void {
  const body = root.querySelector<HTMLElement>(".st-body")!;
  if (typeFilter === "written") {
    // nothing spoken: only the emails, books, newspapers, bulletins and datacubes
    body.innerHTML = "";
    return renderTexts(body);
  }
  const cs = filtered();
  const lines = linesOf(cs);
  const totals: ConvTotal[] = cs.map((c) => {
    const own = c.nodes.filter((n) => n.kind === "speech");
    return { conv: c, lines: own.length, seconds: sum(own.map((n) => n.d || 0)) };
  });
  const seconds = sum(lines.map((l) => l.seconds));
  const speakers = new Map<string, Speaker>();
  for (const l of lines) {
    let s = speakers.get(l.speaker);
    if (!s) speakers.set(l.speaker, (s = { name: l.speaker, seconds: 0, lines: 0, words: 0, convs: new Set() }));
    s.seconds += l.seconds;
    s.lines++;
    s.words += l.words;
    s.convs.add(l.conv.id);
  }
  const people = [...speakers.values()];
  const scope =
    [typeFilter ? TYPES[typeFilter].toLowerCase() : "", missionFilter ? missionName(missionFilter) : ""]
      .filter(Boolean)
      .join(", ") || "the whole game";

  if (!cs.length) {
    body.innerHTML = '<p class="st-empty">Nothing matches these filters.</p>';
    return;
  }
  const choices = sum(cs.map((c) => c.choices));
  const options = sum(
    cs.map((c) => {
      const points = new Set(c.nodes.filter((n) => n.kind === "choice").map((n) => n.id));
      return c.edges.filter((e) => points.has(e.from)).length;
    }),
  );
  const jc = speakers.get("JC Denton");
  noun = NOUNS[typeFilter] || NOUNS[""];
  const One = cap(noun.one);
  const Many = cap(noun.many);
  // only conversations branch on the player's choices; infolinks play straight through
  const branches = typeFilter !== "infolink";
  body.innerHTML = `
    <section class="st-figures" aria-label="Totals for ${esc(scope)}">
      <div class="hero"><span class="hero-v">${esc(duration(seconds))}</span><span class="hero-l">of recorded speech in ${esc(scope)}</span></div>
      <div class="tiles">
        <div class="tile"><span class="tile-l">${esc(typeFilter ? TYPES[typeFilter] : "Conversations, infolinks and barks")}</span><span class="tile-v">${n0(cs.length)}</span></div>
        <div class="tile"><span class="tile-l">Voice lines</span><span class="tile-v">${n0(lines.length)}</span></div>
        <div class="tile"><span class="tile-l">Characters who speak</span><span class="tile-v">${n0(people.length)}</span></div>
        ${choices ? `<div class="tile"><span class="tile-l">Player choices</span><span class="tile-v">${n0(choices)}</span><span class="tile-s">${n0(options)} answers to pick from</span></div>` : ""}
        <div class="tile"><span class="tile-l">Average length</span><span class="tile-v">${n1(lines.length / cs.length)} lines</span>
          <span class="tile-s">${esc(duration(seconds / cs.length))} · median ${n0(median(totals.map((t) => t.lines)))} lines</span></div>
        ${jc ? `<div class="tile"><span class="tile-l">Spoken by JC Denton</span><span class="tile-v">${n0((jc.lines / lines.length) * 100)}%</span><span class="tile-s">of the lines, ${n0((jc.seconds / seconds) * 100)}% of the time</span></div>` : ""}
      </div>
    </section>

    <section class="st-card">
      <div class="st-head"><div><h2>Who talks the most</h2><p>Top 15 of ${n0(people.length)} speakers. Hover or focus a bar for all four counts.</p></div>
        <div class="seg" role="group" aria-label="Measure">${(
          [
            ["seconds", "Speaking time"],
            ["lines", "Lines"],
            ["words", "Words"],
            ["convs", Many],
          ] as const
        )
          .map(([k, t]) => `<button type="button" data-measure="${k}" aria-pressed="${measure === k}">${t}</button>`)
          .join("")}</div></div>
      <div data-slot="speakers"></div>
    </section>

    <section class="st-card">
      <div class="st-head"><div><h2>How long ${noun.many} are</h2><p>Spoken lines in each one${branches ? ", counting every branch" : ""}. Average ${n1(lines.length / cs.length)}, median ${n0(median(totals.map((t) => t.lines)))}.</p></div></div>
      <div data-slot="lengths"></div>
    </section>

    ${
      missionFilter
        ? ""
        : `<section class="st-card"><div class="st-head"><div><h2>Speech in each mission</h2><p>Minutes of recorded speech, in story order.</p></div></div><div data-slot="missions"></div></section>`
    }

    <div class="st-pair">
      <section class="st-card"><div class="st-head"><div><h2>Longest ${noun.many}</h2><p>Total speech${branches ? " over every branch" : ""}. Click one to open its tree.</p></div></div><div data-slot="longest"></div></section>
      ${choices ? `<section class="st-card"><div class="st-head"><div><h2>Most player choices</h2><p>Times JC picks what to say, over every branch.</p></div></div><div data-slot="choices"></div></section>` : ""}
    </div>

    <section class="st-card"><div class="st-head"><div><h2>Longest single lines</h2></div></div><div data-slot="lines"></div></section>`;

  // who talks the most
  const counts = {
    seconds: (s: Speaker) => s.seconds,
    lines: (s: Speaker) => s.lines,
    words: (s: Speaker) => s.words,
    convs: (s: Speaker) => s.convs.size,
  };
  const shown = {
    seconds: (s: Speaker) => duration(s.seconds),
    lines: (s: Speaker) => n0(s.lines),
    words: (s: Speaker) => n0(s.words),
    convs: (s: Speaker) => n0(s.convs.size),
  };
  const speakerTip = (s: Speaker): [string, string][] => [
    [shown[measure](s), s.name],
    ...(
      [
        ["seconds", duration(s.seconds), "speaking"],
        ["lines", n0(s.lines), "lines"],
        ["words", n0(s.words), "words"],
        ["convs", n0(s.convs.size), noun.many],
      ] as const
    )
      .filter(([k]) => k !== measure)
      .map(([, v, t]): [string, string] => [v, t]),
  ];
  const ranked = [...people].sort((a, b) => counts[measure](b) - counts[measure](a) || b.seconds - a.seconds);
  const speakerRows = ranked
    .slice(0, 15)
    .map((s) => ({ label: s.name, value: counts[measure](s), shown: shown[measure](s), tip: speakerTip(s) }));
  mount(
    "speakers",
    bars(speakerRows, "Who talks the most") +
      asTable(
        table(
          ["Speaker", "Speaking time", "Lines", "Words", Many],
          ranked.map((s) => [esc(s.name), esc(duration(s.seconds)), n0(s.lines), n0(s.words), n0(s.convs.size)]),
          [1, 2, 3, 4],
        ),
      ),
    speakerRows,
  );

  // conversation lengths, in bands
  const bands: [string, number, number][] = [
    ["1", 1, 1],
    ["2", 2, 2],
    ["3–4", 3, 4],
    ["5–9", 5, 9],
    ["10–19", 10, 19],
    ["20–49", 20, 49],
    ["50+", 50, Infinity],
  ];
  const bandRows = bands.map(([label, lo, hi]) => {
    const inBand = totals.filter((t) => t.lines >= lo && t.lines <= hi);
    const pct = (inBand.length / totals.length) * 100;
    return {
      label,
      value: inBand.length,
      shown: n0(inBand.length),
      tip: [
        [n0(inBand.length), `${noun.many} with ${label} line${label === "1" ? "" : "s"}`],
        [`${n0(pct)}%`, "of them"],
      ] as [string, string][],
    };
  });
  mount(
    "lengths",
    `<div class="axis-note">Spoken lines</div>` +
      columns(bandRows, `Number of ${noun.many} by length`) +
      asTable(
        table(
          ["Spoken lines", Many],
          bandRows.map((r) => [r.label, r.shown]),
          [1],
        ),
      ),
    bandRows,
  );

  // missions
  if (!missionFilter) {
    const pkgs = [...new Set(cs.map((c) => c.pkg))].sort((a, b) => storyIndex(a) - storyIndex(b));
    const missionRows = pkgs.map((p) => {
      const ls = lines.filter((l) => l.conv.pkg === p);
      const sec = sum(ls.map((l) => l.seconds));
      const n = cs.filter((c) => c.pkg === p).length;
      return {
        label: missionName(p),
        value: sec,
        shown: duration(sec),
        tip: [
          [duration(sec), missionName(p)],
          [n0(ls.length), "lines"],
          [n0(n), noun.many],
        ] as [string, string][],
      };
    });
    mount(
      "missions",
      bars(missionRows, "Speech in each mission") +
        asTable(
          table(
            ["Mission", "Speech", "Lines", Many],
            missionRows.map((r) => [esc(r.label), esc(r.shown), r.tip[1][0], r.tip[2][0]]),
            [1, 2, 3],
          ),
        ),
      missionRows,
    );
  }

  // top tens
  const longest = [...totals].sort((a, b) => b.seconds - a.seconds).slice(0, 10);
  mount(
    "longest",
    table(
      [One, "Speech", "Lines"],
      longest.map((t) => [convLink(t.conv), esc(clock(t.seconds)), n0(t.lines)]),
      [1, 2],
    ),
    [],
  );
  const mostChoices = cs
    .filter((c) => c.choices)
    .sort((a, b) => b.choices - a.choices)
    .slice(0, 10);
  if (choices)
    mount(
      "choices",
      mostChoices.length
        ? table(
            ["Conversation", "Choices"],
            mostChoices.map((c) => [convLink(c), n0(c.choices)]),
            [1],
          )
        : '<p class="st-empty">No player choices here.</p>',
      [],
    );
  // a few lines were recorded twice with the same words: list each text once
  const texts = new Set<string>();
  const longLines = [...lines]
    .sort((a, b) => b.seconds - a.seconds)
    .filter((l) => !texts.has(l.speaker + l.text) && !!texts.add(l.speaker + l.text))
    .slice(0, 5);
  mount(
    "lines",
    table(
      ["Speaker", "Length", "Line", One],
      longLines.map((l) => [
        esc(l.speaker),
        esc(clock(l.seconds)),
        `<span class="quote">${esc(clip(l.text, 600))}</span>`,
        convLink(l.conv),
      ]),
      [1],
    ),
    [],
  );
  if (!typeFilter) renderTexts(body);
}

// ---- emails, books, newspapers, bulletins and datacubes ----
const TEXT_KINDS: [TextItem["kind"], string][] = [
  ["email", "Emails"],
  ["book", "Books"],
  ["newspaper", "Newspapers"],
  ["bulletin", "Bulletins"],
  ["datacube", "Datacubes"],
];
/** Reading speed for the reading-time estimate, in words a minute. */
const READING_SPEED = 230;
const textPkg = (t: TextItem) => (t.mission === "06" ? "HK_Shared" : `Mission${t.mission}`);
let textWords: Map<string, number> | null = null;

function renderTexts(body: HTMLElement): void {
  const all = window.DX_TEXTS || [];
  if (!all.length) return;
  textWords ||= new Map(all.map((t) => [t.id, wordCount(t.html.replace(/<[^>]*>/g, " "))]));
  const ts = all.filter((t) => !missionFilter || textPkg(t) === missionFilter);
  const words = (t: TextItem) => textWords!.get(t.id) || 0;
  const total = sum(ts.map(words));
  const cut = ts.filter((t) => !t.maps.length).length;
  body.insertAdjacentHTML(
    "beforeend",
    `<section class="st-card st-texts">
      <div class="st-head"><div><h2>Emails, books, newspapers, bulletins and datacubes</h2>
        <p>The game's texts${missionFilter ? " in " + esc(missionName(missionFilter)) : ""}. Click a title to read it.</p></div></div>
      ${
        ts.length
          ? `<div class="tiles">
        <div class="tile"><span class="tile-l">Texts</span><span class="tile-v">${n0(ts.length)}</span></div>
        <div class="tile"><span class="tile-l">Words</span><span class="tile-v">${n0(total)}</span></div>
        <div class="tile"><span class="tile-l">Time to read them all</span><span class="tile-v">${esc(duration((total / READING_SPEED) * 60))}</span><span class="tile-s">at ${READING_SPEED} words a minute</span></div>
        <div class="tile"><span class="tile-l">Not placed in the game</span><span class="tile-v">${n0(cut)}</span><span class="tile-s">probably cut content</span></div>
      </div>
      <h3>Words in each kind of text</h3><div data-slot="tx-kinds"></div>
      <h3>Who sends the most email</h3><div data-slot="tx-senders"></div>
      ${missionFilter ? "" : '<h3>Words in each mission</h3><div data-slot="tx-missions"></div>'}
      <h3>Longest texts</h3><div data-slot="tx-longest"></div>`
          : '<p class="st-empty">No texts in this mission.</p>'
      }
    </section>`,
  );
  if (!ts.length) return;

  const kindRows = TEXT_KINDS.map(([k, label]) => {
    const of = ts.filter((t) => t.kind === k);
    const w = sum(of.map(words));
    return {
      label,
      value: w,
      shown: n0(w),
      tip: [
        [n0(w), "words"],
        [n0(of.length), label.toLowerCase()],
        [of.length ? n0(w / of.length) : "0", "words each on average"],
      ] as [string, string][],
    };
  });
  mount(
    "tx-kinds",
    bars(kindRows, "Words in each kind of text") +
      asTable(
        table(
          ["Kind", "Words", "Texts"],
          kindRows.map((r) => [r.label, r.shown, r.tip[1][0]]),
          [1, 2],
        ),
      ),
    kindRows,
  );

  // senders: the part of the address before "//", the same person however it's capitalised
  const senders = new Map<string, { name: string; count: number; words: number }>();
  for (const t of ts.filter((t) => t.kind === "email" && t.from)) {
    const who = t.from!.split("//")[0].trim();
    const key = who.toLowerCase();
    const s = senders.get(key) || { name: who, count: 0, words: 0 };
    s.count++;
    s.words += words(t);
    senders.set(key, s);
  }
  const senderRows = [...senders.values()]
    .sort((a, b) => b.count - a.count || b.words - a.words)
    .slice(0, 10)
    .map((s) => ({
      label: s.name,
      value: s.count,
      shown: n0(s.count),
      tip: [
        [n0(s.count), `email${s.count === 1 ? "" : "s"} from ${s.name}`],
        [n0(s.words), "words"],
      ] as [string, string][],
    }));
  mount(
    "tx-senders",
    senderRows.length
      ? bars(senderRows, "Who sends the most email") +
          asTable(
            table(
              ["Sender", "Emails", "Words"],
              [...senders.values()]
                .sort((a, b) => b.count - a.count || b.words - a.words)
                .map((s) => [esc(s.name), n0(s.count), n0(s.words)]),
              [1, 2],
            ),
          )
      : '<p class="st-empty">No emails here.</p>',
    senderRows,
  );

  if (!missionFilter) {
    const pkgs = [...new Set(ts.map(textPkg))].sort((a, b) => storyIndex(a) - storyIndex(b));
    const missionRows = pkgs.map((p) => {
      const of = ts.filter((t) => textPkg(t) === p);
      const w = sum(of.map(words));
      return {
        label: missionName(p),
        value: w,
        shown: n0(w),
        tip: [
          [n0(w), "words"],
          [n0(of.length), "texts"],
        ] as [string, string][],
      };
    });
    mount(
      "tx-missions",
      bars(missionRows, "Words in each mission") +
        asTable(
          table(
            ["Mission", "Words", "Texts"],
            missionRows.map((r) => [esc(r.label), r.shown, r.tip[1][0]]),
            [1, 2],
          ),
        ),
      missionRows,
    );
  }

  const longest = [...ts].sort((a, b) => words(b) - words(a)).slice(0, 10);
  mount(
    "tx-longest",
    table(
      ["Text", "Kind", "Words"],
      longest.map((t) => [
        `<a href="#texts/${esc(encodeURIComponent(t.id))}">${esc(t.title)}</a>`,
        TEXT_KINDS.find(([k]) => k === t.kind)![1].slice(0, -1),
        n0(words(t)),
      ]),
      [2],
    ),
    [],
  );
}

// ---- tooltip: same details on hover and on keyboard focus ----
const tip = document.createElement("div");
tip.className = "tip";
tip.hidden = true;
document.body.append(tip);

function showTip(m: Element, x: number, y: number): void {
  const rows = tips.get(m);
  if (!rows) return;
  tip.replaceChildren(
    ...rows.map(([v, t], i) => {
      const r = document.createElement("div");
      r.className = i ? "tip-r" : "tip-r tip-main";
      const b = document.createElement("b");
      b.textContent = v;
      const s = document.createElement("span");
      s.textContent = t;
      r.append(b, s);
      return r;
    }),
  );
  tip.hidden = false;
  const w = tip.offsetWidth;
  const h = tip.offsetHeight;
  tip.style.left = `${Math.min(x + 14, innerWidth - w - 8)}px`;
  tip.style.top = `${y + h + 20 > innerHeight ? y - h - 12 : y + 16}px`;
}

export function initStats(convs: Conv[]): void {
  all = convs;
  const mission = el<HTMLSelectElement>("st-mis");
  const type = el<HTMLSelectElement>("st-typ");
  type.innerHTML = Object.entries(TYPES)
    .map(([k, t]) => `<option value="${k}">${esc(t)}</option>`)
    .join("");
  mission.innerHTML =
    '<option value="">All missions</option>' +
    [...new Set(convs.map((c) => c.pkg))]
      .sort((a, b) => storyIndex(a) - storyIndex(b))
      .map((p) => `<option value="${esc(p)}">${esc(missionName(p))}</option>`)
      .join("");
  type.addEventListener("input", () => {
    typeFilter = type.value;
    render();
  });
  mission.addEventListener("input", () => {
    missionFilter = mission.value;
    render();
  });
  root.addEventListener("click", (e) => {
    const b = (e.target as Element).closest<HTMLElement>("[data-measure]");
    if (!b) return;
    measure = b.dataset.measure as typeof measure;
    render();
    root.querySelector<HTMLElement>(`[data-measure="${measure}"]`)?.focus();
  });
  root.addEventListener("pointermove", (e) => {
    const m = (e.target as Element).closest("[data-tip]");
    if (m) showTip(m, e.clientX, e.clientY);
    else tip.hidden = true;
  });
  root.addEventListener("pointerleave", () => (tip.hidden = true));
  root.addEventListener("focusin", (e) => {
    const m = (e.target as Element).closest("[data-tip]");
    if (!m) return;
    const r = m.getBoundingClientRect();
    showTip(m, r.left + r.width / 2, r.bottom - 8);
  });
  root.addEventListener("focusout", () => (tip.hidden = true));
  root.addEventListener("scroll", () => (tip.hidden = true), { passive: true });
}

/** Build the tab the first time it's shown. */
export function showStats(): void {
  if (!built) render();
  built = true;
}
