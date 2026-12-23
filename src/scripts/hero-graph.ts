/**
 * Hero attack-path graph (interactions spec §2) — successor to the 2021 site's constellation.
 *
 * Hosts drift slowly around evenly spread anchors, so the mesh never clumps or leaves holes; any
 * two closer than the link distance are joined by a hairline. The pointer acts as one more node:
 * it links to hosts within CURSOR_LINK px in the accent colour and they lean slightly toward it.
 * Every 3.5–6 s a signal trace picks an entry host, walks a 3–6 hop chain along live edges, and
 * an accent pulse runs it at 600 px/s; the path then glows, the target gets a lock-on reticle,
 * and both fade over GLOW_MS. A click or a tap on the field sends one from that spot.
 *
 * Touch: a finger is the pointer, plus a reticle that locks on around it, and it lingers for
 * TOUCH_HOLD_MS after the finger lifts so it can be seen. Every listener is passive and nothing
 * sets touch-action, so a swipe that starts on the graph scrolls the page as it does anywhere.
 *
 * Budget: everything lives in preallocated typed arrays (no allocation per frame), neighbours
 * come from a uniform grid of link-sized cells, and edges are stroked as one path per alpha
 * bucket. The loop runs only while the hero is on screen, the tab is visible and motion is
 * allowed; otherwise the canvas holds one static frame (hosts, edges and one finished trace: the
 * path and its locked target, no pulse) and no frame is requested at all. Draws are paced to ~60 fps, and all motion is time-based.
 *
 * Colours come from the design tokens (--line-ui, --text-subtle, --accent), resolved through
 * the canvas's own computed `color`, and are re-read when the scheme changes. So is the resting
 * presence (PRESENCE), set so the structure reads in a still frame in either scheme. The CSS
 * masks in Hero.astro, not low contrast, are what keep it off the text.
 */
import { readTokenColors } from './canvas-colors';
import { motionAllowed, onMotionChange } from './motion';

const MIN_NODES = 18;
/** Ceiling for ultrawide heroes, not a density limit: neighbour search is grid-based. */
const MAX_NODES = 260;
/** CSS px² of visible field per host: AREA_PER_PX × the canvas width, within these bounds. */
const AREA_PER_PX = 7.5;
const AREA_MIN = 5200;
const AREA_MAX = 9000;
/** Hosts closer than this many times their mean spacing are joined. */
const LINK_RATIO = 1.6;
/** A host drifts within this share of the mean spacing around its anchor. */
const DRIFT = 0.2;
/** Candidates tried per host: the one farthest from the others wins, for an even spread. */
const CANDIDATES = 24;
const CURSOR_LINK = 180;
/** Peak drift speed range: 0.05–0.15 px per 60 fps frame, as px/ms. */
const SPEED_MIN = 0.003;
const SPEED_MAX = 0.009;
/** At most this share of the pointer distance a host leans in (scaled by proximity). */
const PULL = 0.16;
const PULL_EASE_MS = 320;
const CURSOR_EASE_MS = 240;
/** Touch: how long the links outlast the finger, and what still counts as a tap. */
const TOUCH_HOLD_MS = 900;
const TAP_MS = 500;
const TAP_SLOP = 10;
/** Half-size of the reticle around a finger: wide enough to show beside a fingertip. */
const TOUCH_RETICLE = 30;
/** Pulse speed, px/ms (600 px/s), tail length (px) and tail slices. */
const PULSE_SPEED = 0.6;
const TAIL = 110;
const TAIL_SLICES = 10;
const GLOW_MS = 800;
const FLASH_MS = 650;
const LOCK_MS = 200;
const TRACE_GAP_MIN = 3500;
const TRACE_GAP_MAX = 6000;
const FIRST_TRACE_MS = 1400;
/** Trace slots: the field never starts more than two of its own; the third is the visitor's. */
const MAX_TRACES = 3;
const AMBIENT_TRACES = 2;
const MIN_HOPS = 3;
const MAX_HOPS = 6;
/** Edge alpha: EDGE_NEAR at distance 0 → EDGE_FAR at FADE_FROM·link → 0 at link (before gain). */
const EDGE_NEAR = 0.45;
const EDGE_FAR = 0.28;
const FADE_FROM = 0.82;
const BUCKETS = 9;
/**
 * Resting presence per scheme: edge alpha × gain, and host size (CSS px, drawn opaque). `cursor`
 * is the pointer links' peak alpha: orange thinned over the ground reads as brown or peach.
 */
const PRESENCE = {
  dark: { gain: 1.85, node: 3.5, cursor: 0.7 },
  light: { gain: 1.95, node: 3, cursor: 0.7 },
} as const;
const CURSOR_BUCKETS = 4;
/** Share of hosts drawn as hollow "asset" squares rather than plain points. */
const ASSET_SHARE = 0.14;
/**
 * Draws are paced to ~60 fps against a running budget: a display frame draws once the next
 * 1/60 s slot is due (within FRAME_SLACK_MS of jitter). 60 Hz draws every frame, 90 Hz two in
 * three, 120 Hz every other, 144 Hz ~62 fps — a fixed minimum gap can't do that (at 90 Hz it
 * either draws every frame or every other one).
 */
const FRAME_MS = 1000 / 60;
const FRAME_SLACK_MS = 2;
/** Longest step simulated after a stall, so a hiccup never teleports the hosts. */
const MAX_STEP_MS = 50;
const RESIZE_DEBOUNCE_MS = 150;
const MAX_DPR = 2;

const MAX_EDGES = (MAX_NODES * (MAX_NODES - 1)) / 2;
const NONE = -1;

interface Trace {
  active: boolean;
  /** Host indices along the chain (the first may be an origin slot); `count` are used. */
  path: Int16Array;
  count: number;
  /** Clock time the pulse left the entry host, and when it reached the target (−1: not yet). */
  start: number;
  arrived: number;
  /** Cumulative distance of each host along the chain, refreshed every frame. */
  at: Float32Array;
  /** Clock time the pulse reached each host (−1: not yet). */
  hit: Float32Array;
}

interface Colors {
  edge: string;
  node: string;
  accent: string;
}

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const clamp = (v: number, min: number, max: number) => (v < min ? min : v > max ? max : v);
const easeOut = (t: number) => 1 - (1 - t) * (1 - t) * (1 - t);

/**
 * Starts the graph on `canvas` (its backing store follows the element's CSS box); pointer
 * input comes from `surface`, the hero section.
 */
export function createHeroGraph(canvas: HTMLCanvasElement, surface: HTMLElement): void {
  const maybeCtx = canvas.getContext('2d', { alpha: true });
  if (!maybeCtx) return;
  const ctx: CanvasRenderingContext2D = maybeCtx;
  const stage = surface.querySelector<HTMLElement>('[data-hero-stage]');

  // ── State (all preallocated) ─────────────────────────────────────────────
  const ax = new Float32Array(MAX_NODES); // anchor
  const ay = new Float32Array(MAX_NODES);
  const phase = new Float32Array(MAX_NODES * 2); // of the drift around it, per axis
  const rate = new Float32Array(MAX_NODES * 2); // rad/ms
  const ox = new Float32Array(MAX_NODES); // lean toward the pointer (eased)
  const oy = new Float32Array(MAX_NODES);
  // Rendered position = anchor + drift + lean; after the hosts, one origin slot per trace: the
  // spot a visitor sent it from.
  const rx = new Float32Array(MAX_NODES + MAX_TRACES);
  const ry = new Float32Array(MAX_NODES + MAX_TRACES);
  const asset = new Uint8Array(MAX_NODES);

  const edgeA = new Int16Array(MAX_EDGES);
  const edgeB = new Int16Array(MAX_EDGES);
  const edgeBucket = new Uint8Array(MAX_EDGES);
  let edgeCount = 0;
  /** Stroke alpha per bucket (the scheme's gain applied); buckets are cut before the gain. */
  const bucketAlpha = new Float32Array(BUCKETS);

  // Uniform grid: head of each cell's linked list, and the next host in the same cell.
  let cols = 0;
  let rows = 0;
  let cellHead = new Int16Array(0);
  const cellNext = new Int16Array(MAX_NODES);

  // Adjacency (compressed rows), rebuilt only when a trace starts.
  const adjStart = new Int16Array(MAX_NODES + 1);
  const adjFill = new Int16Array(MAX_NODES);
  const adj = new Int16Array(MAX_EDGES * 2);
  const visited = new Uint8Array(MAX_NODES);

  // Cursor links, bucketed like edges.
  const cursorNode = new Int16Array(MAX_NODES);
  const cursorBucket = new Uint8Array(MAX_NODES);
  let cursorCount = 0;

  const newTrace = (): Trace => ({
    active: false,
    path: new Int16Array(MAX_HOPS + 1),
    count: 0,
    start: 0,
    arrived: -1,
    at: new Float32Array(MAX_HOPS + 1),
    hit: new Float32Array(MAX_HOPS + 1),
  });
  const traces: Trace[] = Array.from({ length: MAX_TRACES }, newTrace);
  /** The finished trace the static frame holds; walked once per field. */
  const still = newTrace();

  let count = 0;
  let w = 0; // canvas box, CSS px
  let h = 0;
  let seededW = 1; // the box the hosts were last laid out for
  let seededH = 1;
  let link = 140; // hosts closer than this are joined
  let drift = 30; // how far a host strays from its anchor
  // The stage (Hero.astro) in canvas space; height 0 where the layout has none.
  let stageTop = 0;
  let stageHeight = 0;
  let columnEnd = 0; // the text column's right edge
  let dpr = 1;
  let colors: Colors = { edge: '#686c72', node: '#8e9398', accent: '#f2893d' };
  let presence: (typeof PRESENCE)[keyof typeof PRESENCE] = PRESENCE.dark;
  const systemDark = matchMedia('(prefers-color-scheme: dark)');

  let clock = 0; // ms of simulated time; advances only while running
  let nextTraceAt = FIRST_TRACE_MS;
  let running: boolean | null = null; // null until the first update() decides
  let raf = 0;
  let lastNow = 0; // time of the last drawn frame
  let nextDraw = 0; // when the next 60 fps slot is due
  let onScreen = false;

  let pointerIn = false;
  let cursorAmt = 0; // 0..1, eased
  let cx = 0; // pointer in canvas space
  let cy = 0;
  let touching = false; // the pointer is a finger (or one that just lifted)
  let touchedAt = 0; // clock time it landed
  let releaseAt = -1; // clock time a lifted finger's links let go

  // Scratch output of pointAt().
  let ptX = 0;
  let ptY = 0;

  // ── Setup ────────────────────────────────────────────────────────────────

  /** Resolves the tokens to concrete colours (src/scripts/canvas-colors.ts). */
  function readColors(): void {
    colors = readTokenColors(canvas, {
      edge: '--line-ui',
      node: '--text-subtle',
      accent: '--accent',
    });
    // The scheme in use: the toggle's pin, else the system's.
    const pinned = document.documentElement.dataset.scheme;
    const dark = pinned === 'dark' || (pinned !== 'light' && systemDark.matches);
    presence = dark ? PRESENCE.dark : PRESENCE.light;
    for (let b = 0; b < BUCKETS; b++) {
      bucketAlpha[b] = Math.min(1, ((EDGE_NEAR * (b + 1)) / BUCKETS) * presence.gain);
    }
  }

  /**
   * How far the CSS mask is open at a point, 0–1: a rough copy of the masks in Hero.astro, which
   * change together with it. Hosts are only placed, and traces only start, where it shows.
   */
  function open(x: number, y: number): number {
    if (stageHeight === 0) {
      // Beside the text: an ellipse on the column's right edge, clear of the status strip.
      const d = Math.hypot((columnEnd - x) / Math.min(608, w * 0.46), (y - h * 0.3) / (h * 0.75));
      return clamp((0.96 - d) * 2, 0, 1) * clamp((h - 160 - y) / 96, 0, 1);
    }
    const inStage = clamp((y - stageTop + 10) / 48, 0, 1) * clamp((h - 10 - y) / 40, 0, 1);
    // Phones: the canvas is the stage. Tablets: it also climbs the free corner beside the h1.
    if (stageTop < 100) return inStage;
    return Math.max(inStage, clamp(1.05 - Math.hypot((w - x) / (w * 0.46), y / 270), 0, 1));
  }

  /** Spreads `n` hosts over the open part of the canvas (Mitchell's best candidate). */
  function seed(n: number): void {
    for (let i = 0; i < n; i++) {
      let best = -1;
      for (let c = 0; c < CANDIDATES; c++) {
        const x = Math.random() * w;
        const y = Math.random() * h;
        if (open(x, y) < 0.06) continue;
        let near = Infinity;
        for (let j = 0; j < i; j++) near = Math.min(near, (ax[j]! - x) ** 2 + (ay[j]! - y) ** 2);
        if (near <= best) continue;
        best = near;
        ax[i] = x;
        ay[i] = y;
      }
      // Every candidate fell under the text (rare): try this host again.
      if (best < 0) {
        i--;
        continue;
      }
      for (let k = i * 2; k < i * 2 + 2; k++) {
        phase[k] = Math.random() * Math.PI * 2;
        rate[k] = rand(SPEED_MIN, SPEED_MAX) / drift;
      }
      ox[i] = 0;
      oy[i] = 0;
      asset[i] = Math.random() < ASSET_SHARE ? 1 : 0;
      place(i);
    }
  }

  /** Where host `i` is now: its anchor, plus the drift around it, plus the lean. */
  function place(i: number): void {
    rx[i] = ax[i]! + Math.sin(phase[i * 2]! + rate[i * 2]! * clock) * drift + ox[i]!;
    ry[i] = ay[i]! + Math.sin(phase[i * 2 + 1]! + rate[i * 2 + 1]! * clock) * drift + oy[i]!;
  }

  /** Tells the CSS where the stage is: on narrow layouts it sizes and masks the canvas by it. */
  function measure(): void {
    const top = stage
      ? Math.round(stage.getBoundingClientRect().top - surface.getBoundingClientRect().top)
      : 0;
    const height = stage?.offsetHeight ?? 0;
    canvas.style.setProperty('--stage-top', `${top}px`);
    canvas.style.setProperty('--stage-height', `${height}px`);
    stageTop = top - canvas.offsetTop;
    stageHeight = height;
    columnEnd = stage?.parentElement?.getBoundingClientRect().right ?? canvas.clientWidth;
  }

  /**
   * Sizes the backing store to the element. A small change of box (the hero reflows as its fonts
   * arrive) stretches the field; a new layout or a large change lays out a new one.
   */
  function resize(): boolean {
    const oldTop = stageTop;
    const oldHeight = stageHeight;
    measure();
    const nw = canvas.clientWidth;
    const nh = canvas.clientHeight;
    const ndpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const moved = oldTop !== stageTop || oldHeight !== stageHeight;
    if (nw === w && nh === h && !moved && ndpr === dpr) return false;
    if (nw === 0 || nh === 0) return false;

    const sx = nw / (w || 1);
    const sy = nh / (h || 1);
    const stretch =
      count > 0 &&
      oldHeight > 0 === stageHeight > 0 &&
      Math.abs(stageTop - oldTop) < 48 &&
      Math.max(nw / seededW, nh / seededH, seededW / nw, seededH / nh) < 1.2;
    w = nw;
    h = nh;
    dpr = ndpr;
    if (stretch) {
      for (let i = 0; i < count; i++) {
        ax[i] = ax[i]! * sx;
        ay[i] = ay[i]! * sy;
        place(i);
      }
    } else {
      // Hosts by the area that shows, sampled on a coarse lattice.
      let shown = 0;
      for (let k = 0; k < 400; k++) {
        if (open((((k % 20) + 0.5) / 20) * w, ((Math.floor(k / 20) + 0.5) / 20) * h) >= 0.06)
          shown++;
      }
      const area = (w * h * shown) / 400;
      const perHost = clamp(w * AREA_PER_PX, AREA_MIN, AREA_MAX);
      // No room at all (a box too small for the masks to open): no hosts.
      count = area > 0 ? clamp(Math.round(area / perHost), MIN_NODES, MAX_NODES) : 0;
      const spacing = Math.sqrt(area / count || perHost);
      link = spacing * LINK_RATIO;
      drift = spacing * DRIFT;
      seededW = w;
      seededH = h;
      for (const trace of traces) trace.active = false;
      seed(count);
    }
    still.count = 0;

    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    cols = Math.max(1, Math.ceil(w / link));
    rows = Math.max(1, Math.ceil(h / link));
    cellHead = new Int16Array(cols * rows);
    return true;
  }

  // ── Simulation ───────────────────────────────────────────────────────────

  function step(dt: number): void {
    if (releaseAt >= 0 && clock >= releaseAt) {
      releaseAt = -1;
      pointerIn = false;
    }
    cursorAmt += ((pointerIn ? 1 : 0) - cursorAmt) * (1 - Math.exp(-dt / CURSOR_EASE_MS));
    if (cursorAmt < 0.002) cursorAmt = 0;

    const lean = 1 - Math.exp(-dt / PULL_EASE_MS);
    const reach2 = CURSOR_LINK * CURSOR_LINK;
    for (let i = 0; i < count; i++) {
      let tx = 0;
      let ty = 0;
      if (cursorAmt > 0) {
        const dx = cx - (rx[i]! - ox[i]!);
        const dy = cy - (ry[i]! - oy[i]!);
        const d2 = dx * dx + dy * dy;
        if (d2 < reach2) {
          const f = PULL * (1 - Math.sqrt(d2) / CURSOR_LINK) * cursorAmt;
          tx = dx * f;
          ty = dy * f;
        }
      }
      ox[i] = ox[i]! + (tx - ox[i]!) * lean;
      oy[i] = oy[i]! + (ty - oy[i]!) * lean;
      place(i);
    }

    if (clock >= nextTraceAt) {
      for (let k = 0; k < AMBIENT_TRACES; k++) {
        if (traces[k]!.active) continue;
        walk(traces[k]!);
        break;
      }
      nextTraceAt = clock + rand(TRACE_GAP_MIN, TRACE_GAP_MAX);
    }
  }

  /** Neighbour search over the uniform grid: each pair is tested once, O(n) cells. */
  function buildEdges(): void {
    cellHead.fill(NONE);
    for (let i = 0; i < count; i++) {
      const c = cellOf(rx[i]!, ry[i]!);
      cellNext[i] = cellHead[c]!;
      cellHead[c] = i;
    }
    edgeCount = 0;
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const c = gy * cols + gx;
        for (let i = cellHead[c]!; i !== NONE; i = cellNext[i]!) {
          for (let j = cellNext[i]!; j !== NONE; j = cellNext[j]!) join(i, j);
          if (gx + 1 < cols) linkCell(i, c + 1);
          if (gy + 1 < rows) {
            if (gx > 0) linkCell(i, c + cols - 1);
            linkCell(i, c + cols);
            if (gx + 1 < cols) linkCell(i, c + cols + 1);
          }
        }
      }
    }
  }

  function cellOf(x: number, y: number): number {
    const gx = clamp(Math.floor(x / link), 0, cols - 1);
    const gy = clamp(Math.floor(y / link), 0, rows - 1);
    return gy * cols + gx;
  }

  function linkCell(i: number, cell: number): void {
    for (let j = cellHead[cell]!; j !== NONE; j = cellNext[j]!) join(i, j);
  }

  function join(i: number, j: number): void {
    const dx = rx[i]! - rx[j]!;
    const dy = ry[i]! - ry[j]!;
    const d2 = dx * dx + dy * dy;
    if (d2 >= link * link) return;
    const q = Math.sqrt(d2) / link;
    const alpha =
      q < FADE_FROM
        ? EDGE_NEAR + (EDGE_FAR - EDGE_NEAR) * (q / FADE_FROM)
        : EDGE_FAR * (1 - (q - FADE_FROM) / (1 - FADE_FROM));
    const bucket = Math.min(BUCKETS - 1, Math.floor((alpha / EDGE_NEAR) * BUCKETS));
    if (alpha < (EDGE_NEAR / BUCKETS) * 0.5) return;
    edgeA[edgeCount] = i;
    edgeB[edgeCount] = j;
    edgeBucket[edgeCount] = bucket;
    edgeCount++;
  }

  // ── Signal traces ────────────────────────────────────────────────────────

  function buildAdjacency(): void {
    adjStart.fill(0);
    for (let e = 0; e < edgeCount; e++) {
      adjStart[edgeA[e]! + 1]!++;
      adjStart[edgeB[e]! + 1]!++;
    }
    for (let i = 0; i < count; i++) adjStart[i + 1] = adjStart[i + 1]! + adjStart[i]!;
    for (let i = 0; i < count; i++) adjFill[i] = adjStart[i]!;
    for (let e = 0; e < edgeCount; e++) {
      const a = edgeA[e]!;
      const b = edgeB[e]!;
      adj[adjFill[a]!++] = b;
      adj[adjFill[b]!++] = a;
    }
  }

  /**
   * Walks a chain into `trace` and starts its pulse: from the most visible of a few random hosts,
   * or, when a visitor sends it, from origin slot `origin` through the host nearest to it.
   */
  function walk(trace: Trace, origin = NONE): void {
    buildAdjacency();
    for (let attempt = 0; attempt < 8; attempt++) {
      let entry = NONE;
      let best = -Infinity;
      for (let k = 0; k < (origin === NONE ? 5 : count); k++) {
        const i = origin === NONE ? Math.floor(Math.random() * count) : k;
        if (adjStart[i + 1] === adjStart[i]) continue;
        const score =
          origin === NONE
            ? open(rx[i]!, ry[i]!)
            : -Math.hypot(rx[i]! - rx[origin]!, ry[i]! - ry[origin]!);
        if (score > best) {
          best = score;
          entry = i;
        }
      }
      if (entry === NONE) continue;

      visited.fill(0);
      visited[entry] = 1;
      let n = 0;
      if (origin !== NONE) trace.path[n++] = origin;
      trace.path[n++] = entry;
      const hops = MIN_HOPS + Math.floor(Math.random() * (MAX_HOPS - MIN_HOPS + 1));
      let at = entry;
      while (n <= hops) {
        // Random unvisited neighbour (reservoir pick, no allocation) that leads away from the
        // start and stays in view, so the path crosses the field instead of knotting up.
        const from = trace.path[0]!;
        const gone = Math.hypot(rx[at]! - rx[from]!, ry[at]! - ry[from]!);
        let next = NONE;
        let seen = 0;
        for (let k = adjStart[at]!; k < adjStart[at + 1]!; k++) {
          const j = adj[k]!;
          if (visited[j] || open(rx[j]!, ry[j]!) < 0.4) continue;
          // Clear of the edges, so a reticle is never cut off.
          if (rx[j]! < 14 || rx[j]! > w - 14 || ry[j]! < 14) continue;
          if (Math.hypot(rx[j]! - rx[from]!, ry[j]! - ry[from]!) < gone + link * 0.25) continue;
          seen++;
          if (Math.random() * seen < 1) next = j;
        }
        if (next === NONE) break;
        trace.path[n++] = next;
        visited[next] = 1;
        at = next;
      }
      if (n - 1 < MIN_HOPS) continue;

      trace.count = n;
      trace.start = clock;
      trace.arrived = -1;
      trace.hit.fill(-1);
      trace.hit[0] = clock;
      trace.active = true;
      return;
    }
  }

  /** A click or a tap: sends a trace from the pointer, if there are hosts in its reach. */
  function send(): void {
    if (!running || open(cx, cy) < 0.2) return;
    // The visitor's own slot, else whichever is free or furthest along.
    let slot = MAX_TRACES - 1;
    for (let k = 0; k < MAX_TRACES && traces[slot]!.active; k++) {
      if (!traces[k]!.active || traces[k]!.start < traces[slot]!.start) slot = k;
    }
    const origin = MAX_NODES + slot;
    rx[origin] = cx;
    ry[origin] = cy;
    traces[slot]!.active = false;
    walk(traces[slot]!, origin);
  }

  /** Refreshes cumulative distances along the chain (hosts keep drifting); returns length. */
  function lengthOf(t: Trace): number {
    t.at[0] = 0;
    for (let k = 1; k < t.count; k++) {
      const a = t.path[k - 1]!;
      const b = t.path[k]!;
      t.at[k] = t.at[k - 1]! + Math.hypot(rx[b]! - rx[a]!, ry[b]! - ry[a]!);
    }
    return t.at[t.count - 1]!;
  }

  /** Point at distance `s` along the chain → (ptX, ptY). */
  function pointAt(t: Trace, s: number): void {
    let k = 1;
    while (k < t.count - 1 && t.at[k]! < s) k++;
    const a = t.path[k - 1]!;
    const b = t.path[k]!;
    const seg = t.at[k]! - t.at[k - 1]!;
    const f = seg > 0 ? clamp((s - t.at[k - 1]!) / seg, 0, 1) : 0;
    ptX = rx[a]! + (rx[b]! - rx[a]!) * f;
    ptY = ry[a]! + (ry[b]! - ry[a]!) * f;
  }

  /** Adds the chain between distances s0 and s1 to the current path. */
  function traceRange(t: Trace, s0: number, s1: number): void {
    pointAt(t, s0);
    ctx.moveTo(ptX, ptY);
    for (let k = 1; k < t.count; k++) {
      if (t.at[k]! > s0 && t.at[k]! < s1) {
        const n = t.path[k]!;
        ctx.lineTo(rx[n]!, ry[n]!);
      }
    }
    pointAt(t, s1);
    ctx.lineTo(ptX, ptY);
  }

  function drawTrace(t: Trace): void {
    const length = lengthOf(t);
    const s = (clock - t.start) * PULSE_SPEED;
    if (t.arrived < 0) {
      for (let k = 1; k < t.count; k++) if (t.hit[k]! < 0 && s >= t.at[k]!) t.hit[k] = clock;
      if (s >= length) t.arrived = clock;
    }
    const since = t.arrived < 0 ? 0 : clock - t.arrived;
    if (t.arrived >= 0 && since > GLOW_MS) {
      t.active = false;
      return;
    }
    const glow = t.arrived < 0 ? 0 : 1 - since / GLOW_MS;

    ctx.strokeStyle = colors.accent;
    ctx.fillStyle = colors.accent;

    // Path so far (faint while travelling), then the whole chain glowing and fading.
    ctx.lineWidth = 1;
    ctx.globalAlpha = t.arrived < 0 ? 0.22 : 0.6 * glow * glow;
    ctx.beginPath();
    traceRange(t, 0, Math.min(s, length));
    ctx.stroke();

    // Pulse: a tail brightening toward the head, drained into the target after arrival.
    const head = Math.min(s, length);
    const tailStart = s - TAIL;
    if (tailStart < length) {
      ctx.lineWidth = 1.5;
      const slice = TAIL / TAIL_SLICES;
      for (let k = 0; k < TAIL_SLICES; k++) {
        const s0 = Math.max(0, tailStart + k * slice);
        const s1 = Math.min(head, tailStart + (k + 1) * slice);
        if (s1 <= s0) continue;
        const f = (k + 1) / TAIL_SLICES;
        ctx.globalAlpha = f * f * 0.95;
        ctx.beginPath();
        traceRange(t, s0, s1);
        ctx.stroke();
      }
      if (t.arrived < 0) {
        pointAt(t, head);
        ctx.globalAlpha = 0.16;
        ctx.beginPath();
        ctx.arc(ptX, ptY, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(ptX, ptY, 1.75, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Hosts light up as the pulse reaches them.
    for (let k = 0; k < t.count; k++) {
      const hit = t.hit[k]!;
      if (hit < 0) continue;
      const age = clock - hit;
      const lit = k === t.count - 1 ? glow : Math.max(0, 1 - age / FLASH_MS);
      if (lit <= 0) continue;
      const n = t.path[k]!;
      ctx.globalAlpha = lit;
      ctx.fillRect(rx[n]! - 1.5, ry[n]! - 1.5, 3, 3);
    }

    // Target lock-on: corner brackets close in, then fade with the glow.
    if (t.arrived >= 0) {
      const n = t.path[t.count - 1]!;
      ctx.globalAlpha = glow;
      brackets(rx[n]!, ry[n]!, 7 + 6 * (1 - easeOut(Math.min(1, since / LOCK_MS))), 3.5);
    }
  }

  /** The lock-on reticle: four corner brackets, `half` px out from the centre. */
  function brackets(x: number, y: number, half: number, arm: number): void {
    ctx.lineWidth = 1;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    for (let k = 0; k < 4; k++) {
      const sx = k % 2 ? 1 : -1;
      const sy = k < 2 ? -1 : 1;
      ctx.moveTo(x + sx * half, y + sy * (half - arm));
      ctx.lineTo(x + sx * half, y + sy * half);
      ctx.lineTo(x + sx * (half - arm), y + sy * half);
    }
    ctx.stroke();
    ctx.lineCap = 'round';
  }

  /** The still frame's finished trace: the chain in the accent and its locked target. */
  function drawStill(): void {
    if (still.count === 0) walk(still);
    if (still.count === 0) return;
    ctx.strokeStyle = colors.accent;
    ctx.fillStyle = colors.accent;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    traceRange(still, 0, lengthOf(still));
    ctx.stroke();
    ctx.globalAlpha = 1;
    for (let k = 0; k < still.count; k++) {
      const n = still.path[k]!;
      ctx.fillRect(rx[n]! - 2, ry[n]! - 2, 4, 4);
    }
    const n = still.path[still.count - 1]!;
    brackets(rx[n]!, ry[n]!, 8, 4);
  }

  // ── Rendering ────────────────────────────────────────────────────────────

  function draw(live: boolean): void {
    ctx.clearRect(0, 0, w, h);
    buildEdges();

    // Edges: one path per alpha bucket.
    ctx.lineWidth = 1;
    ctx.strokeStyle = colors.edge;
    for (let b = 0; b < BUCKETS; b++) {
      let any = false;
      ctx.beginPath();
      for (let e = 0; e < edgeCount; e++) {
        if (edgeBucket[e] !== b) continue;
        const i = edgeA[e]!;
        const j = edgeB[e]!;
        ctx.moveTo(rx[i]!, ry[i]!);
        ctx.lineTo(rx[j]!, ry[j]!);
        any = true;
      }
      if (!any) continue;
      ctx.globalAlpha = bucketAlpha[b]!;
      ctx.stroke();
    }

    // The pointer as a node: accent links to hosts in reach, bucketed by proximity.
    if (live && cursorAmt > 0) {
      cursorCount = 0;
      const reach2 = CURSOR_LINK * CURSOR_LINK;
      for (let i = 0; i < count; i++) {
        const dx = rx[i]! - cx;
        const dy = ry[i]! - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 >= reach2) continue;
        const q = 1 - Math.sqrt(d2) / CURSOR_LINK;
        cursorNode[cursorCount] = i;
        cursorBucket[cursorCount] = Math.min(CURSOR_BUCKETS - 1, Math.floor(q * CURSOR_BUCKETS));
        cursorCount++;
      }
      ctx.strokeStyle = colors.accent;
      for (let b = 0; b < CURSOR_BUCKETS; b++) {
        let any = false;
        ctx.beginPath();
        for (let k = 0; k < cursorCount; k++) {
          if (cursorBucket[k] !== b) continue;
          const i = cursorNode[k]!;
          ctx.moveTo(cx, cy);
          ctx.lineTo(rx[i]!, ry[i]!);
          any = true;
        }
        if (!any) continue;
        ctx.globalAlpha = presence.cursor * ((b + 1) / CURSOR_BUCKETS) * cursorAmt;
        ctx.stroke();
      }
      if (touching && open(cx, cy) > 0.2) {
        const lock = easeOut(Math.min(1, (clock - touchedAt) / LOCK_MS));
        ctx.globalAlpha = cursorAmt;
        brackets(cx, cy, TOUCH_RETICLE + 10 * (1 - lock), 9);
      }
    }

    // Hosts: points, plus hollow squares for the "asset" hosts.
    const size = presence.node;
    const half = size / 2;
    ctx.fillStyle = colors.node;
    ctx.globalAlpha = 1;
    ctx.beginPath();
    for (let i = 0; i < count; i++)
      if (!asset[i]) ctx.rect(rx[i]! - half, ry[i]! - half, size, size);
    ctx.fill();
    ctx.strokeStyle = colors.node;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < count; i++) if (asset[i]) ctx.rect(rx[i]! - 3, ry[i]! - 3, 6, 6);
    ctx.stroke();

    if (live) for (let k = 0; k < MAX_TRACES; k++) if (traces[k]!.active) drawTrace(traces[k]!);
    if (!live && !motionAllowed()) drawStill();
    ctx.globalAlpha = 1;
  }

  // ── Loop control ─────────────────────────────────────────────────────────

  function frame(now: number): void {
    raf = requestAnimationFrame(frame);
    if (now + FRAME_SLACK_MS < nextDraw) return;
    nextDraw = Math.max(nextDraw + FRAME_MS, now);
    const dt = Math.min(now - lastNow, MAX_STEP_MS);
    lastNow = now;
    clock += dt;
    step(dt);
    draw(true);
  }

  /** Runs the loop only while on screen, visible and allowed; otherwise one static frame. */
  function update(): void {
    const run = onScreen && !document.hidden && motionAllowed();
    if (run === running) return;
    const first = running === null;
    running = run;
    // Either way a frame is on the canvas when this returns: the current live frame (the loop
    // continues from the next animation frame) or the static one.
    if (run) {
      draw(true);
      lastNow = performance.now();
      nextDraw = lastNow + FRAME_MS;
      raf = requestAnimationFrame(frame);
    } else {
      cancelAnimationFrame(raf);
      raf = 0;
      draw(false);
    }
    canvas.dataset.state = run ? 'running' : 'static';
    // Fade in once the first frame (static or live) is on the canvas.
    if (first) canvas.classList.add('is-ready');
  }

  // Setup only; the first frame is drawn when the IntersectionObserver first reports (its own
  // task), keeping this one short.
  readColors();
  resize();

  // On screen = the canvas itself (on phones only the hero's stage), parallax included.
  new IntersectionObserver((entries) => {
    // Several records can arrive in one batch; the latest is the current state.
    onScreen = entries[entries.length - 1]?.isIntersecting ?? false;
    update();
  }).observe(canvas);
  document.addEventListener('visibilitychange', update);
  onMotionChange(update);

  let resizeTimer = 0;
  const boxes = new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      if (resize() && running === false) draw(false);
    }, RESIZE_DEBOUNCE_MS);
  });
  // The hero, not just the canvas: the text above the stage can push it down without resizing it.
  for (const el of [canvas, surface, stage]) if (el) boxes.observe(el);

  const recolor = () => {
    readColors();
    if (running === false) draw(false);
  };
  new MutationObserver(recolor).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-scheme'],
  });
  systemDark.addEventListener('change', recolor);

  /** Puts the pointer node at a client point: measured here, not per frame, as painted. */
  function pointAtClient(x: number, y: number): void {
    const r = canvas.getBoundingClientRect();
    cx = ((x - r.left) * w) / (r.width || 1);
    cy = ((y - r.top) * h) / (r.height || 1);
    pointerIn = true;
    releaseAt = -1;
  }
  const onControl = (event: Event) => (event.target as Element).closest('a, button') !== null;
  const listen = <K extends keyof HTMLElementEventMap>(
    type: K,
    handler: (event: HTMLElementEventMap[K]) => void,
  ) => surface.addEventListener(type, handler, { passive: true });

  listen('pointermove', (event) => {
    if (event.pointerType === 'touch') return;
    touching = false;
    pointAtClient(event.clientX, event.clientY);
  });
  listen('pointerdown', (event) => {
    if (event.pointerType === 'touch' || event.button !== 0 || onControl(event)) return;
    pointAtClient(event.clientX, event.clientY);
    send();
  });
  listen('pointerleave', (event) => {
    if (event.pointerType !== 'touch') pointerIn = false;
  });

  // Touch events, not pointer events: those stop (pointercancel) once the browser takes the
  // gesture for a scroll, while these keep following the finger. All passive: they only watch.
  let tapX = 0;
  let tapY = 0;
  let tapAt = -Infinity; // −∞: not a tap (it started on a control, or a second finger joined)
  listen('touchstart', (event) => {
    const touch = event.touches[0]!;
    tapAt = event.touches.length > 1 || onControl(event) ? -Infinity : event.timeStamp;
    tapX = touch.clientX;
    tapY = touch.clientY;
    touching = true;
    touchedAt = clock;
    pointAtClient(tapX, tapY);
  });
  listen('touchmove', (event) => {
    const touch = event.touches[0]!;
    if (Math.hypot(touch.clientX - tapX, touch.clientY - tapY) > TAP_SLOP) tapAt = -Infinity;
    pointAtClient(touch.clientX, touch.clientY);
  });
  listen('touchend', (event) => {
    if (event.touches.length > 0) return;
    releaseAt = clock + TOUCH_HOLD_MS;
    if (event.timeStamp - tapAt < TAP_MS) send();
  });
  listen('touchcancel', () => (releaseAt = clock));
}
