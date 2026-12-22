/** White neon. */
const COLOR = '255, 255, 255';
/** Width of the bright tube at the finger (px). */
const WIDTH = 17;
/** How long a piece of the line glows (ms). */
const LIFE = 420;
/** The line from the outside in: width × WIDTH and opacity. The faint wide layers are its glow. */
const LAYERS: [width: number, alpha: number][] = [[3, 0.16], [2, 0.3], [1, 1]];

interface Point {
  x: number;
  y: number;
  t: number;
}
interface Line {
  points: Point[];
}

/**
 * The glowing line a finger draws over the race view: thick at the finger, tapering to nothing behind it,
 * and a ring where it touched down. Drawn only while something glows.
 */
export class NeonTrail {
  private readonly canvas = document.createElement('canvas');
  private readonly ctx = this.canvas.getContext('2d')!;
  private readonly active = new Map<number, Line>();
  private lines: Line[] = [];
  private rings: Point[] = [];
  private box = new DOMRect();
  private raf = 0;

  constructor(private readonly zone: HTMLElement) {
    this.canvas.className = 'neon-trail';
    zone.append(this.canvas);
  }

  start(id: number, x: number, y: number) {
    this.fit();
    const p = this.point(x, y);
    const line = { points: [p] };
    this.active.set(id, line);
    this.lines.push(line);
    this.rings.push(p);
    this.raf ||= requestAnimationFrame(this.draw);
  }

  move(id: number, x: number, y: number) {
    const line = this.active.get(id);
    if (!line) return;
    const p = this.point(x, y);
    const last = line.points.at(-1);
    if (last && Math.hypot(p.x - last.x, p.y - last.y) < 3) return;
    line.points.push(p);
    this.raf ||= requestAnimationFrame(this.draw);
  }

  end(id: number) {
    this.active.delete(id);
  }

  clear() {
    this.active.clear();
    this.lines = [];
    this.rings = [];
  }

  private point(x: number, y: number): Point {
    return { x: x - this.box.left, y: y - this.box.top, t: performance.now() };
  }

  /** The canvas covers the touch area, whatever way up the phone is. */
  private fit() {
    this.box = this.zone.getBoundingClientRect();
    const ratio = Math.min(2, devicePixelRatio);
    const w = Math.round(this.box.width * ratio);
    const h = Math.round(this.box.height * ratio);
    if (this.canvas.width === w && this.canvas.height === h) return;
    this.canvas.width = w;
    this.canvas.height = h;
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  private readonly draw = () => {
    const { ctx } = this;
    const now = performance.now();
    ctx.clearRect(0, 0, this.box.width, this.box.height);
    for (const line of this.lines) line.points = line.points.filter((p) => now - p.t < LIFE);
    const held = new Set(this.active.values());
    this.lines = this.lines.filter((l) => l.points.length || held.has(l));
    this.rings = this.rings.filter((r) => now - r.t < LIFE);
    for (const { points } of this.lines) {
      for (const [width, alpha] of LAYERS) {
        ctx.fillStyle = `rgba(${COLOR}, ${alpha})`;
        this.ribbon(points, (width * WIDTH) / 2, now);
      }
    }
    for (const r of this.rings) {
      const k = (now - r.t) / LIFE;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 14 + 30 * (1 - (1 - k) ** 2), 0, Math.PI * 2);
      for (const [w, a] of [[13, 0.25], [5, 1]]) {
        ctx.lineWidth = w * (1 - 0.6 * k);
        ctx.strokeStyle = `rgba(${COLOR}, ${a * (1 - k)})`;
        ctx.stroke();
      }
    }
    this.raf = this.lines.some((l) => l.points.length) || this.rings.length ? requestAnimationFrame(this.draw) : 0;
  };

  /** One filled shape along the points, so its see-through layers never overlap themselves in blots. */
  private ribbon(points: Point[], half: number, now: number) {
    const { ctx } = this;
    const n = points.length;
    if (!n) return;
    const radius = (p: Point) => half * Math.sqrt(Math.max(0, 1 - (now - p.t) / LIFE));
    const head = points[n - 1];
    ctx.beginPath();
    if (n > 1) {
      const edge = points.map((p, i) => {
        const a = points[Math.max(0, i - 1)];
        const b = points[Math.min(n - 1, i + 1)];
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const r = radius(p) * Math.min(1, i / Math.min(4, n - 1));
        return [p, (-(b.y - a.y) / len) * r, ((b.x - a.x) / len) * r] as const;
      });
      for (const [p, x, y] of edge) ctx.lineTo(p.x + x, p.y + y);
      for (const [p, x, y] of edge.reverse()) ctx.lineTo(p.x - x, p.y - y);
      ctx.closePath();
    }
    // the round front, wound the same way as the sides, so the two fill as one
    ctx.moveTo(head.x + radius(head), head.y);
    ctx.arc(head.x, head.y, radius(head), 0, Math.PI * 2, true);
    ctx.fill();
  }
}
