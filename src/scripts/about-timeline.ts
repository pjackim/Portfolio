/**
 * The About timeline's constellation (AboutTimeline.astro; Portfolio.dc.html, Claude Design,
 * Sept 2026), at every width. Behind the stops, a canvas draws a drifting field of points with
 * faint links, the path through every stop (a bent waypoint between each pair), and an accent
 * trace along that path which follows the reader: it runs to wherever a sensor line 78% down the
 * viewport crosses the path, easing after it, with a fading tail and a glowing head. Each stop's
 * text rises in as the trace reaches its node (a square flash marks the hit) and drops back out if
 * the reader scrolls back above it. When the trace completes, a reticle closes on the last node
 * and the whole path glows once.
 *
 * Phones (one column of text): the same field and path run down a band beside the text, from the
 * screen's edge, and a short leader joins each node to its stop.
 *
 * Touch and pointer. None of it carries information, and it only plays with motion on:
 * - Hover (mouse, pen): the field point nearest the pointer is locked on, so corner brackets snap
 *   onto it and its own links turn accent, then release as the pointer moves on.
 * - Press (touch): the same lock, on the pressed stop's node or the field point under the finger.
 * - Tap or click: a signal goes out from that point. A wave lights the links it passes, and a
 *   pulse runs down the trace to its head, flashing every node on the way.
 * A press that turns into a scroll is the browser's: every listener is passive, `touch-action`
 * stays `auto`, and the browser's `pointercancel` just lets the lock go.
 *
 * Motion gate (src/scripts/motion.ts): with motion off the trace is simply drawn complete, every
 * stop is shown, the field holds still, and nothing loops. With motion on, a frame loop runs
 * only while the timeline is within 200px of the viewport. Nothing here listens to `scroll`: the
 * loop reads the timeline's position once a frame while it's on screen.
 *
 * Node positions come from the page (the stops' static node markers, laid out by CSS from
 * src/lib/timeline.ts), so the canvas and the text can never disagree about where a stop is.
 */
import { readTokenColors } from './canvas-colors';
import { motionAllowed, onMotionChange } from './motion';
import { FIELD_FROM, FIELD_TO, scatterField } from './timeline-field';

/** Where the reader "is": this far down the viewport. */
const SENSOR = 0.78;
/** A reached stop hides again only once the trace is this far (px) back above its node. */
const HYSTERESIS = 28;
/** Points closer than this (px) are linked, fainter with distance; shorter in the phone band. */
const LINK = 125;
const LINK_BAND = 96;
const LINK_ALPHA = 0.5;
const MAX_DPR = 2;
const MAX_STEP_MS = 50;
/** The trace eases toward its target: slower forward than back (ms time constants). */
const TAU_FORWARD = 260;
const TAU_BACK = 170;
/** …but never slower than this (px per ms), so a long jump still arrives. */
const MIN_SPEED = 0.25;
const TAIL = 120;
const TAIL_SLICES = 12;
const FLASH_MS = 700;
const LOCK_MS = 1400;
const LOCK_SNAP_MS = 220;
/**
 * Hover: a field point within ACQUIRE px of the pointer is locked on, held until the pointer is
 * ACQUIRE_RELEASE px away, and swapped for a nearer one only if that is SWITCH_MARGIN px closer.
 */
const ACQUIRE = 90;
const ACQUIRE_RELEASE = 110;
const SWITCH_MARGIN = 12;
/** The lock fades in over ENGAGE_MS and out faster (ms time constants). */
const ENGAGE_MS = 240;
const RELEASE_MS = 110;
/** A touch's lock outlives the finger by this much: after a tap, and after a scroll took over. */
const LINGER_TAP_MS = 900;
const LINGER_SCROLL_MS = 260;
/** A press that moved further than this (px) is a drag or a selection, not a tap. */
const TAP_SLOP = 10;
/** The wave a tap sends out: how far it reaches, how deep its front is, how long it takes. */
const WAVE_REACH = 280;
const WAVE_FRONT = 60;
const WAVE_MS = 950;
/** The pulse it sends down the trace: px per ms, but never longer than PULSE_MAX_MS in all. */
const PULSE_SPEED = 0.7;
const PULSE_MAX_MS = 1100;
const PULSE_TAIL = 70;
/** Spread evenly from FIELD_TOP to FIELD_FOOT above the bottom (see timeline-field.ts). */
const FIELD_TOP = 10;
const FIELD_FOOT = 70;
const FIELD_DENSITY = 26; // px of height per point
/** The phone band's own field: denser, and it runs off the screen's edge. */
const BAND_DENSITY = 21;
const BAND_FOOT = 24;
/** The path's bends, scaled to the band's width. */
const BAND_BEND = 0.45;
/** Below this (AboutTimeline.astro) the constellation is a band beside one column of text. */
const BAND = '(width < 40rem)';

const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const;

interface Point {
  x: number;
  y: number;
  /** A bend between two stops (drawn as a small dot), not a stop. */
  bend?: boolean;
}

interface Drifter extends Point {
  bx: number;
  by: number;
  square: boolean;
  ax: number;
  ay: number;
  wx: number;
  wy: number;
  px: number;
  py: number;
}

/** Four corner brackets, `half` from (x, y) with arms `arm` long, stroked in the caller's style. */
function brackets(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  half: number,
  arm: number,
): void {
  c.beginPath();
  for (const [sx, sy] of CORNERS) {
    const cx = x + sx * half;
    const cy = y + sy * half;
    c.moveTo(cx - sx * arm, cy);
    c.lineTo(cx, cy);
    c.lineTo(cx, cy - sy * arm);
  }
  c.stroke();
}

export function createTimeline(root: HTMLElement): void {
  const canvas = root.querySelector('canvas');
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx) return;
  const stops = [...root.querySelectorAll<HTMLElement>('.timeline__stop')];
  const marks = stops.map((stop) => stop.querySelector<HTMLElement>('.timeline__mark'));
  const whens = stops.map((stop) => stop.querySelector<HTMLElement>('.timeline__when'));
  if (stops.length < 2 || [...marks, ...whens].some((el) => !el)) return;
  const isNow = stops.map((stop) => stop.hasAttribute('data-now'));
  const band = matchMedia(BAND);
  const systemDark = matchMedia('(prefers-color-scheme: dark)');

  let w = 0;
  let h = 0;
  let path: Point[] = [];
  /** Path length up to each point. */
  let along: number[] = [];
  let length = 0;
  /** Index into `path` of each stop's node, and its distance along the path. */
  let nodeIndex: number[] = [];
  let nodeAt: number[] = [];
  let field: Drifter[] = [];
  /** The field, then the path. */
  let everything: Point[] = [];
  let link = LINK;
  /** Phones: where each stop's text starts, for the leader from its node (else empty). */
  let leaders: number[] = [];
  /** The canvas's left edge, from the timeline's (it reaches into the gutters on phones). */
  let bleed = 0;

  let current = 0;
  let target = 0;
  let raf = 0;
  let last = 0;
  /** When the trace completed (for the lock-on), or null while it's still travelling. */
  let lockedAt: number | null = null;
  const flashAt = new Map<number, number>();
  const reached = stops.map(() => true);
  let live = false;
  let onScreen = false;
  /** The pointer in viewport px (null when away), as of its last move; for a touch, its press. */
  let client: { x: number; y: number } | null = null;
  /** Set by a pointer move, taken by the next frame: only a moving pointer picks a new point. */
  let pointerMoved = false;
  /** The stop's node a touch holds (an index into `everything`, -1: none). */
  let held = -1;
  /** When a finished touch's lock lets go (0: nothing to let go). */
  let releaseAt = 0;
  /** The press under way: where, on which stop (-1: the field). */
  let press: { id: number; x: number; y: number; stop: number } | null = null;
  /** A tap's wave, and its pulse down the trace (`pos` is path length). */
  let wave: { x: number; y: number; at: number } | null = null;
  let pulse: { pos: number; speed: number } | null = null;
  /** How locked-on it is (0..1, eased), the point it holds (in `everything`, -1: none), since when. */
  let engaged = 0;
  let acquired = -1;
  let acquiredAt = 0;
  let colors = { edge: '#686c72', accent: '#f2893d', bg: '#0c0d10' };

  const readColors = () => {
    colors = readTokenColors(canvas, { edge: '--line-ui', accent: '--accent', bg: '--bg' });
  };

  function measure(): void {
    const box = root.getBoundingClientRect();
    const area = canvas!.getBoundingClientRect();
    bleed = box.left - area.left;
    w = area.width;
    h = area.height;
    const dpr = Math.min(MAX_DPR, devicePixelRatio || 1);
    canvas!.width = Math.round(w * dpr);
    canvas!.height = Math.round(h * dpr);
    ctx!.setTransform(dpr, 0, 0, dpr, bleed * dpr, 0);
    const inBand = band.matches;
    link = inBand ? LINK_BAND : LINK;
    held = acquired = -1;
    engaged = 0;

    // Seeded, so the constellation is the same shape on every visit and every resize.
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const nodes = marks.map((mark) => {
      const r = mark!.getBoundingClientRect();
      return { x: r.left - box.left, y: r.top - box.top };
    });
    leaders = inBand ? whens.map((el) => el!.getBoundingClientRect().left - box.left) : [];
    /** The band's right edge: points and bends stay clear of the text. */
    const edge = inBand ? leaders[0]! - 16 : Infinity;
    path = [];
    nodeIndex = [];
    nodes.forEach((node, i) => {
      const prev = nodes[i - 1];
      if (prev) {
        // A bend off the straight line between stops, alternating sides.
        const dx = node.x - prev.x;
        const dy = node.y - prev.y;
        const len = Math.hypot(dx, dy) || 1;
        const offset = (i % 2 ? 1 : -1) * (16 + rnd() * 20) * (inBand ? BAND_BEND : 1);
        const f = 0.4 + rnd() * 0.2;
        const x = prev.x + dx * f - (dy / len) * offset;
        path.push({
          x: inBand ? Math.min(edge, Math.max(2, x)) : x,
          y: prev.y + dy * f + (dx / len) * offset,
          bend: true,
        });
      }
      nodeIndex.push(path.length);
      path.push({ ...node });
    });
    along = [0];
    for (let k = 1; k < path.length; k++) {
      along.push(
        along[k - 1]! + Math.hypot(path[k]!.x - path[k - 1]!.x, path[k]!.y - path[k - 1]!.y),
      );
    }
    length = along[along.length - 1]!;
    nodeAt = nodeIndex.map((k) => along[k]!);

    const y1 = h - (inBand ? BAND_FOOT : FIELD_FOOT);
    const spots = scatterField(
      Math.round((y1 - FIELD_TOP) / (inBand ? BAND_DENSITY : FIELD_DENSITY)),
      inBand
        ? { x0: -bleed, x1: edge - 6, y0: FIELD_TOP, y1 }
        : { x0: w * FIELD_FROM, x1: w * FIELD_TO, y0: FIELD_TOP, y1 },
      path,
      rnd,
    );
    field = spots.map(({ x, y }) => ({
      bx: x,
      by: y,
      x,
      y,
      square: rnd() < 0.2,
      ax: 5 + rnd() * 7,
      ay: 4 + rnd() * 6,
      wx: (0.22 + rnd() * 0.3) / 1000,
      wy: (0.18 + rnd() * 0.28) / 1000,
      px: rnd() * Math.PI * 2,
      py: rnd() * Math.PI * 2,
    }));
    everything = [...field, ...path];
  }

  /** Path length at height `y`. */
  function alongAt(y: number): number {
    if (y <= path[0]!.y) return 0;
    for (let k = 1; k < path.length; k++) {
      const a = path[k - 1]!;
      const b = path[k]!;
      if (y <= b.y) {
        return along[k - 1]! + (along[k]! - along[k - 1]!) * ((y - a.y) / (b.y - a.y || 1));
      }
    }
    return length;
  }

  /** How far along the path the sensor line is; all of it once the page has no more to scroll. */
  function sense(): void {
    const { scrollHeight } = document.documentElement;
    const atEnd = scrollY > 0 && scrollY + innerHeight >= scrollHeight - 2;
    target = atEnd ? length : alongAt(innerHeight * SENSOR - root.getBoundingClientRect().top);
  }

  /**
   * The point the pointer wants locked (-1: none): the node of the stop a touch is on, or else the
   * nearest field point within ACQUIRE, held until it is clearly out of reach. Only a pointer that moved takes a new point, so the page
   * scrolling under a resting pointer lets go of the point instead of hopping between them.
   */
  function pick(moved: boolean): number {
    if (held >= 0) return held;
    if (!client) return -1;
    const box = root.getBoundingClientRect();
    const px = client.x - box.left;
    const py = client.y - box.top;
    if (px < 0 || py < 0 || px > box.width || py > box.height) {
      // Scrolled out from under a pointer that never reported leaving.
      client = null;
      return -1;
    }
    const dist = (i: number) => Math.hypot(everything[i]!.x - px, everything[i]!.y - py);
    let best = -1;
    let bestD = ACQUIRE;
    if (moved) {
      field.forEach((_, i) => {
        const d = dist(i);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
    }
    if (best === acquired) return best;
    if (acquired >= 0) {
      const held = dist(acquired);
      if (held < ACQUIRE_RELEASE && (best < 0 || bestD > held - SWITCH_MARGIN)) return acquired;
    }
    return best;
  }

  const show = (i: number) => delete stops[i]!.dataset.tl;
  const hide = (i: number) => (stops[i]!.dataset.tl = 'off');

  /** Point at distance `d` along the path. */
  function at(d: number): Point {
    for (let k = 1; k < path.length; k++) {
      if (along[k]! >= d) {
        const u = (d - along[k - 1]!) / (along[k]! - along[k - 1]! || 1);
        const a = path[k - 1]!;
        const b = path[k]!;
        return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
      }
    }
    return path[path.length - 1]!;
  }

  function step(now: number, moving: boolean): void {
    const ms = Math.min(MAX_STEP_MS, now - last);
    last = now;
    if (releaseAt && now >= releaseAt) {
      releaseAt = 0;
      held = -1;
      client = null;
    }
    const moved = pointerMoved;
    pointerMoved = false;
    const want = moving ? pick(moved) : -1;
    if (want >= 0 && want !== acquired) {
      acquired = want;
      acquiredAt = now;
    }
    engaged +=
      ((want >= 0 ? 1 : 0) - engaged) * (1 - Math.exp(-ms / (want >= 0 ? ENGAGE_MS : RELEASE_MS)));
    if (!moving || (want < 0 && engaged < 0.01)) {
      engaged = 0;
      acquired = -1;
    }
    if (!moving) {
      current = target = length;
    } else {
      const gap = target - current;
      const size = Math.abs(gap);
      if (size > 0.01) {
        const tau = gap > 0 ? TAU_FORWARD : TAU_BACK;
        const move = Math.max(size * (1 - Math.exp(-ms / tau)), MIN_SPEED * ms);
        current += Math.sign(gap) * Math.min(size, move);
      }
    }
    nodeAt.forEach((a, i) => {
      const on = i === 0 ? target > 0 && current > 0.5 : current >= a - 1;
      const off = i === 0 ? target <= 0 && current <= 0.5 : current < a - HYSTERESIS;
      if (!reached[i] && on) {
        reached[i] = true;
        if (moving) flashAt.set(i, now);
        show(i);
      } else if (reached[i] && moving && off) {
        reached[i] = false;
        flashAt.delete(i);
        hide(i);
      }
    });
    if (!moving) wave = pulse = null;
    if (wave && now - wave.at >= WAVE_MS) wave = null;
    if (pulse) {
      const from = pulse.pos;
      pulse.pos += pulse.speed * ms;
      nodeAt.forEach((a, i) => {
        if (a > from && a <= pulse!.pos && a <= current + 1) flashAt.set(i, now);
      });
      if (pulse.pos >= current) {
        // Arrived. At the end of the path, the reticle closes on the last node again.
        if (lockedAt !== null) lockedAt = now;
        pulse = null;
      }
    }
    if (current >= length - 0.5) lockedAt ??= moving ? now : -Infinity;
    else if (current < length - HYSTERESIS) lockedAt = null;
  }

  /** The accent stroke along the path from `from` to `to`, fading in toward `to`. */
  function comet(from: number, to: number): void {
    const c = ctx!;
    for (let s = 0; s < TAIL_SLICES; s++) {
      const a = at(from + ((to - from) * s) / TAIL_SLICES);
      const b = at(from + ((to - from) * (s + 1)) / TAIL_SLICES);
      c.globalAlpha = (s + 1) / TAIL_SLICES;
      c.beginPath();
      c.moveTo(a.x, a.y);
      c.lineTo(b.x, b.y);
      c.stroke();
    }
  }

  function draw(now: number, moving: boolean): void {
    const c = ctx!;
    c.clearRect(-bleed, 0, w, h);
    c.lineWidth = 1;
    c.strokeStyle = colors.edge;
    c.fillStyle = colors.edge;
    if (moving) {
      for (const p of field) {
        p.x = p.bx + p.ax * Math.sin(now * p.wx + p.px);
        p.y = p.by + p.ay * Math.sin(now * p.wy + p.py);
      }
    }
    // A tap's wave: how brightly its front lights something at (x, y).
    const swell = wave ? Math.min(1, (now - wave.at) / WAVE_MS) : 1;
    const front = WAVE_REACH * (1 - (1 - swell) ** 2);
    const lit = (x: number, y: number) =>
      wave && swell < 1
        ? (1 - swell) *
          Math.max(0, 1 - Math.abs(Math.hypot(x - wave.x, y - wave.y) - front) / WAVE_FRONT)
        : 0;
    // Links between every pair of nearby points (field and path alike).
    for (let i = 0; i < everything.length; i++) {
      const a = everything[i]!;
      for (let j = i + 1; j < everything.length; j++) {
        const b = everything[j]!;
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d >= link) continue;
        c.globalAlpha = LINK_ALPHA * (1 - d / link);
        c.beginPath();
        c.moveTo(a.x, a.y);
        c.lineTo(b.x, b.y);
        c.stroke();
        const glow = lit((a.x + b.x) / 2, (a.y + b.y) / 2);
        if (glow > 0.02) {
          c.strokeStyle = colors.accent;
          c.globalAlpha = Math.min(1, 1.4 * glow);
          c.stroke();
          c.strokeStyle = colors.edge;
        }
      }
    }
    // Lock: the held point's own links turn accent.
    const locked = engaged > 0 && acquired >= 0 ? everything[acquired] : undefined;
    if (locked) {
      c.strokeStyle = colors.accent;
      for (const o of everything) {
        if (o === locked) continue;
        const d = Math.hypot(o.x - locked.x, o.y - locked.y);
        if (d >= link) continue;
        c.globalAlpha = 0.75 * (1 - d / link) * engaged;
        c.beginPath();
        c.moveTo(locked.x, locked.y);
        c.lineTo(o.x, o.y);
        c.stroke();
      }
      c.strokeStyle = colors.edge;
    }
    for (const p of field) {
      const glow = lit(p.x, p.y);
      c.strokeStyle = c.fillStyle = glow > 0.1 ? colors.accent : colors.edge;
      c.globalAlpha = 0.8;
      if (p.square) c.strokeRect(p.x - 2.5, p.y - 2.5, 5, 5);
      else {
        c.beginPath();
        c.arc(p.x, p.y, 1.2, 0, Math.PI * 2);
        c.fill();
      }
    }
    c.strokeStyle = c.fillStyle = colors.edge;
    // Phones: a leader from each node to its stop's date.
    leaders.forEach((x, i) => {
      const p = path[nodeIndex[i]!]!;
      if (x - p.x < 30) return;
      c.globalAlpha = 0.6;
      c.beginPath();
      c.moveTo(p.x + 9, p.y);
      c.lineTo(x - 8, p.y);
      c.stroke();
    });
    // The path, then its bends.
    c.globalAlpha = 0.55;
    c.beginPath();
    path.forEach((p, k) => (k ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
    c.stroke();
    c.globalAlpha = 0.9;
    for (const p of path) {
      if (!p.bend) continue;
      c.beginPath();
      c.arc(p.x, p.y, 1.6, 0, Math.PI * 2);
      c.fill();
    }

    // The trace: brighter for a moment as it completes, then settling.
    const d = Math.min(current, length);
    const sinceLock = lockedAt === null ? -1 : now - lockedAt;
    let base = 0.6;
    if (sinceLock >= 0 && sinceLock < LOCK_MS) {
      base =
        sinceLock < 400
          ? 0.6 + 0.4 * (sinceLock / 400)
          : 1 - 0.4 * Math.min(1, (sinceLock - 400) / 1000);
    }
    c.strokeStyle = colors.accent;
    c.fillStyle = colors.accent;
    if (d > 0) {
      c.globalAlpha = base;
      c.lineWidth = 1.4;
      c.beginPath();
      c.moveTo(path[0]!.x, path[0]!.y);
      for (let k = 1; k < path.length; k++) {
        if (along[k]! <= d) c.lineTo(path[k]!.x, path[k]!.y);
        else {
          const head = at(d);
          c.lineTo(head.x, head.y);
          break;
        }
      }
      c.stroke();
      if (moving && lockedAt === null) {
        // A tail that fades in toward the head, and the head's glow.
        c.lineWidth = 1.8;
        comet(Math.max(0, d - TAIL), d);
        const head = at(d);
        c.globalAlpha = 0.18;
        c.beginPath();
        c.arc(head.x, head.y, 10, 0, Math.PI * 2);
        c.fill();
        c.globalAlpha = 1;
        c.beginPath();
        c.arc(head.x, head.y, 2.6, 0, Math.PI * 2);
        c.fill();
      }
    }

    // A tap's pulse, on its way down the trace.
    if (pulse) {
      const to = Math.min(pulse.pos, d);
      c.lineWidth = 2.6;
      comet(Math.max(0, to - PULSE_TAIL), to);
      const head = at(to);
      c.globalAlpha = 1;
      c.fillRect(head.x - 2.5, head.y - 2.5, 5, 5);
    }

    // Nodes: hollow squares that turn accent once reached; the current stop is a solid bar.
    c.lineWidth = 1;
    nodeIndex.forEach((k, i) => {
      const p = path[k]!;
      const nw = 9;
      const nh = isNow[i] ? 16 : 9;
      c.globalAlpha = 1;
      c.fillStyle = colors.bg;
      c.fillRect(p.x - nw / 2, p.y - nh / 2, nw, nh);
      if (isNow[i] && reached[i]) {
        c.fillStyle = colors.accent;
        c.fillRect(p.x - nw / 2, p.y - nh / 2, nw, nh);
      } else {
        c.strokeStyle = reached[i] ? colors.accent : colors.edge;
        c.strokeRect(p.x - nw / 2 + 0.5, p.y - nh / 2 + 0.5, nw - 1, nh - 1);
      }
      const since = now - (flashAt.get(i) ?? -Infinity);
      if (since >= 0 && since < FLASH_MS) {
        const q = since / FLASH_MS;
        const r = 6 + 10 * q;
        c.strokeStyle = colors.accent;
        c.globalAlpha = 1 - q;
        c.strokeRect(p.x - r, p.y - r, r * 2, r * 2);
      }
    });

    // Lock: brackets close in on the held point (wider around a stop's node than a field point).
    if (locked) {
      const e = 1 - (1 - Math.min(1, (now - acquiredAt) / LOCK_SNAP_MS)) ** 3;
      c.globalAlpha = engaged;
      c.strokeStyle = colors.accent;
      c.lineWidth = 1.25;
      brackets(c, locked.x, locked.y, (acquired < field.length ? 15 : 22) - 8 * e, 4);
    }

    // Lock-on: four brackets close in on the last node.
    if (sinceLock >= 0 || lockedAt === -Infinity) {
      const t = path[path.length - 1]!;
      const e = lockedAt === -Infinity ? 1 : 1 - (1 - Math.min(1, sinceLock / LOCK_SNAP_MS)) ** 3;
      c.globalAlpha = 1;
      c.strokeStyle = colors.accent;
      c.lineWidth = 1.5;
      brackets(c, t.x, t.y, 22 - 8 * e, 5);
    }
    c.globalAlpha = 1;
  }

  const frame = (now: number) => {
    raf = 0;
    if (!live) return;
    const moving = motionAllowed();
    sense();
    step(now, moving);
    draw(now, moving);
    root.toggleAttribute('data-locked', engaged > 0 && acquired >= 0);
    root.toggleAttribute('data-signal', wave !== null || pulse !== null);
    if (moving && onScreen) raf = requestAnimationFrame(frame);
  };

  const kick = () => {
    if (raf || !live) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  };

  /** Stops the trace hasn't reached, and that are out of sight below, wait hidden. */
  function arm(): void {
    root.dataset.arming = '';
    const moving = motionAllowed();
    stops.forEach((stop, i) => {
      reached[i] = !moving || stop.getBoundingClientRect().top < innerHeight;
      if (reached[i]) show(i);
      else hide(i);
    });
    current = 0;
    lockedAt = null;
    requestAnimationFrame(() => delete root.dataset.arming);
  }

  function start(): void {
    if (live) return;
    live = true;
    root.dataset.live = '';
    readColors();
    measure();
    arm();
    kick();
  }

  function stop(): void {
    live = false;
    cancelAnimationFrame(raf);
    raf = 0;
    delete root.dataset.live;
    delete root.dataset.locked;
    delete root.dataset.signal;
    client = press = wave = pulse = null;
    engaged = releaseAt = 0;
    acquired = held = -1;
    stops.forEach((_, i) => {
      reached[i] = true;
      show(i);
    });
  }

  root.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType === 'touch') return;
      client = { x: event.clientX, y: event.clientY };
      pointerMoved = true;
    },
    { passive: true },
  );
  root.addEventListener(
    'pointerleave',
    (event) => {
      // A finger "leaves" as it lifts; its lock lets go in its own time (releaseAt).
      if (event.pointerType !== 'touch') client = null;
    },
    { passive: true },
  );

  // Press and tap. Listening is all this does: nothing calls preventDefault, so a press that
  // becomes a scroll, a selection or a long-press menu is left to the browser.
  root.addEventListener(
    'pointerdown',
    (event) => {
      if (!live || !event.isPrimary || event.button !== 0 || !motionAllowed()) return;
      const stop = stops.indexOf(
        (event.target as Element).closest<HTMLElement>('.timeline__stop')!,
      );
      press = { id: event.pointerId, x: event.clientX, y: event.clientY, stop };
      if (event.pointerType !== 'touch') return;
      releaseAt = 0;
      held = stop >= 0 ? field.length + nodeIndex[stop]! : -1;
      client = stop >= 0 ? null : { x: event.clientX, y: event.clientY };
      pointerMoved = true;
      kick();
    },
    { passive: true },
  );
  root.addEventListener(
    'pointercancel',
    () => {
      press = null;
      releaseAt = performance.now() + LINGER_SCROLL_MS;
    },
    { passive: true },
  );
  root.addEventListener(
    'pointerup',
    (event) => {
      if (event.pointerType === 'touch') releaseAt = performance.now() + LINGER_TAP_MS;
      const from = press;
      press = null;
      if (!live || !from || from.id !== event.pointerId || !motionAllowed()) return;
      if (Math.hypot(event.clientX - from.x, event.clientY - from.y) > TAP_SLOP) return;
      const box = root.getBoundingClientRect();
      const spot =
        from.stop >= 0
          ? path[nodeIndex[from.stop]!]!
          : { x: event.clientX - box.left, y: event.clientY - box.top };
      const now = performance.now();
      wave = { x: spot.x, y: spot.y, at: now };
      if (from.stop >= 0) flashAt.set(from.stop, now);
      const pos = from.stop >= 0 ? nodeAt[from.stop]! : alongAt(spot.y);
      if (pos < current) {
        pulse = { pos, speed: Math.max(PULSE_SPEED, (current - pos) / PULSE_MAX_MS) };
      }
      kick();
    },
    { passive: true },
  );

  // Starts it too: a timeline that isn't laid out (home has one per layout) has no size.
  new ResizeObserver(() => {
    if (root.clientWidth === 0) return stop();
    if (!live) return start();
    measure();
    if (!raf) draw(performance.now(), motionAllowed());
  }).observe(root);

  new IntersectionObserver(
    ([entry]) => {
      onScreen = entry?.isIntersecting ?? false;
      if (onScreen) kick();
      // Passed by above (a jump, or a fast scroll the loop never saw): the reader is past every
      // stop, so the trace is complete and they all show, with no flash or lock-on played unseen.
      else if (live && entry && entry.boundingClientRect.bottom < 0) {
        current = target = length;
        lockedAt ??= -Infinity;
        flashAt.clear();
        stops.forEach((_, i) => {
          reached[i] = true;
          show(i);
        });
      }
    },
    { rootMargin: '200px 0px' },
  ).observe(root);

  onMotionChange((allowed) => {
    if (!live) return;
    if (!allowed) {
      stops.forEach((_, i) => show(i));
      flashAt.clear();
    }
    kick();
  });

  // The scheme changed (toggle or system): re-read the colours and redraw.
  const recolor = () => {
    if (!live) return;
    readColors();
    if (!raf) draw(performance.now(), motionAllowed());
  };
  systemDark.addEventListener('change', recolor);
  new MutationObserver(recolor).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-scheme'],
  });
}
