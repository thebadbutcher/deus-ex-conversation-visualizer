// The conversation list on the left, and opening a conversation.
import { playButton } from "./cards";
import { randomLines } from "./graph";
import { el, esc, name, plural } from "./dom";
import { draw } from "./layout";
import { stop } from "./player";
import { state } from "./state";
import type { Conv, Conversation } from "./types";
import { fit } from "./view";

/** Readable names for the game's audio packages, in story order. */
export const MISSIONS: Record<string, string> = {
  Intro: "Intro",
  Mission00: "Mission 00 · Training",
  Mission01: "Mission 01 · Liberty Island",
  Mission02: "Mission 02 · Battery Park, Hell's Kitchen",
  Mission03: "Mission 03 · Navy Yard, airfield",
  Mission04: "Mission 04 · Hell's Kitchen again",
  Mission05: "Mission 05 · MJ12 facility",
  HK_Shared: "Mission 06 · Hong Kong",
  Mission08: "Mission 08 · New York again",
  Mission09: "Mission 09 · Shipyard",
  Mission10: "Mission 10 · Paris",
  Mission11: "Mission 11 · Paris, cathedral",
  Mission12: "Mission 12 · Vandenberg",
  Mission14: "Mission 14 · Ocean Lab",
  Mission15: "Mission 15 · Area 51",
  EndGame: "Endings",
  NYShared: "New York, shared",
  AIBarks: "Barks, all missions",
};
const STORY = Object.keys(MISSIONS);
export const storyIndex = (pkg: string) => STORY.indexOf(pkg) + 1 || 99;
export const missionName = (pkg: string) => MISSIONS[pkg] || pkg;

let convs: Conv[] = [];
const list = el("list");
const search = el<HTMLInputElement>("q");
const mission = el<HTMLSelectElement>("mis");
const type = el<HTMLSelectElement>("typ");

/** Add the lookups the page needs, and sort by mission then title. */
export function prepare(data: Conversation[]): Conv[] {
  convs = data.map((c) => {
    const speech = c.nodes.filter((n) => n.kind === "speech");
    return {
      ...c,
      byId: Object.fromEntries(c.nodes.concat(c.unused || []).map((n) => [n.id, n])),
      search: [c.id, c.title, c.owner, ...speech.map((n) => n.s + " " + n.text)].join(" ").toLowerCase(),
      lines: speech.length,
      choices: c.nodes.filter((n) => n.kind === "choice").length,
      randomLines: randomLines(c),
    };
  });
  convs.sort((a, b) => storyIndex(a.pkg) - storyIndex(b.pkg) || a.title.localeCompare(b.title));
  return convs;
}

export const kindOf = (c: Conv) => (c.infolink ? "infolink" : c.bark ? "bark" : "talk");

function renderList(): void {
  const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const m = mission.value;
  const t = type.value;
  const hits = convs.filter(
    (c) =>
      (!m || c.pkg === m) &&
      (!t || (t === "choice" ? c.choices > 0 : kindOf(c) === t)) &&
      words.every((w) => c.search.includes(w)),
  );
  let html = "";
  let last = "";
  for (const c of hits) {
    if (c.pkg !== last) {
      last = c.pkg;
      html += `<h3>${esc(missionName(c.pkg))}</h3>`;
    }
    const choices = c.choices ? ` · <em class="ch">${plural(c.choices, "choice")}</em>` : "";
    html +=
      `<button type="button" data-id="${esc(c.id)}" aria-current="${state.conv?.id === c.id}">` +
      `<b>${esc(c.title)}</b><span>${esc(name(c.owner))} · ${plural(c.lines, "line")}${choices}${c.infolink ? " · Infolink (radio)" : ""}</span></button>`;
  }
  list.innerHTML = html || '<p style="padding:14px;color:var(--dim)">No conversations match.</p>';
  el("count").textContent = `${hits.length} of ${convs.length} conversations`;
}

/** Highlight the open conversation in the list and scroll the list (only the list) to it. */
function showInList(id: string): void {
  for (const b of list.querySelectorAll<HTMLElement>("button"))
    b.setAttribute("aria-current", String(b.dataset.id === id));
  const b = list.querySelector<HTMLElement>(`button[data-id="${CSS.escape(id)}"]`);
  if (!b) return;
  const top = b.offsetTop - list.offsetTop;
  if (top < list.scrollTop + 40 || top + b.offsetHeight > list.scrollTop + list.clientHeight)
    list.scrollTop = top - list.clientHeight / 3;
}

function showInfo(c: Conv): void {
  const unused = c.unused.length
    ? `<details class="unused"><summary>${plural(c.unused.length, "recorded line")} that no path in the game reaches</summary>` +
      c.unused
        .map(
          (n) =>
            `<div class="ul">${playButton(n.id, n)}<span><b>${esc(name(n.s))}</b> #${esc(n.sid)} · ${esc(n.text)}</span></div>`,
        )
        .join("") +
      "</details>"
    : "";
  el("info").innerHTML =
    `<h2>${esc(c.title)}</h2><p>${esc(c.id)} · ${esc(missionName(c.pkg))} · owner ${esc(name(c.owner))} · ` +
    `${c.lines} lines · ${plural(c.choices, "player choice")}${c.needs ? ` · plays only if ${esc(c.needs)}` : ""}</p>${unused}`;
}

export function open(id: string): void {
  stop();
  const c = convs.find((x) => x.id === id) || convs[0];
  state.conv = c;
  showInList(c.id);
  showInfo(c);
  state.scale = 1;
  void draw().then(fit);
}

export function initPicker(): void {
  mission.innerHTML =
    '<option value="">All missions</option>' +
    [...new Set(convs.map((c) => c.pkg))]
      .sort((a, b) => storyIndex(a) - storyIndex(b))
      .map((p) => `<option value="${esc(p)}">${esc(missionName(p))}</option>`)
      .join("");
  for (const input of [search, mission, type]) input.addEventListener("input", renderList);
  list.addEventListener("click", (e) => {
    const b = (e.target as Element).closest<HTMLElement>("button");
    if (b?.dataset.id) location.hash = b.dataset.id;
  });
  renderList();
}
