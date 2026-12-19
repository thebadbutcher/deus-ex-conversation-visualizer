// Small DOM helpers and the page's fixed elements.

export function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`Missing element #${id}`);
  return e as T;
}

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s: unknown): string => String(s ?? "").replace(/[&<>"']/g, (c) => ENTITIES[c]);

/** "JCDenton" -> "JC Denton", "TechSergeantKaplan" -> "Tech Sergeant Kaplan" */
export const name = (s: string | undefined): string =>
  s === "JCDenton" ? "JC Denton" : String(s || "").replace(/([a-z])([A-Z])/g, "$1 $2");

export const capitalise = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);

export const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

export const PLAY_ICON = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 1l7 4-7 4z"/></svg>';

export const reducedMotion = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;

export const view = el("view");
export const canvas = el("canvas");
export const edgeLayer = document.getElementById("eg") as unknown as SVGGElement;
export const edgeSvg = document.getElementById("edges") as unknown as SVGSVGElement;
export const audio = el<HTMLAudioElement>("au");
export const nowPlaying = el("now");
// the line is cut short with an ellipsis when it is long: show all of it on hover
const showAll = () => (nowPlaying.title = nowPlaying.textContent?.trim() || "");
showAll();
new MutationObserver(showAll).observe(nowPlaying, { childList: true, characterData: true, subtree: true });
export const actionsBox = el<HTMLInputElement>("acts");
export const autoBox = el<HTMLInputElement>("auto");
