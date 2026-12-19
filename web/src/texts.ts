// The Texts tab: every email, book, newspaper, bulletin and datacube in the game, searchable.
// The texts come from js/texts.js, written by conversation_tools/texts.py. Their HTML is made there
// from escaped text, with only <p>, <b>, <i> and the player-name marker added.
import { el, esc } from "./dom";
import { missionName } from "./picker";

export interface TextItem {
  id: string;
  kind: "email" | "book" | "newspaper" | "bulletin" | "datacube";
  /** "06" */
  mission: string;
  title: string;
  html: string;
  /** maps (file names without .dx) where it is placed, or whose computers have the mailbox */
  maps: string[];
  /** emails: the accounts whose mailbox holds it */
  mailboxes?: string[];
  from?: string;
  to?: string;
  cc?: string;
  subject?: string;
  /** a note the designers left in the text, usually where it is found */
  note?: string;
}

declare global {
  interface Window {
    DX_TEXTS?: TextItem[];
  }
}

const KINDS: Record<TextItem["kind"], [string, string]> = {
  email: ["Email", "Emails"],
  book: ["Book", "Books"],
  newspaper: ["Newspaper", "Newspapers"],
  bulletin: ["Bulletin", "Bulletins"],
  datacube: ["Datacube", "Datacubes"],
};

/** Mission number in a text's name -> the conversation packages' mission names. */
const missionOf = (n: string) => missionName(n === "06" ? "HK_Shared" : `Mission${n}`);

/** "06_HongKong_WanChai_Market" -> "Hong Kong · Wan Chai · Market" */
function mapName(m: string): string {
  return m
    .replace(/^\d+_/, "")
    .split("_")
    .map((p) =>
      p === "NYC"
        ? "New York"
        : p === "UNATCOHQ"
          ? "UNATCO HQ"
          : p === "MJ12lab"
            ? "MJ12 lab"
            : p.replace(/([a-z])([A-Z0-9])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2"),
    )
    .join(" · ");
}

let items: (TextItem & { search: string })[] = [];
let current: string | null = null;
let words: string[] = [];
const list = el("tx-list");
const reader = el("tx-read");
const search = el<HTMLInputElement>("tx-q");
const kind = el<HTMLSelectElement>("tx-typ");
const mission = el<HTMLSelectElement>("tx-mis");

function subtitle(t: TextItem): string {
  if (t.kind === "email") return `${t.from?.split("//")[0] || "?"} → ${t.to?.split("//")[0] || "?"}`;
  if (t.note && t.kind === "datacube") return t.note;
  return t.maps.length ? mapName(t.maps[0]) : "Not placed in the game";
}

function renderList(): void {
  words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hits = items.filter(
    (t) =>
      (!kind.value || t.kind === kind.value) &&
      (!mission.value || t.mission === mission.value) &&
      words.every((w) => t.search.includes(w)),
  );
  let html = "";
  let last = "";
  for (const t of hits) {
    if (t.mission !== last) {
      last = t.mission;
      html += `<h3>${esc(missionOf(t.mission))}</h3>`;
    }
    html +=
      `<button type="button" data-id="${esc(t.id)}" aria-current="${current === t.id}">` +
      `<b>${esc(t.title)}</b><span>${KINDS[t.kind][0]} · ${esc(subtitle(t))}</span></button>`;
  }
  list.innerHTML = html || '<p style="padding:14px;color:var(--dim)">Nothing matches.</p>';
  el("tx-count").textContent = `${hits.length} of ${items.length} texts`;
  if (current && reader.querySelector(".tx-body")) highlight();
}

/** Mark the search words in the open text. */
function highlight(): void {
  const body = reader.querySelector(".tx-doc");
  if (!body) return;
  for (const m of body.querySelectorAll("mark")) m.replaceWith(...m.childNodes);
  body.normalize();
  if (!words.length) return;
  const re = new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "gi");
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  for (const n of nodes) {
    const s = n.data;
    if (!re.test(s)) continue;
    re.lastIndex = 0;
    const frag = document.createDocumentFragment();
    let pos = 0;
    for (const m of s.matchAll(re)) {
      frag.append(s.slice(pos, m.index));
      const mark = document.createElement("mark");
      mark.textContent = m[0];
      frag.append(mark);
      pos = m.index + m[0].length;
    }
    frag.append(s.slice(pos));
    n.replaceWith(frag);
  }
  body.querySelector("mark")?.scrollIntoView({ block: "center" });
}

export function openText(id: string): void {
  const t = items.find((x) => x.id === id) || items[0];
  current = t.id;
  for (const b of list.querySelectorAll<HTMLElement>("button"))
    b.setAttribute("aria-current", String(b.dataset.id === t.id));
  const b = list.querySelector<HTMLElement>(`button[data-id="${CSS.escape(t.id)}"]`);
  if (b) {
    const top = b.offsetTop - list.offsetTop;
    if (top < list.scrollTop || top + b.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = top - list.clientHeight / 3;
  }
  const where = t.maps.length
    ? t.maps.map((m) => `<span title="${esc(m)}.dx">${esc(mapName(m))}</span>`).join(", ")
    : "Not placed in any map, and no script uses it: probably cut from the game";
  const facts = [
    ["Mission", esc(missionOf(t.mission))],
    [t.kind === "email" ? "On computers in" : "Found in", where],
    ...(t.mailboxes?.length ? [["Mailbox", t.mailboxes.map(esc).join(", ")]] : []),
    ...(t.note && t.kind !== "email" ? [["Designer's note", esc(t.note)]] : []),
    ["Game file", `<code>${esc(t.id)}</code>`],
  ];
  const head =
    t.kind === "email"
      ? `<dl class="tx-mail">${(["from", "to", "cc", "subject"] as const)
          .filter((k) => t[k])
          .map((k) => `<dt>${k === "cc" ? "Cc" : k[0].toUpperCase() + k.slice(1)}</dt><dd>${esc(t[k])}</dd>`)
          .join("")}</dl>`
      : "";
  reader.innerHTML =
    `<div class="tx-body"><p class="tx-kind">${KINDS[t.kind][0]}</p><h2>${esc(t.title)}</h2>` +
    `<dl class="tx-facts">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>` +
    `<article class="tx-doc tx-${t.kind}">${head}${t.html || '<p class="tx-empty">The email has no text: it is all in the subject.</p>'}</article></div>`;
  reader.scrollTop = 0;
  highlight();
}

export const textsLoaded = (): boolean => items.length > 0;
export const currentText = (): string | null => current;

export function initTexts(): void {
  const data = window.DX_TEXTS || [];
  items = data.map((t) => ({
    ...t,
    search: [t.id, t.title, t.from, t.to, t.note, ...(t.mailboxes || []), t.html.replace(/<[^>]*>/g, " ")]
      .join(" ")
      .toLowerCase(),
  }));
  if (!items.length) {
    reader.innerHTML = "<p>The texts (js/texts.js) didn't load.</p>";
    return;
  }
  kind.innerHTML =
    '<option value="">All kinds</option>' +
    Object.entries(KINDS)
      .map(([k, [, many]]) => `<option value="${k}">${many} (${items.filter((t) => t.kind === k).length})</option>`)
      .join("");
  mission.innerHTML =
    '<option value="">All missions</option>' +
    [...new Set(items.map((t) => t.mission))].map((m) => `<option value="${m}">${esc(missionOf(m))}</option>`).join("");
  for (const input of [search, kind, mission]) input.addEventListener("input", renderList);
  list.addEventListener("click", (e) => {
    const b = (e.target as Element).closest<HTMLElement>("button");
    if (b?.dataset.id) location.hash = "texts/" + b.dataset.id;
  });
  renderList();
}
