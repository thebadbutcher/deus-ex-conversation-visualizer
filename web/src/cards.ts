// HTML for the boxes and arrow labels of the tree.
import { capitalise, esc, name, PLAY_ICON } from "./dom";
import type { Conv, GraphNode, ViewNode } from "./types";

const END_TAG = '<div class="endtag">End of conversation</div>';

export function card(n: ViewNode, c: Conv): string {
  const startId = c.start;
  const cond = n.cond ? `<div class="cond">${esc(capitalise(n.cond))}</div>` : "";
  if (n.kind === "speech") {
    const picked = /^ChoiceSpeechLabel/.test(n.label || "");
    const cls = picked ? "pick" : n.s === "JCDenton" ? "jc" : "";
    const same = n.alts ? ` +${n.alts.length - 1} identical` : "";
    return (
      `<div class="n ${cls}${n.orig === startId ? " start" : ""}">${cond}` +
      `${playButton(n.orig, n)}<div class="who"><b>${esc(name(n.s))}</b><span>#${esc(n.sid)}${same}</span></div>` +
      `<p>${esc(n.text)}</p>${n.ends ? END_TAG : ""}</div>`
    );
  }
  if (n.kind === "goto")
    return `<button type="button" class="goto" data-target="${esc(n.target)}">${esc(n.text)}</button>`;
  const endsOn = (n.endsOn || [])
    .map((l) => `<div class="endtag">${esc(l.startsWith("if ") ? capitalise(l) : "If " + l)}: conversation ends</div>`)
    .join("");
  const title = n.raw ? ` title="${esc(n.raw)}"` : "";
  const note = n.note ? `<small>${esc(n.note)}</small>` : "";
  const pool = n.random ? c.randomLines[n.orig] : undefined;
  const dice =
    pool && pool.length > 1
      ? `<button type="button" class="dice" data-random="${esc(n.orig)}" title="Play one of its ${pool.length} lines at random">🎲 Play a random one</button>`
      : "";
  return `<div class="${n.kind}"${title}>${cond}${esc(n.text)}${note}${dice}${endsOn}${n.ends ? END_TAG : ""}</div>`;
}

export function playButton(id: string, n: GraphNode): string {
  return `<button class="play" type="button" data-id="${esc(id)}" aria-label="Play line ${esc(n.sid)}" ${n.a ? "" : "disabled"}>${PLAY_ICON}</button>`;
}

/** Colour class for an arrow label. */
export function labelClass(t: string): string {
  if (t === "yes" || t === "ok") return "yes";
  if (t === "no" || t === "no room") return "no";
  return t.startsWith("if ") ? "cond" : "";
}
