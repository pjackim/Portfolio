/**
 * Figure lightbox (interactions spec §4; markup in Lightbox.astro). Every figure image
 * with a large rendition — the figures MediaFigure gives a "Full size" link — opens the dialog:
 * a click on the image, or on the link (Enter included). A modified click on the link (new tab,
 * new window) still just opens the image; without JS the link always does. So does every video
 * (an autoplay loop or a click-to-play one, never a YouTube player): its "Full size" link, or a
 * click on the picture — the Pause / Play chip is a button of its own, outside the <video> — opens
 * a copy of it with the native controls, playing, and the page's own copy pauses meanwhile.
 *
 * Open: the dialog shows the thumbnail's own (already decoded) image at once, sized to the large
 * rendition's box, and swaps the large rendition in once it has decoded — same box, so nothing
 * moves. While motion is allowed that happens inside a same-document view transition: the
 * thumbnail and the dialog image share one name (`lightbox-image`, through CSSOM, for the
 * duration only), so the picture morphs out of the page and back into it on close. `vt-lightbox`
 * on <html> keeps anything else from being captured on its own meanwhile.
 *
 * Zoom: a wide screenshot fitted to a phone is no larger than it was on the page, so when the
 * rendition has clearly more to show than the screen fits, a tap on the image (or the Zoom chip)
 * grows it around the tapped point, and the stage scrolls to pan. Another tap fits it again.
 *
 * Its stylesheet (src/styles/lightbox.css) comes with this script, not with the page, and the
 * figures are wired only once it has loaded — so the dialog is never seen unstyled.
 *
 * Close: the close button, Esc, or a click on the empty stage or backdrop. Focus goes to the close
 * button on open and back to the figure's link on close (the image itself isn't focusable), or to
 * the chip of a video that a click on its picture opened, and <html> is scroll-locked
 * (`lightbox-open`) while it's open.
 */
import { pad2 } from '../lib/format';
import stylesheet from '../styles/lightbox.css?url';
import { motionAllowed, startTransition } from './motion';

const root = document.documentElement;
const NAME = 'lightbox-image';
const VT_CLASS = 'vt-lightbox';
const LOCK_CLASS = 'lightbox-open';
/** The least a zoom must grow the picture to be offered. */
const MIN_ZOOM = 1.25;

interface Figure {
  figure: HTMLElement;
  /** The "Full size" link, which focus returns to on close. */
  link: HTMLAnchorElement;
  thumb: HTMLImageElement | null;
  /** The figure's in-page video: opens a playing copy, with no morph. */
  video?: HTMLVideoElement;
}

function setName(el: HTMLElement): void {
  el.style.setProperty('view-transition-name', NAME);
}

function clearName(el: HTMLElement): void {
  el.style.removeProperty('view-transition-name');
  if (el.style.length === 0) el.removeAttribute('style');
}

const onScreen = (el: Element): boolean => {
  const box = el.getBoundingClientRect();
  return box.bottom > 0 && box.top < innerHeight && box.width > 0;
};

function wire(dialog: HTMLDialogElement, figures: Figure[]): void {
  const frame = dialog.querySelector<HTMLElement>('[data-lightbox-frame]')!;
  const stage = dialog.querySelector<HTMLElement>('[data-lightbox-stage]');
  const number = dialog.querySelector<HTMLElement>('[data-lightbox-number]');
  const name = dialog.querySelector<HTMLElement>('[data-lightbox-name]');
  const caption = dialog.querySelector<HTMLElement>('[data-lightbox-caption]');
  // The dialog's own "Full size" link comes out of a <template>, into the page only once it has
  // an href (the first time the lightbox opens): an <a> without one isn't a link.
  const fullTemplate = dialog.querySelector<HTMLTemplateElement>('template[data-lightbox-full]');
  const full = fullTemplate?.content.firstElementChild?.cloneNode(true) as HTMLAnchorElement | null;
  const fullName = full?.querySelector<HTMLElement>('[data-lightbox-full-name]');
  const closeButton = dialog.querySelector<HTMLButtonElement>('[data-lightbox-close]');
  const zoomButton = dialog.querySelector<HTMLButtonElement>('[data-lightbox-zoom]');
  const zoomLabel = dialog.querySelector<HTMLElement>('[data-lightbox-zoom-label]');
  const img = document.createElement('img');
  img.decoding = 'async';
  frame.append(img);
  const clip = document.createElement('video');
  clip.controls = true;
  clip.muted = true;
  clip.playsInline = true;
  clip.hidden = true;
  frame.append(clip);
  /** The page's own loop, paused while its copy plays here; resumed on close. */
  let resume: HTMLVideoElement | null = null;

  /** The figure shown, while the dialog is open (or opening). */
  let current: Figure | null = null;
  let closing = false;
  /** Where focus goes on close. */
  let back: HTMLElement | null = null;

  const canMorph = (thumb: HTMLImageElement | null): thumb is HTMLImageElement =>
    thumb !== null &&
    motionAllowed() &&
    typeof document.startViewTransition === 'function' &&
    thumb.complete &&
    thumb.naturalWidth > 0 &&
    onScreen(thumb);

  /** Runs `update` as a view transition with `vt-lightbox` on; `after` once it's over, unless a
      newer transition took over — Esc during the opening morph starts the closing one, which
      owns the names and the class then, and this cleanup would strip the name it needs. */
  const morph = (update: () => void | Promise<void>, after: () => void): boolean =>
    startTransition(VT_CLASS, update, after);

  const fillVideo = (source: HTMLVideoElement) => {
    img.hidden = true;
    delete frame.dataset.mode;
    clip.loop = source.loop;
    frame.style.setProperty('--lb-w', String(source.width || 16));
    frame.style.setProperty('--lb-h', String(source.height || 9));
    clip.hidden = false;
    clip.setAttribute('aria-label', source.getAttribute('aria-label') ?? '');
    clip.poster = source.poster;
    clip.replaceChildren(...[...source.querySelectorAll('source')].map((s) => s.cloneNode(true)));
    clip.load();
    clip.currentTime = source.currentTime;
    if (!source.paused) resume = source;
    source.pause();
    if (motionAllowed()) clip.play().catch(() => {});
  };

  const fill = (item: Figure) => {
    const n = Number(item.figure.dataset.figure) || 0;
    if (number) number.textContent = `Fig. ${pad2(n)}`;
    if (name) name.textContent = `Figure ${n}`;
    if (caption)
      caption.textContent = item.figure.querySelector('.figure__text')?.textContent ?? '';
    if (full) {
      full.href = item.link.href;
      full.hidden = !!item.video;
      if (!full.isConnected) fullTemplate?.replaceWith(full);
    }
    if (fullName) fullName.textContent = ` of figure ${n}`;
    frame.style.setProperty('--lb-w', item.link.dataset.width ?? '16');
    frame.style.setProperty('--lb-h', item.link.dataset.height ?? '10');
    if (item.video || !item.thumb) {
      fillVideo(item.video!);
      return;
    }
    img.hidden = false;
    clip.hidden = true;
    const mode = item.figure.querySelector<HTMLElement>('.figure__frame')?.dataset.mode;
    if (mode) frame.dataset.mode = mode;
    else delete frame.dataset.mode;
    const href = item.link.href;
    img.alt = item.thumb.alt;
    // What's on the page now shows at once; the large rendition follows once decoded.
    img.src = item.thumb.currentSrc || href;
    const large = new Image();
    large.decoding = 'async';
    large.src = href;
    large.decode().then(
      () => {
        if (current === item) img.src = large.src;
      },
      () => {},
    );
  };

  /** Zooms in on (or back out from) a point of the screen, which stays put; the stage's centre by
      default. The growth is a transform from the old box, so the stage clips it. */
  const setZoom = (on: boolean, x?: number, y?: number, animate = motionAllowed()) => {
    if (!stage || on === 'zoomed' in dialog.dataset) return;
    const view = stage.getBoundingClientRect();
    const from = img.getBoundingClientRect();
    const px = x ?? view.left + view.width / 2;
    const py = y ?? view.top + view.height / 2;
    dialog.toggleAttribute('data-zoomed', on);
    if (zoomLabel) zoomLabel.textContent = on ? 'Zoom out' : 'Zoom in';
    if (on) {
      // Panned from the keyboard too: focusable, and named, only while there is something to pan.
      stage.tabIndex = 0;
      stage.setAttribute('role', 'region');
      stage.setAttribute('aria-label', 'Zoomed image');
      const grown = img.getBoundingClientRect();
      stage.scrollLeft = ((px - from.left) / from.width) * grown.width - (px - view.left);
      stage.scrollTop = ((py - from.top) / from.height) * grown.height - (py - view.top);
    } else {
      for (const name of ['tabindex', 'role', 'aria-label']) stage.removeAttribute(name);
    }
    if (!animate) return;
    const to = img.getBoundingClientRect();
    img.animate(
      {
        transformOrigin: ['0 0', '0 0'],
        transform: [
          `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})`,
          'none',
        ],
      },
      { duration: 260, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
    );
  };

  /** Offers the zoom only where it shows more of the picture; back to the fit first. */
  const checkZoom = () => {
    setZoom(false, undefined, undefined, false);
    const fitted = img.hidden ? 0 : img.getBoundingClientRect().width;
    const full = Number(current?.link.dataset.width) || 0;
    const zoomable = fitted > 0 && full > fitted * MIN_ZOOM;
    dialog.toggleAttribute('data-zoomable', zoomable);
    if (zoomButton) zoomButton.hidden = !zoomable;
  };

  const show = () => {
    dialog.showModal();
    root.classList.add(LOCK_CLASS);
    checkZoom();
    closeButton?.focus();
  };

  const open = (item: Figure, from: HTMLElement | null = item.link) => {
    if (dialog.open || current) return;
    current = item;
    back = from;
    closing = false;
    fill(item);
    if (!canMorph(item.thumb)) {
      show();
      return;
    }
    const thumb = item.thumb;
    setName(thumb);
    const started = morph(
      async () => {
        clearName(thumb);
        setName(img);
        show();
        // The new state is captured once this settles: never with a blank image.
        await Promise.race([img.decode().catch(() => {}), new Promise((r) => setTimeout(r, 250))]);
      },
      () => clearName(img),
    );
    if (!started) {
      clearName(thumb);
      show();
    }
  };

  const close = () => {
    const item = current;
    if (!item || !dialog.open || closing) return;
    closing = true;
    // The morph back starts from the fitted picture, inside the stage.
    setZoom(false, undefined, undefined, false);
    if (!canMorph(item.thumb)) {
      dialog.close();
      return;
    }
    const thumb = item.thumb;
    setName(img);
    const started = morph(
      () => {
        clearName(img);
        setName(thumb);
        dialog.close();
      },
      () => clearName(thumb),
    );
    if (!started) {
      clearName(img);
      dialog.close();
    }
  };

  // Every way it closes (ours, or the browser's own close request) ends here.
  dialog.addEventListener('close', () => {
    root.classList.remove(LOCK_CLASS);
    current = null;
    closing = false;
    clip.pause();
    clip.removeAttribute('poster');
    clip.replaceChildren();
    if (resume && mayResume()) resume.play().catch(() => {});
    resume = null;
    back?.focus({ preventScroll: true });
  });

  closeButton?.addEventListener('click', close);
  zoomButton?.addEventListener('click', () => setZoom(!('zoomed' in dialog.dataset)));
  img.addEventListener('click', (event) => {
    if ('zoomable' in dialog.dataset) {
      setZoom(!('zoomed' in dialog.dataset), event.clientX, event.clientY);
    }
  });
  // A turned phone or a resized window fits the picture again.
  let stageWidth = innerWidth;
  addEventListener('resize', () => {
    if (dialog.open && innerWidth !== stageWidth) checkZoom();
    stageWidth = innerWidth;
  });
  // Esc: ours, so it closes with the same morph as the button.
  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    close();
  });
  dialog.addEventListener('cancel', (event) => {
    if (!event.cancelable) return;
    event.preventDefault();
    close();
  });
  // The backdrop, and the empty stage around the picture.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog || event.target === stage) close();
  });

  const mayResume = () => motionAllowed();

  for (const item of figures) {
    item.link.setAttribute('aria-haspopup', 'dialog');
    item.link.addEventListener('click', (event) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      event.preventDefault();
      open(item);
    });
    // A click on the picture: a video's chip is its own button, outside the <video>, and video.ts
    // has taken its native controls away.
    item.thumb?.addEventListener('click', () => open(item));
    item.video?.addEventListener('click', () =>
      open(item, item.figure.querySelector<HTMLElement>('.video-toggle')),
    );
    if (item.video) item.video.dataset.zoomable = '';
    item.figure.dataset.zoomable = '';
  }
}

/** Adds the lightbox's stylesheet to the page; resolves once it has loaded (or failed). */
function loadStyles(): Promise<void> {
  return new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = stylesheet;
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener('error', () => resolve(), { once: true });
    document.head.append(link);
  });
}

const dialog = document.querySelector<HTMLDialogElement>('dialog[data-lightbox]');
if (dialog) {
  const figures: Figure[] = [];
  for (const figure of document.querySelectorAll<HTMLElement>('.figure[data-figure]')) {
    const link = figure.querySelector<HTMLAnchorElement>('a[data-lightbox-trigger]');
    const thumb = figure.querySelector<HTMLImageElement>('.figure__frame img');
    if (link && thumb) figures.push({ figure, link, thumb });
    const video = figure.querySelector<HTMLVideoElement>('[data-video] video');
    const file = figure.querySelector<HTMLAnchorElement>('a[data-lightbox-video]');
    if (video && file) figures.push({ figure, link: file, thumb: null, video });
  }
  // Wired once its styles are in: never an unstyled dialog. Until then the links just link.
  if (figures.length > 0) void loadStyles().then(() => wire(dialog, figures));
}
