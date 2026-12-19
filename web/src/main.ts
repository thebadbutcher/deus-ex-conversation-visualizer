// Deus Ex conversation visualizer: start-up.
import { actionsBox, el, view } from "./dom";
import { initGameAudio } from "./gameAudio";
import { debugLayOnce, draw } from "./layout";
import { initPicker, open, prepare } from "./picker";
import { initStats, showStats } from "./stats";
import { initTheme, onThemeChange } from "./theme";
import { currentText, initTexts, openText } from "./texts";
import { initPlayer } from "./player";
import { state } from "./state";
import { fit, initView, redrawMini } from "./view";

const data = window.DX_CONVERSATIONS;
if (!data?.length) {
  el("info").innerHTML = "<p>The conversation data (js/conversations.js) didn't load.</p>";
} else {
  const convs = prepare(data);
  initView();
  initPlayer();
  initGameAudio();
  initPicker();
  initStats(convs);
  initTheme();
  onThemeChange(redrawMini);
  initTexts();
  actionsBox.addEventListener("change", () => void draw());
  const firstId = (convs.find((c) => c.id === "MeetPaul") || convs[0]).id;
  const treesTab = el<HTMLAnchorElement>("tab-trees");
  const textsTab = el<HTMLAnchorElement>("tab-texts");
  const statsTab = el<HTMLAnchorElement>("tab-stats");
  let scroll: [number, number] = [0, 0];

  /** #stats: the statistics; #texts or #texts/<name>: the emails and books; anything else: a conversation. */
  const route = () => {
    const hash = decodeURIComponent(location.hash.slice(1));
    const tab = hash === "stats" ? "stats" : hash === "texts" || hash.startsWith("texts/") ? "texts" : "trees";
    const onTrees = !document.body.className.match(/\b(stats|texts)-tab\b/);
    if (tab !== "trees" && onTrees) scroll = [view.scrollLeft, view.scrollTop];
    document.body.classList.toggle("stats-tab", tab === "stats");
    document.body.classList.toggle("texts-tab", tab === "texts");
    treesTab.setAttribute("aria-current", String(tab === "trees"));
    textsTab.setAttribute("aria-current", String(tab === "texts"));
    statsTab.setAttribute("aria-current", String(tab === "stats"));
    if (tab === "stats") return showStats();
    if (tab === "texts") {
      const id = hash.slice(6) || currentText() || "";
      if (id !== currentText() || !currentText()) openText(id);
      textsTab.href = "#texts/" + encodeURIComponent(currentText() || "");
      return;
    }
    const id = hash || state.conv?.id || firstId;
    if (state.conv?.id !== id) open(id);
    else [view.scrollLeft, view.scrollTop] = scroll; // back from the statistics: where it was
    treesTab.href = "#" + encodeURIComponent(state.conv?.id || "");
  };
  addEventListener("hashchange", route);
  route();
  // card sizes change once the web fonts arrive
  void document.fonts?.ready.then(() => {
    if (state.conv && !document.body.className.match(/\b(stats|texts)-tab\b/)) void draw().then(fit);
  });
  // hooks for automated checks
  (window as unknown as Record<string, unknown>).__tree = { convs, layOnce: debugLayOnce };
}
