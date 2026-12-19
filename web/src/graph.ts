// Turns a conversation's graph into the graph that is drawn.
import { name } from "./dom";
import type { Conv, Conversation, GraphEdge, GraphNode, ViewEdge, ViewNode } from "./types";

export const exitsOf = (c: Conv, id: string): GraphEdge[] => c.edges.filter((e) => e.from === id);

/** The next line to auto-play: follow single exits through non-speech boxes; stop at a branch. */
export function nextLine(c: Conv, id: string): string | null {
  const seen = new Set([id]);
  let out = exitsOf(c, id);
  while (out.length === 1) {
    const t = c.byId[out[0].to];
    if (!t || seen.has(t.id)) return null;
    seen.add(t.id);
    if (t.kind === "speech") return t.id;
    out = exitsOf(c, t.id);
  }
  return null;
}

/** The first spoken line at or after a box, following single exits; null if a branch comes first. */
export function firstLine(c: Conversation, id: string): string | null {
  const seen = new Set<string>();
  let n: GraphNode | undefined = c.nodes.find((x) => x.id === id);
  while (n && !seen.has(n.id)) {
    if (n.kind === "speech") return n.id;
    seen.add(n.id);
    const out = c.edges.filter((e) => e.from === n!.id);
    if (out.length !== 1) return null;
    n = c.nodes.find((x) => x.id === out[0].to);
  }
  return null;
}

/** For every random-pick box, the lines it can lead to (one per exit, no repeats). */
export function randomLines(c: Conversation): Record<string, string[]> {
  const pools: Record<string, string[]> = {};
  for (const n of c.nodes) {
    if (!n.random) continue;
    const lines = c.edges.filter((e) => e.from === n.id).map((e) => firstLine(c, e.to));
    const unique = [...new Set(lines.filter((l): l is string => l !== null))];
    if (unique.length) pools[n.id] = unique;
  }
  return pools;
}

/** Short description of a box, used in "Back to …" markers. */
export function short(n: GraphNode): string {
  if (n.kind === "speech") return `${name(n.s)}: “${n.text.length > 48 ? n.text.slice(0, 46) + "…" : n.text}”`;
  return n.kind === "choice" ? "the player choice" : n.text;
}

export interface VisibleGraph {
  nodes: ViewNode[];
  edges: ViewEdge[];
}

/**
 * The drawn graph.
 * @param limit  endings up to this many boxes are copied for each arrow that reaches them
 * @param loose  also copy longer endings that are reached from plain (non-branching) boxes
 * @param showActions  false hides game actions that sit between two boxes
 */
export function visible(c: Conv, limit = 4, loose = false, showActions = true): VisibleGraph {
  let nodes: ViewNode[] = c.nodes.map((n) => ({ ...n, orig: n.id }));
  let edges: ViewEdge[] = c.edges.map((e, i) => ({ ...e, key: i }));
  const index = () => Object.fromEntries(nodes.map((n) => [n.id, n])) as Record<string, ViewNode>;
  const outsOf = (id: string) => edges.filter((e) => e.from === id);
  const insOf = (id: string) => edges.filter((e) => e.to === id);

  if (!showActions) {
    for (const n of nodes.slice()) {
      if (n.kind !== "action" || n.id === c.start) continue;
      const out = outsOf(n.id);
      if (out.length !== 1) continue;
      for (const e of edges) if (e.to === n.id) e.to = out[0].to;
      edges = edges.filter((e) => e !== out[0]);
      nodes = nodes.filter((x) => x !== n);
    }
  }

  // 1. arrows back to a box still on the path from the start become "Back to …" markers
  let byId = index();
  const state: Record<string, 1 | 2> = {};
  const back = new Set<ViewEdge>();
  const dfs = (id: string): void => {
    state[id] = 1;
    for (const e of outsOf(id)) {
      if (state[e.to] === 1) back.add(e);
      else if (!state[e.to]) dfs(e.to);
    }
    state[id] = 2;
  };
  if (byId[c.start]) dfs(c.start);
  let gotoCount = 0;
  for (const e of back) {
    const id = "goto" + gotoCount++;
    nodes.push({ id, orig: id, kind: "goto", target: e.to, text: "↺ Back to " + short(byId[e.to]) });
    e.to = id;
  }

  // 2. a plain End reached from several places gets one box per arrival
  byId = index();
  let seq = 0;
  for (const n of nodes.slice()) {
    if (n.kind !== "end" || outsOf(n.id).length) continue;
    insOf(n.id)
      .slice(1)
      .forEach((e) => {
        const copy = { ...n, id: n.id + "~" + seq++ };
        nodes.push(copy);
        byId[copy.id] = copy;
        e.to = copy.id;
      });
  }

  // 3. small self-contained endings (≤ limit boxes, or up to 10 if they branch) are copied per arrival
  const cap = Math.max(10, limit);
  const ending = (id: string): string[] | null => {
    const reach = [id];
    const seen = new Set([id]);
    for (let i = 0; i < reach.length; i++) {
      for (const e of outsOf(reach[i])) {
        if (seen.has(e.to)) continue;
        seen.add(e.to);
        reach.push(e.to);
        if (reach.length > cap) return null;
      }
    }
    for (const x of reach) if (x !== id && insOf(x).some((e) => !seen.has(e.from))) return null;
    return reach.length <= limit || reach.some((x) => outsOf(x).length > 1) ? reach : null;
  };
  for (let pass = 0, changed = true; changed && pass < 4; pass++) {
    changed = false;
    for (const n of nodes.slice()) {
      const ins = insOf(n.id);
      if (ins.length < 2) continue;
      const reach = ending(n.id);
      if (!reach) continue;
      if (reach.length > 4 && !loose && !ins.some((e) => outsOf(e.from).length > 1)) continue;
      const inner = edges.filter((e) => reach.includes(e.from));
      for (const e of ins.slice(1)) {
        const map: Record<string, string> = {};
        for (const x of reach) {
          const copy = { ...byId[x], id: x + "~" + seq++ };
          map[x] = copy.id;
          nodes.push(copy);
          byId[copy.id] = copy;
        }
        e.to = map[n.id];
        for (const ie of inner) edges.push({ from: map[ie.from], to: map[ie.to], label: ie.label, key: ie.key });
      }
      changed = true;
    }
  }

  // 4. a condition goes onto the card it leads to, when that card has only one way in
  byId = index();
  for (const e of edges) {
    if (e.label.startsWith("if ") && insOf(e.to).length === 1) {
      byId[e.to] = { ...byId[e.to], cond: e.label };
      e.label = "";
    }
  }
  nodes = nodes.map((n) => byId[n.id]);

  // 5. a plain "End" reached by one unlabelled arrow from a single-exit box becomes a tag on that box
  for (const n of nodes.slice()) {
    if (n.kind !== "end" || n.text !== "End") continue;
    const ins = insOf(n.id);
    if (ins.length !== 1 || ins[0].label || outsOf(ins[0].from).length !== 1) continue;
    const src = nodes.findIndex((x) => x.id === ins[0].from);
    if (src < 0) continue;
    nodes[src] = { ...nodes[src], ends: true };
    edges = edges.filter((e) => e !== ins[0]);
    nodes = nodes.filter((x) => x !== n);
  }

  // 6. a branch exit that leads straight to "End" is written on the branching box instead
  for (const n of nodes.slice()) {
    if (n.kind !== "end" || n.text !== "End") continue;
    const ins = insOf(n.id);
    if (ins.length !== 1 || !ins[0].label) continue;
    const src = nodes.findIndex((x) => x.id === ins[0].from);
    if (src < 0) continue;
    nodes[src] = { ...nodes[src], endsOn: [...(nodes[src].endsOn || []), ins[0].label] };
    edges = edges.filter((e) => e !== ins[0]);
    nodes = nodes.filter((x) => x !== n);
    if (!outsOf(nodes[src].id).length) {
      const { endsOn: _gone, ...rest } = nodes[src];
      nodes[src] = { ...rest, ends: true };
    }
  }
  return { nodes, edges };
}
