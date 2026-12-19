// Drawing the arrows: rounded right-angle paths, hops where lines cross and dots where they join.
import type { Point } from "./types";

const dist = (p: Point, q: Point) => Math.hypot(q.x - p.x, q.y - p.y);
const unit = (p: Point, q: Point): Point => {
  const l = dist(p, q) || 1;
  return { x: (q.x - p.x) / l, y: (q.y - p.y) / l };
};

/**
 * SVG path through the layout's points with rounded corners.
 * @param hops  hops[k] lists x positions where horizontal segment k jumps over another line
 */
export function route(pts: Point[], hops: number[][] = []): string {
  const n = pts.length;
  const r = pts.map((b, k) => (k > 0 && k < n - 1 ? Math.min(8, dist(pts[k - 1], b) / 2, dist(b, pts[k + 1]) / 2) : 0));
  let d = `M${pts[0].x},${pts[0].y}`;
  for (let k = 0; k < n - 1; k++) {
    const a = pts[k];
    const b = pts[k + 1];
    const v = unit(a, b);
    const start = { x: a.x + v.x * r[k], y: a.y + v.y * r[k] };
    const end = { x: b.x - v.x * r[k + 1], y: b.y - v.y * r[k + 1] };
    if (Math.abs(v.y) < 0.01 && hops[k]) {
      const lo = Math.min(start.x, end.x) + 7;
      const hi = Math.max(start.x, end.x) - 7;
      for (const h of hops[k].filter((h) => h > lo && h < hi).sort((p, q) => (p - q) * v.x))
        d += ` L${h - 6 * v.x},${a.y} A6,6 0 0 ${v.x > 0 ? 1 : 0} ${h + 6 * v.x},${a.y}`;
    }
    d += ` L${end.x},${end.y}`;
    if (k + 1 < n - 1) {
      const w = unit(b, pts[k + 2]);
      d += ` Q${b.x},${b.y} ${b.x + w.x * r[k + 1]},${b.y + w.y * r[k + 1]}`;
    }
  }
  return d;
}

export interface Marks {
  /** per line, per segment: x positions of hops */
  hops: number[][][];
  /** points where three or more directions meet */
  dots: Point[];
}

interface Segment {
  line: number;
  k: number;
  a: Point;
  b: Point;
  horizontal: boolean;
  vertical: boolean;
}

/** Where lines cross (a hop) and where they join or split (a dot), from the layout's raw polylines. */
export function marks(lines: Point[][]): Marks {
  const segs: Segment[] = [];
  lines.forEach((p, line) => {
    for (let k = 0; k < p.length - 1; k++)
      segs.push({
        line,
        k,
        a: p[k],
        b: p[k + 1],
        horizontal: Math.abs(p[k].y - p[k + 1].y) < 0.5,
        vertical: Math.abs(p[k].x - p[k + 1].x) < 0.5,
      });
  });
  const hops: number[][][] = lines.map(() => []);
  const inside = (x: number, p: number, q: number) => x > Math.min(p, q) + 1.5 && x < Math.max(p, q) - 1.5;
  for (const h of segs) {
    if (!h.horizontal) continue;
    for (const v of segs)
      if (v.vertical && v.line !== h.line && inside(v.a.x, h.a.x, h.b.x) && inside(h.a.y, v.a.y, v.b.y))
        (hops[h.line][h.k] ||= []).push(v.a.x);
  }
  const dots = new Map<string, Point>();
  for (const p of lines) {
    for (const P of p.slice(1, -1)) {
      const dirs = new Set<string>();
      for (const s of segs) {
        const on = s.horizontal
          ? Math.abs(P.y - s.a.y) < 0.5 && P.x >= Math.min(s.a.x, s.b.x) - 0.5 && P.x <= Math.max(s.a.x, s.b.x) + 0.5
          : s.vertical
            ? Math.abs(P.x - s.a.x) < 0.5 && P.y >= Math.min(s.a.y, s.b.y) - 0.5 && P.y <= Math.max(s.a.y, s.b.y) + 0.5
            : false;
        if (!on) continue;
        for (const E of [s.a, s.b])
          if (dist(E, P) > 0.5) dirs.add(s.horizontal ? (E.x > P.x ? "r" : "l") : E.y > P.y ? "d" : "u");
      }
      if (dirs.size >= 3) dots.set(Math.round(P.x) + "," + Math.round(P.y), P);
    }
  }
  return { hops, dots: [...dots.values()] };
}
