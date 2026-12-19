// Colour themes: the page's own dark and light ones, and the game's menu and HUD colour themes,
// kept apart as they are in the game's options.
// The choice is kept in localStorage; index.html applies it before the page draws, so it doesn't flash.
import { el, esc } from "./dom";
import { HUD_THEMES, MENU_THEMES, type GameTheme } from "./gameThemes";

const KEY = "dx-theme";
/** What the early script in index.html reads: the data-theme attribute and the variables to set. */
const APPLIED = "dx-theme-applied";

const select = el<HTMLSelectElement>("theme");
const root = document.documentElement;
const system = matchMedia("(prefers-color-scheme: light)");
const listeners: (() => void)[] = [];

/** Run after the colours change (the overview map paints with them). */
export const onThemeChange = (f: () => void): void => void listeners.push(f);

/** "menu:Red" or "hud:Amber" -> that theme */
function gameTheme(choice: string): GameTheme | undefined {
  const [kind, id] = choice.split(":");
  return (kind === "menu" ? MENU_THEMES : kind === "hud" ? HUD_THEMES : []).find((t) => t.id === id);
}

function apply(choice: string): void {
  const game = gameTheme(choice);
  const mode = game ? "game" : choice === "system" ? (system.matches ? "light" : "dark") : choice;
  for (const p of [...root.style]) if (p.startsWith("--")) root.style.removeProperty(p);
  const vars = game ? Object.fromEntries(Object.entries(game.page).map(([k, v]) => ["--" + k, v])) : {};
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  if (mode === "dark") root.removeAttribute("data-theme");
  else root.dataset.theme = mode;
  try {
    localStorage.setItem(KEY, choice);
    localStorage.setItem(APPLIED, JSON.stringify({ mode, vars }));
  } catch {
    /* private browsing: not remembered */
  }
  for (const f of listeners) f();
}

const group = (label: string, kind: string, themes: GameTheme[]) =>
  `<optgroup label="${label}">` +
  themes.map((t) => `<option value="${kind}:${esc(t.id)}">${esc(t.name)}</option>`).join("") +
  "</optgroup>";

export function initTheme(): void {
  let saved = "dark";
  try {
    saved = localStorage.getItem(KEY) || "dark";
  } catch {
    /* use the default */
  }
  select.innerHTML =
    '<optgroup label="Page">' +
    '<option value="dark">Dark</option><option value="light">Light</option><option value="system">Match my system</option>' +
    "</optgroup>" +
    group("Deus Ex menu colour themes", "menu", MENU_THEMES) +
    group("Deus Ex HUD colour themes", "hud", HUD_THEMES);
  if (![...select.options].some((o) => o.value === saved)) saved = "dark";
  select.value = saved;
  apply(saved);
  select.addEventListener("input", () => apply(select.value));
  system.addEventListener("change", () => {
    if (select.value === "system") apply("system");
  });
}
