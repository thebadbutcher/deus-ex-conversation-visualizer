// Lays the drawn graph out with ELK (layered, top to bottom, right-angle arrows).
import ELK from "elkjs/lib/elk.bundled.js";
import type { ElkExtendedEdge, ElkNode, ElkPort, LayoutOptions } from "elkjs/lib/elk-api";
import { card, labelClass } from "./cards";
import { actionsBox, canvas } from "./dom";
import { marks, type Marks } from "./geometry";
import { visible } from "./graph";
import { currentConv } from "./state";
import type { Conv, Point, ViewEdge, ViewNode } from "./types";
import { render } from "./view";

const elk = new ELK();

export const ELK_OPTIONS: LayoutOptions = {
  "elk.algorithm": "layered",
  "elk.direction": "DOWN",
  "elk.edgeRouting": "ORTHOGONAL",
  "elk.layered.spacing.nodeNodeBetweenLayers": "44",
  "elk.spacing.nodeNode": "28",
  "elk.layered.spacing.edgeNodeBetweenLayers": "18",
  "elk.layered.spacing.edgeEdgeBetweenLayers": "12",
  "elk.spacing.edgeEdge": "12",
  "elk.spacing.edgeLabel": "4",
  "elk.spacing.labelNode": "6",
  "elk.edgeLabels.inline": "false",
  "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP",
  "elk.layered.thoroughness": "40",
  "elk.layered.crossingMinimization.greedySwitch.type": "TWO_SIDED",
  "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
  "elk.layered.cycleBreaking.strategy": "DEPTH_FIRST",
  "elk.padding": "[top=24,left=24,bottom=24,right=24]",
};

/** Left-to-right order of each branching box's exits, by original edge index, keyed by original box id. */
export interface ExitOrder {
  ord: Record<string, number[]>;
}

export interface Layout {
  nodes: ViewNode[];
  edges: ViewEdge[];
  result: ElkNode;
  lines: Point[][];
  /** for each line, the index of the edge it draws */
  lineEdge: number[];
  marks: Marks;
  order: ExitOrder;
  crossings: number;
}

let drawId = 0;
/** exit order per conversation, decided with game actions shown and reused when they are hidden */
const savedOrder: Record<string, ExitOrder> = {};

/** A hidden box where cards are measured, so the tree on screen doesn't flicker between attempts. */
function measureBox(): HTMLElement {
  let box = document.getElementById("meas");
  if (!box) {
    box = document.createElement("div");
    box.id = "meas";
    box.setAttribute("aria-hidden", "true");
    box.style.cssText = "position:absolute;left:0;top:0;visibility:hidden;pointer-events:none";
    canvas.appendChild(box);
  }
  return box;
}

/** One layout attempt. Returns null if a newer draw has started meanwhile. */
export async function layOnce(
  c: Conv,
  limit: number,
  my: number,
  loose: boolean,
  showActions: boolean,
  fixed: ExitOrder | null,
): Promise<Layout | null> {
  const { nodes, edges } = visible(c, limit, loose, showActions);
  const box = measureBox();
  box.innerHTML = "";
  const sizes: Record<string, { w: number; h: number }> = {};
  for (const n of nodes) {
    const d = document.createElement("div");
    d.className = "k";
    d.innerHTML = card(n, c);
    box.appendChild(d);
    const f = d.firstElementChild as HTMLElement;
    sizes[n.id] = { w: f.offsetWidth, h: f.offsetHeight };
  }
  const labels: (HTMLElement | undefined)[] = [];
  edges.forEach((e, i) => {
    if (!e.label) return;
    const d = document.createElement("div");
    d.className = "lab " + labelClass(e.label);
    d.textContent = e.label;
    box.appendChild(d);
    labels[i] = d;
  });

  // every exit of a branching box gets its own port along the bottom
  const exits: Record<string, ViewEdge[]> = {};
  for (const e of edges) (exits[e.from] ||= []).push(e);
  const fixedSeq = (n: ViewNode, out: ViewEdge[]): number[] | null => {
    const saved = fixed && out.length > 1 ? fixed.ord[n.orig] : null;
    if (!saved) return null;
    const rank = (i: number) => {
      const r = saved.indexOf(out[i].key);
      return r < 0 ? 999 + i : r;
    };
    return out.map((_, i) => i).sort((a, b) => rank(a) - rank(b));
  };

  // pass 1 (order = null) lets ELK choose the exit order; pass 2 spaces the exits evenly in that order
  const graph = (order: Record<string, number[]> | null): ElkNode => ({
    id: "root",
    layoutOptions: ELK_OPTIONS,
    children: nodes.map((n): ElkNode => {
      const { w, h } = sizes[n.id];
      const out = exits[n.id] || [];
      const fx = fixedSeq(n, out);
      const free = !order && !fx && out.length > 1;
      const seq = (order && order[n.id]) || fx || out.map((_, i) => i);
      const gap = Math.min(w / (out.length + 1), 90);
      const x0 = w / 2 - (gap * (out.length - 1)) / 2;
      const ports: ElkPort[] = [
        { id: n.id + "|in", x: w / 2, y: 0, width: 0, height: 0, layoutOptions: { "elk.port.side": "NORTH" } },
        ...out.map((_, i): ElkPort => ({
          id: n.id + "|p" + i,
          x: x0 + gap * seq.indexOf(i),
          y: h,
          width: 0,
          height: 0,
          layoutOptions: { "elk.port.side": "SOUTH" },
        })),
      ];
      return {
        id: n.id,
        width: w,
        height: h,
        ports,
        layoutOptions: { "elk.portConstraints": free ? "FIXED_SIDE" : "FIXED_POS" },
      };
    }),
    edges: edges.map((e, i): ElkExtendedEdge => {
      const lab = labels[i];
      return {
        id: "e" + i,
        sources: [e.from + "|p" + exits[e.from].indexOf(e)],
        targets: [e.to + "|in"],
        labels: lab
          ? [
              {
                id: "l" + i,
                text: e.label,
                width: lab.offsetWidth,
                height: lab.offsetHeight,
                layoutOptions: { "elk.edgeLabels.placement": e.label.startsWith("if ") ? "HEAD" : "TAIL" },
              },
            ]
          : undefined,
      };
    }),
  });

  const first = await elk.layout(graph(null));
  if (my !== drawId) return null;
  const order: Record<string, number[]> = {};
  for (const ch of first.children || []) {
    const out = exits[ch.id] || [];
    if (out.length < 2) continue;
    const xs = out.map((_, i) => ({ i, x: (ch.ports || []).find((p) => p.id === ch.id + "|p" + i)?.x ?? i }));
    order[ch.id] = xs.sort((a, b) => a.x - b.x).map((z) => z.i);
  }
  const result = await elk.layout(graph(order));
  if (my !== drawId) return null;
  box.innerHTML = "";

  const lines: Point[][] = [];
  const lineEdge: number[] = [];
  for (const ed of (result.edges || []) as ElkExtendedEdge[]) {
    const i = Number(ed.id.slice(1));
    for (const sec of ed.sections || []) {
      lines.push([sec.startPoint, ...(sec.bendPoints || []), sec.endPoint]);
      lineEdge.push(i);
    }
  }
  const ord: Record<string, number[]> = {};
  for (const n of nodes) {
    const out = exits[n.id] || [];
    if (out.length > 1 && !ord[n.orig]) ord[n.orig] = order[n.id].map((i) => out[i].key);
  }
  const mk = marks(lines);
  const crossings = mk.hops.reduce((s, h) => s + h.reduce((t, x) => t + (x ? x.length : 0), 0), 0);
  return { nodes, edges, result, lines, lineEdge, marks: mk, order: { ord }, crossings };
}

/** Try copying longer endings while lines still cross; keep the attempt with the fewest crossings. */
async function bestLayout(c: Conv, my: number, showActions: boolean, fixed: ExitOrder | null): Promise<Layout | null> {
  let best: Layout | null = null;
  const attempts: [number, boolean][] = [
    [4, false],
    [8, false],
    [8, true],
    [14, true],
  ];
  for (const [limit, loose] of attempts) {
    const r = await layOnce(c, limit, my, loose, showActions, fixed);
    if (!r) return null;
    const notTooBig = best && r.nodes.length <= Math.max(best.nodes.length * 1.8, best.nodes.length + 30);
    if (!best || (r.crossings < best.crossings && notTooBig)) best = r;
    if (best.crossings === 0) break;
  }
  return best;
}

/** Lay out and draw the open conversation. */
export async function draw(): Promise<void> {
  const my = ++drawId;
  const c = currentConv();
  const showActions = actionsBox.checked;
  if (!savedOrder[c.id]) {
    const shown = await bestLayout(c, my, true, null);
    if (!shown) return;
    savedOrder[c.id] = shown.order;
  }
  const best = await bestLayout(c, my, showActions, showActions ? null : savedOrder[c.id]);
  if (!best || my !== drawId) return;
  render(best);
}

/** For tests: run one layout attempt outside the normal drawing. */
export const debugLayOnce = (c: Conv, limit: number, loose: boolean, showActions: boolean, fixed: ExitOrder | null) =>
  layOnce(c, limit, drawId, loose, showActions, fixed);
