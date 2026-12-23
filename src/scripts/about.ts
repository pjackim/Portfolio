/**
 * The home page's About section extras, fetched by the motion layer after load + idle (one
 * request for both): the timeline's constellation and the capabilities panel's lock-on and
 * hover intent. Both sections work without it.
 */
import { createTimeline } from './about-timeline';
import { wireCapabilities } from './capabilities';

// The home page has two: its section's, and the phone panels' (only one is ever laid out).
document
  .querySelectorAll<HTMLElement>('[data-timeline], [data-timeline-phone]')
  .forEach(createTimeline);

const capabilities = document.querySelector<HTMLElement>('[data-caps]');
if (capabilities) wireCapabilities(capabilities);
