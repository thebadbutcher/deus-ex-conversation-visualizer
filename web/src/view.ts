// Putting a layout on screen and moving around it: zoom, fit, drag, overview map, keys, fullscreen.
import { card, labelClass } from "./cards";
import { canvas, edgeLayer, edgeSvg, el, esc, reducedMotion, view } from "./dom";
import { route } from "./geometry";
import type { Layout } from "./layout";
import { currentConv, state } from "./state";

const MIN_SCALE = 0.12;
const MAX_SCALE = 1.6;

export function render(l: Layout): void {
  for (const e of canvas.querySelectorAll(":scope > .k, :scope > .lab")) e.remove();
  edgeLayer.innerHTML = "";
  const c = currentConv();
  const cards: Record<string, HTMLElement> = {};
  state.cards = Object.fromEntries(l.nodes.map((n) => [n.id, n]));
  state.arrows = {};
  for (const e of l.edges) (state.arrows[e.from] ||= []).push(e.to);
  for (const n of l.nodes) {
    const d = document.createElement("div");
    d.className = "k";
    d.dataset.node = n.id;
    d.dataset.orig = n.orig;
    d.innerHTML = card(n, c);
    canvas.appendChild(d);
    cards[n.id] = d;
  }
  const labels: (HTMLElement | undefined)[] = [];
  l.edges.forEach((e, i) => {
    if (!e.label) return;
    const d = document.createElement("div");
    d.className = "lab " + labelClass(e.label);
    d.textContent = e.label;
    canvas.appendChild(d);
    labels[i] = d;
  });
  for (const ch of l.result.children || []) {
    const d = cards[ch.id];
    d.style.left = ch.x + "px";
    d.style.top = ch.y + "px";
  }
  for (const ed of l.result.edges || []) {
    const i = Number(ed.id.slice(1));
    const lab = (ed.labels || [])[0];
    const d = labels[i];
    if (lab && d) {
      d.style.left = lab.x + "px";
      d.style.top = lab.y + "px";
    }
  }
  let svg = "";
  l.lines.forEach((p, li) => {
    const e = l.edges[l.lineEdge[li]];
    svg += `<path data-f="${esc(e.from)}" data-t="${esc(e.to)}" d="${route(p, l.marks.hops[li])}" marker-end="url(#ah)"/>`;
  });
  for (const P of l.marks.dots) svg += `<circle class="dot" cx="${P.x}" cy="${P.y}" r="4.5"/>`;
  edgeLayer.innerHTML = svg;
  state.width = l.result.width || 0;
  state.height = l.result.height || 0;
  edgeSvg.setAttribute("width", String(state.width));
  edgeSvg.setAttribute("height", String(state.height));
  miniCards = null;
  applyScale();
}

/** Left margin that centres a tree narrower than the view. */
const marginLeft = () => parseFloat(canvas.style.marginLeft) || 0;

export function applyScale(): void {
  const { width: W, height: H, scale } = state;
  canvas.style.marginLeft = Math.max(0, (view.clientWidth - W * scale) / 2) + "px";
  canvas.style.transform = `scale(${scale})`;
  canvas.style.width = W + "px";
  canvas.style.height = H + "px";
  canvas.style.marginRight = W * scale - W + "px";
  canvas.style.marginBottom = H * scale - H + "px";
  drawMini();
}

/** Zoom keeping the tree point under (px, py) in the view where it is. */
export function zoomAt(factor: number, px = view.clientWidth / 2, py = view.clientHeight / 2): void {
  const cx = (view.scrollLeft + px - marginLeft()) / state.scale;
  const cy = (view.scrollTop + py) / state.scale;
  state.scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, state.scale * factor));
  applyScale();
  view.scrollLeft = cx * state.scale + marginLeft() - px;
  view.scrollTop = cy * state.scale - py;
}

/** Centre the view on a tree point, optionally at a new scale. */
export function centreOn(cx: number, cy: number, scale = state.scale, smooth = false): void {
  if (scale !== state.scale) {
    state.scale = scale;
    applyScale();
  }
  view.scrollTo({
    left: cx * state.scale + marginLeft() - view.clientWidth / 2,
    top: cy * state.scale - view.clientHeight / 2,
    behavior: smooth && !reducedMotion() ? "smooth" : "auto",
  });
}

/** Fit the tree's width (within reading limits) and show its start. */
export function fit(): void {
  state.scale = Math.min(1, Math.max(0.45, (view.clientWidth - 8) / state.width));
  applyScale();
  view.scrollTop = 0;
  const start = state.conv && canvas.querySelector<HTMLElement>(`.k[data-node="${CSS.escape(state.conv.start)}"]`);
  const cx = start
    ? (parseFloat(start.style.left) + (start.firstElementChild as HTMLElement).offsetWidth / 2) * state.scale
    : (state.width * state.scale) / 2;
  view.scrollLeft = cx - view.clientWidth / 2;
}

/** Scroll a card into the middle third of the view if it isn't comfortably visible. */
export function bringIntoView(k: Element, always = false): void {
  const r = k.getBoundingClientRect();
  const v = view.getBoundingClientRect();
  if (always || r.top < v.top + 20 || r.bottom > v.bottom - 20 || r.left < v.left || r.right > v.right)
    view.scrollBy({
      top: r.top - v.top - v.height / 3,
      left: r.left - v.left - (v.width - r.width) / 2,
      behavior: reducedMotion() ? "auto" : "smooth",
    });
}

// ---- overview map ----
const mini = el<HTMLCanvasElement>("mini");
let miniCards: { x: number; y: number; w: number; h: number; c: string }[] | null = null;
let miniFrame = 0;
let miniK = 1;

/** The theme's colours for the overview map. */
const themeColour = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function cardColour(f: Element): string {
  const has = (c: string) => f.classList.contains(c);
  if (has("pick") || has("choice")) return themeColour("--pick-fill");
  if (has("jc") || has("goto")) return themeColour("--jc");
  if (has("check")) return themeColour("--chk");
  return themeColour("--line");
}

/** Repaint the overview map in new theme colours. */
export function redrawMini(): void {
  miniCards = null;
  drawMini();
}

function drawMini(): void {
  cancelAnimationFrame(miniFrame);
  miniFrame = requestAnimationFrame(() => {
    const { width: W, height: H, scale } = state;
    if (!W || !H) {
      mini.hidden = true;
      return;
    }
    const fits = W * scale <= view.clientWidth + 2 && H * scale <= view.clientHeight + 2;
    mini.hidden = fits;
    if (fits) return;
    miniCards ||= [...canvas.querySelectorAll<HTMLElement>(":scope > .k")].map((k) => {
      const f = k.firstElementChild as HTMLElement;
      return {
        x: parseFloat(k.style.left),
        y: parseFloat(k.style.top),
        w: f.offsetWidth,
        h: f.offsetHeight,
        c: cardColour(f),
      };
    });
    const maxW = Math.min(200, view.clientWidth * 0.3);
    const maxH = Math.min(260, view.clientHeight * 0.45);
    miniK = Math.min(maxW / W, maxH / H);
    const w = Math.max(30, Math.round(W * miniK));
    const h = Math.max(30, Math.round(H * miniK));
    const dpr = devicePixelRatio || 1;
    if (mini.width !== w * dpr || mini.height !== h * dpr) {
      mini.width = w * dpr;
      mini.height = h * dpr;
      mini.style.width = w + "px";
      mini.style.height = h + "px";
    }
    const g = mini.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    for (const b of miniCards) {
      g.fillStyle = b.c;
      g.fillRect(b.x * miniK, b.y * miniK, Math.max(1, b.w * miniK), Math.max(1, b.h * miniK));
    }
    const vx = ((view.scrollLeft - marginLeft()) / scale) * miniK;
    const vy = (view.scrollTop / scale) * miniK;
    const vw = (view.clientWidth / scale) * miniK;
    const vh = (view.clientHeight / scale) * miniK;
    const frame = themeColour("--pick-fill");
    g.fillStyle = frame;
    g.globalAlpha = 0.12;
    g.fillRect(vx, vy, vw, vh);
    g.globalAlpha = 1;
    g.strokeStyle = frame;
    g.lineWidth = 1.5;
    g.strokeRect(vx + 0.75, vy + 0.75, Math.max(2, vw - 1.5), Math.max(2, vh - 1.5));
  });
}

// ---- fullscreen: only the control bar and the tree ----
const fullBtn = el("full");
function setFull(on: boolean): void {
  document.body.classList.toggle("full", on);
  fullBtn.setAttribute("aria-pressed", String(on));
  fullBtn.textContent = on ? "✕ Exit fullscreen" : "⛶ Fullscreen";
  requestAnimationFrame(applyScale);
}

/** Wire up the mouse, keyboard and button controls of the tree view. */
export function initView(): void {
  view.addEventListener("scroll", drawMini, { passive: true });
  addEventListener("resize", applyScale);

  const jump = (e: PointerEvent) => {
    const r = mini.getBoundingClientRect();
    centreOn((e.clientX - r.left) / miniK, (e.clientY - r.top) / miniK);
  };
  mini.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    mini.setPointerCapture(e.pointerId);
    jump(e);
    const up = () => {
      mini.removeEventListener("pointermove", jump);
      mini.removeEventListener("pointerup", up);
    };
    mini.addEventListener("pointermove", jump);
    mini.addEventListener("pointerup", up);
  });

  // drag the tree to move it (mouse and pen; touch scrolls natively)
  let drag: { x: number; y: number; left: number; top: number; id: number } | null = null;
  let dragged = false;
  view.addEventListener("pointerdown", (e) => {
    if (
      e.button !== 0 ||
      e.pointerType === "touch" ||
      (e.target as Element).closest("button,a,input,select,summary,audio")
    )
      return;
    drag = { x: e.clientX, y: e.clientY, left: view.scrollLeft, top: view.scrollTop, id: e.pointerId };
    dragged = false;
  });
  view.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!dragged && Math.hypot(dx, dy) < 5) return;
    if (!dragged) {
      dragged = true;
      view.classList.add("drag");
      view.setPointerCapture(drag.id);
      getSelection()?.removeAllRanges();
    }
    view.scrollLeft = drag.left - dx;
    view.scrollTop = drag.top - dy;
  });
  const endDrag = () => {
    if (!drag) return;
    drag = null;
    view.classList.remove("drag");
  };
  view.addEventListener("pointerup", endDrag);
  view.addEventListener("pointercancel", endDrag);
  // the click that ends a drag must not press whatever is under the pointer
  view.addEventListener(
    "click",
    (e) => {
      if (!dragged) return;
      e.stopPropagation();
      e.preventDefault();
      dragged = false;
    },
    true,
  );

  // Ctrl+wheel and trackpad pinch zoom at the pointer; the plain wheel keeps scrolling
  view.addEventListener(
    "wheel",
    (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = view.getBoundingClientRect();
      const delta = Math.max(-60, Math.min(60, e.deltaY));
      zoomAt(Math.exp(-delta * (e.deltaMode ? 0.05 : 0.004)), e.clientX - r.left, e.clientY - r.top);
    },
    { passive: false },
  );

  // double-click a card: zoom to reading size on it; empty space: zoom out to fit
  view.addEventListener("dblclick", (e) => {
    const t = e.target as Element;
    if (t.closest("button,a,input,summary")) return;
    e.preventDefault();
    getSelection()?.removeAllRanges();
    const k = t.closest<HTMLElement>(".k");
    if (k) {
      const f = k.firstElementChild as HTMLElement;
      centreOn(
        parseFloat(k.style.left) + f.offsetWidth / 2,
        parseFloat(k.style.top) + f.offsetHeight / 2,
        Math.max(state.scale, 1),
        true,
      );
    } else if (state.scale < 0.95) {
      const r = view.getBoundingClientRect();
      zoomAt(1 / state.scale, e.clientX - r.left, e.clientY - r.top);
    } else fit();
  });

  // "Back to …" markers jump to the box they point at
  canvas.addEventListener("click", (e) => {
    const marker = (e.target as Element).closest<HTMLElement>(".goto");
    if (!marker) return;
    const k = canvas.querySelector<HTMLElement>(`.k[data-node="${CSS.escape(marker.dataset.target || "")}"]`)
      ?.firstElementChild as HTMLElement | null;
    if (!k) return;
    bringIntoView(k, true);
    k.classList.remove("flash");
    void k.offsetWidth; // restart the animation
    k.classList.add("flash");
  });

  // keyboard: arrows move (Shift for bigger steps), + and − zoom, 0 fits, Esc leaves fullscreen
  addEventListener("keydown", (e) => {
    const t = e.target as Element;
    if (e.key === "Escape" && document.body.classList.contains("full") && !document.fullscreenElement)
      return setFull(false);
    if (t.closest("input,select,textarea") || e.altKey || e.ctrlKey || e.metaKey) return;
    if (document.body.className.match(/\b(stats|texts)-tab\b/)) return; // the keys move the tree only on its own tab
    const step = e.shiftKey ? 400 : 90;
    switch (e.key) {
      case "ArrowDown":
      case "ArrowUp":
      case "ArrowLeft":
      case "ArrowRight":
        if (t.closest("#list")) return;
        e.preventDefault();
        view.scrollBy({
          left: e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0,
          top: e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0,
        });
        break;
      case "+":
      case "=":
        zoomAt(1.2);
        break;
      case "-":
      case "_":
        zoomAt(1 / 1.2);
        break;
      case "0":
        fit();
        break;
    }
  });

  el("zi").addEventListener("click", () => zoomAt(1.2));
  el("zo").addEventListener("click", () => zoomAt(1 / 1.2));
  el("fit").addEventListener("click", fit);
  fullBtn.addEventListener("click", () => {
    const on = !document.body.classList.contains("full");
    setFull(on);
    if (on) document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  });
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement && document.body.classList.contains("full")) setFull(false);
  });
}
