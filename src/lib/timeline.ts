/**
 * Geometry of the About timeline (AboutTimeline.astro, Portfolio.dc.html): stops zig-zag down a
 * constellation. From 40rem they alternate sides of the centre; on phones the same zig-zag runs in
 * a band beside the text. Each stop's node sits at a slightly jittered horizontal position, so the
 * path through them reads hand-placed rather than ruled. The component writes these as per-entry
 * CSS variables; the canvas (src/scripts/about-timeline.ts) reads the laid-out node markers back,
 * so the numbers live only here.
 */

/** Node y of the first stop, the step between stops, and the room left under the last (px). */
export const TIMELINE_TOP = 36;
export const TIMELINE_STEP = 96;
export const TIMELINE_FOOT = 170;
/** Tablets (40 to 62.5rem): narrower columns wrap to more lines, so the stops step further. */
export const TIMELINE_STEP_MID = 124;
export const TIMELINE_FOOT_MID = 190;

/** Node x of stop `i`, as a percentage of the timeline's width: left of centre, then right. */
export const timelineX = (i: number): number => (i % 2 ? 62 + ((i * 37) % 5) : 38 - ((i * 29) % 5));

/** Phones: node x of stop `i` as a share (0 to 1) of the band beside the text, same zig-zag. */
export const timelineBandX = (i: number): number => (timelineX(i) - 34) / 32;

/** Node y of stop `i`, in px from the timeline's top. */
export const timelineY = (i: number, step = TIMELINE_STEP): number => TIMELINE_TOP + i * step;

/** Height of a two-sided timeline with `count` stops, in px. */
export const timelineHeight = (count: number, step = TIMELINE_STEP, foot = TIMELINE_FOOT): number =>
  timelineY(count - 1, step) + foot;
