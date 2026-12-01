import { formatSpeed } from '../core/format';
import { createUploadList, type UploadItem, type UploadList, type UploadListOptions } from '../core/list';
import type { DrawableImage, UploadState } from '../core/types';
import { createBarRenderer, type BarRenderer } from '../render/bar';
import { createDitherRenderer, type DitherRenderer } from '../render/dither';
import { trackVisibility, watchTheme } from '../render/util';
import { bindDropzone } from './dropzone';
import { sameEffect, type EffectOptions } from './effect';
import { deriveHint, labelsEn, type Labels } from './labels';
import { createReveal, type Reveal, type RevealFrame } from './reveal';
import { injectStyles } from './styles';

export interface GalleryOptions extends Partial<UploadListOptions> {
  /** Reuse an existing upload list instead of creating one. */
  list?: UploadList;
  labels?: Partial<Labels>;
  /** Dither effect for each tile (`halo` is not used in the gallery). */
  effect?: Omit<EffectOptions, 'halo'>;
  /** Empty drop zone aspect ratio, e.g. 16/10 or "4 / 3". */
  aspectRatio?: number | string;
  /** Smallest tile width (CSS length). Default "132px". */
  tileSize?: string;
  /** Tile aspect ratio. Default 1 (square). */
  tileAspectRatio?: number | string;
  reducedMotion?: boolean | 'auto';
  disabled?: boolean;
  className?: string;
  /** See MountOptions.cssLayer. Default "components". */
  cssLayer?: string | false;
}

export interface MountedGallery {
  list: UploadList;
  element: HTMLElement;
  open(): void;
  update(options: Partial<GalleryOptions>): void;
  destroy(): void;
}

export type TilePhase = 'queued' | 'uploading' | 'done' | 'error' | 'rejected' | 'leaving';

const ICON_UPLOAD =
  '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 10.5V2.5M8 2.5 5 5.5M8 2.5l3 3M3 9.5v2.5a1.5 1.5 0 0 0 1.5 1.5h7A1.5 1.5 0 0 0 13 12V9.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICON_PLUS =
  '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
const ICON_X =
  '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 1.5l7 7m0-7l-7 7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
const ICON_CHECK =
  '<svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.5l2.2 2.2L9.5 3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}

export function tilePhase(s: UploadState, f: RevealFrame): TilePhase {
  if (f.leaving || !s.file) return 'leaving';
  if (s.status === 'error') return s.retryable ? 'error' : 'rejected';
  if (s.status === 'success') return f.progress >= 0.999 ? 'done' : 'uploading';
  if (s.status === 'uploading') return 'uploading';
  return 'queued';
}

interface Ctx {
  list: UploadList;
  labels: () => Labels;
  effect: () => Omit<EffectOptions, 'halo'>;
  reducedMotion: () => boolean | 'auto' | undefined;
  colors: () => { ink: string; paper: string };
}

interface Tile {
  item: UploadItem;
  el: HTMLElement;
  resize(): void;
  applyColors(): void;
  rebuild(): void;
  sync(): void;
  destroy(): void;
}

function createTile(item: UploadItem, ctx: Ctx): Tile {
  const { uploader } = item;
  const root = el('div', 'du-tile');
  const preview = el('canvas', 'du-tile-preview');
  const noprev = el('div', 'du-tile-noprev');
  const check = el('div', 'du-tile-check', ICON_CHECK);
  const label = el('div', 'du-tile-label');
  const msg = el('div', 'du-tile-msg');
  const msgText = el('span');
  const retry = el('button', 'du-retry');
  retry.type = 'button';
  msg.append(msgText, retry);
  const removeBtn = el('button', 'du-tile-remove', ICON_X);
  removeBtn.type = 'button';
  const barCanvas = el('canvas', 'du-tile-bar');
  root.append(preview, noprev, check, label, msg, barCanvas, removeBtn);
  root.title = item.file.name;

  const reveal: Reveal = createReveal(uploader, {
    minDuration: ctx.effect().minDuration,
    removeDuration: ctx.effect().removeDuration,
    reducedMotion: ctx.reducedMotion(),
  });

  let dither!: DitherRenderer;
  let bar!: BarRenderer;
  let shown: DrawableImage | null = null;
  const build = () => {
    const c = ctx.colors();
    const e = ctx.effect();
    dither = createDitherRenderer(preview, { ...e, ink: e.ink ?? c.ink, paper: e.paper ?? c.paper });
    bar = createBarRenderer(barCanvas, { ink: c.ink, ...e.bar });
    shown = null;
  };
  build();

  const draw = (f: RevealFrame) => {
    if (!visibility.visible()) return; // off-screen: catch up when it scrolls into view
    if (f.image !== shown) {
      shown = f.image;
      dither.setImage(f.image, f.seed);
    }
    dither.render(f.progress);
    bar.render(f.progress);
  };
  const visibility = trackVisibility(root, () => draw(reveal.get()));

  let removing = false;
  const sync = () => {
    const s = uploader.getState();
    const f = reveal.get();
    const L = ctx.labels();
    const phase = tilePhase(s, f);
    root.dataset.phase = phase;
    root.dataset.preview = s.image || f.leaving ? 'image' : s.preview === 'unavailable' ? 'none' : 'pending';
    noprev.textContent = L.previewUnavailable;
    label.textContent = L.queued;
    msgText.textContent = s.error ? L.error(s.error) : '';
    retry.textContent = L.retry;
    const action = phase === 'uploading' || phase === 'queued' ? L.cancel : L.remove;
    removeBtn.setAttribute('aria-label', `${action}: ${item.file.name}`);
    removeBtn.title = action;
    // The dissolve after remove has finished: now drop it from the list.
    if (removing && !f.leaving) ctx.list.remove(item.id);
  };

  const unsubscribeReveal = reveal.subscribe((f) => {
    draw(f);
    sync();
  });
  const unsubscribe = uploader.subscribe(sync);

  const onRemove = () => {
    const f = reveal.get();
    if (f.image && f.progress > 0 && !removing) {
      removing = true; // play the dissolve first; sync() removes it when done
      uploader.remove();
    } else ctx.list.remove(item.id);
  };
  const onRetry = () => ctx.list.retry(item.id);
  removeBtn.addEventListener('click', onRemove);
  retry.addEventListener('click', onRetry);

  sync();
  return {
    item,
    el: root,
    resize() {
      dither.resize();
      bar.resize();
      draw(reveal.get());
    },
    applyColors() {
      const c = ctx.colors();
      const e = ctx.effect();
      dither.setColors(e.ink ?? c.ink, e.paper ?? c.paper);
      bar.setInk(c.ink);
      draw(reveal.get());
    },
    rebuild() {
      dither.destroy();
      build();
      const e = ctx.effect();
      reveal.setOptions({ minDuration: e.minDuration, removeDuration: e.removeDuration, reducedMotion: ctx.reducedMotion() });
      draw(reveal.get());
    },
    sync,
    destroy() {
      unsubscribeReveal();
      unsubscribe();
      visibility.disconnect();
      reveal.destroy();
      dither.destroy();
      removeBtn.removeEventListener('click', onRemove);
      retry.removeEventListener('click', onRetry);
      root.remove();
    },
  };
}

/**
 * Render a multi-file gallery uploader into `container`: drop several images, each tile dithers in
 * as its own upload progresses. Uploads run a few at a time (see `concurrency`).
 */
export function mountGallery(container: HTMLElement, options: GalleryOptions): MountedGallery {
  let opts: GalleryOptions = { ...options };
  const ownList = !opts.list;
  if (!opts.list && !opts.transport) throw new Error('dither-upload: `transport` is required');
  const list = opts.list ?? createUploadList(opts as UploadListOptions);

  let labels: Labels = { ...labelsEn, ...opts.labels };
  let effect: Omit<EffectOptions, 'halo'> = opts.effect ?? {};

  // ---------- DOM ----------
  const root = el('div', `du du-gallery ${opts.className ?? ''}`.trim());
  const empty = el('div', 'du-empty');
  empty.tabIndex = 0;
  empty.setAttribute('role', 'button');
  const icon = el('div', 'du-icon', ICON_UPLOAD);
  const title = el('div', 'du-title');
  const hint = el('div', 'du-hint');
  const or = el('span');
  const browse = el('span', 'du-browse');
  const hintText = el('span', 'du-hint-text');
  hint.append(or, ' ', browse, ' · ', hintText);
  empty.append(icon, title, hint);

  const grid = el('div', 'du-grid');
  const add = el('button', 'du-add');
  add.type = 'button';
  const addIcon = el('span', '', ICON_PLUS);
  const addText = el('span');
  add.append(addIcon, addText);
  grid.append(add);

  const footer = el('div', 'du-footer');
  const footerText = el('div', 'du-footer-text');
  const retryAll = el('button', 'du-retry');
  retryAll.type = 'button';
  const clearBtn = el('button', 'du-retry');
  clearBtn.type = 'button';
  footer.append(footerText, retryAll, clearBtn);

  const live = el('div', 'du-sr');
  live.setAttribute('aria-live', 'polite');
  const input = el('input', 'du-input');
  input.type = 'file';
  root.append(empty, grid, footer, live, input);
  container.append(root);
  injectStyles(root, opts.cssLayer);

  const colors = () => {
    const cs = getComputedStyle(root);
    return { ink: cs.getPropertyValue('--_ink').trim(), paper: cs.getPropertyValue('--_paper').trim() };
  };
  const ctx: Ctx = { list, labels: () => labels, effect: () => effect, reducedMotion: () => opts.reducedMotion, colors };

  // ---------- tiles ----------
  const tiles = new Map<string, Tile>();
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver((entries) => {
    for (const entry of entries) {
      const id = (entry.target as HTMLElement).dataset.id;
      if (id) tiles.get(id)?.resize();
    }
  }) : null;

  function reconcile() {
    const { items } = list.getState();
    const ids = new Set(items.map((i) => i.id));
    for (const [id, tile] of tiles) {
      if (!ids.has(id)) {
        ro?.unobserve(tile.el);
        tile.destroy();
        tiles.delete(id);
      }
    }
    let prev: Element | null = null;
    for (const item of items) {
      let tile = tiles.get(item.id);
      const isNew = !tile;
      if (!tile) {
        tile = createTile(item, ctx);
        tile.el.dataset.id = item.id;
        tiles.set(item.id, tile);
      }
      // Insert/move only when out of place, so canvases aren't needlessly re-attached.
      const want: Element | null = prev ? prev.nextElementSibling : grid.firstElementChild;
      if (want !== tile.el) grid.insertBefore(tile.el, want);
      // New tiles get sized by the ResizeObserver's first callback.
      if (isNew) ro ? ro.observe(tile.el) : tile.resize();
      prev = tile.el;
    }
    grid.append(add); // keep "add more" last
  }

  let lastLive = '';
  let lastItems: readonly UploadItem[] | null = null;
  function sync() {
    const s = list.getState();
    if (s.items !== lastItems) {
      lastItems = s.items;
      reconcile();
    }
    const has = s.items.length > 0;
    root.toggleAttribute('data-empty', !has);
    root.toggleAttribute('data-dragging', s.dragging);
    root.toggleAttribute('data-disabled', !!opts.disabled);
    root.dataset.status = s.status;

    title.textContent = s.dragging ? labels.dragTitle : labels.idleTitleMultiple;
    or.textContent = labels.or;
    browse.textContent = labels.browse;
    const max = opts.maxFiles ?? list.getOptions().maxFiles;
    const baseHint = labels.hint ?? deriveHint(opts.accept ?? list.getOptions().accept, opts.maxSize ?? list.getOptions().maxSize, labels.or);
    hintText.textContent = s.error && !has ? labels.error(s.error) : max ? `${baseHint} · ${labels.maxFiles(max)}` : baseHint;
    empty.setAttribute('aria-label', `${labels.idleTitleMultiple}. ${hintText.textContent}`);
    addText.textContent = labels.addMore;
    add.hidden = s.remaining <= 0;

    const counted = s.counts.success + s.counts.uploading + s.counts.queued + s.counts.error;
    const speed = s.counts.uploading && s.speed > 0 ? ` · ${formatSpeed(s.speed)}` : '';
    footerText.toggleAttribute('data-error', !!s.error);
    footerText.textContent = s.error ? labels.error(s.error) : counted ? `${labels.summary(s.counts.success, counted)}${speed}` : '';
    retryAll.textContent = labels.retryAll;
    retryAll.hidden = s.counts.error === 0;
    clearBtn.textContent = labels.clear;
    clearBtn.hidden = !has;

    const announce = s.status === 'success' || s.status === 'error' ? labels.summary(s.counts.success, counted) : s.error ? labels.error(s.error) : '';
    if (announce !== lastLive) live.textContent = lastLive = announce;
  }

  const unsubscribe = list.subscribe(sync);

  // ---------- input ----------
  const dropzone = bindDropzone(root, list, { disabled: opts.disabled, clickTarget: null, input });
  const onOpenKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      dropzone.open();
    }
  };
  const onOpen = () => dropzone.open();
  const onRetryAll = () => list.retryAll();
  const onClear = () => list.clear();
  empty.addEventListener('click', onOpen);
  empty.addEventListener('keydown', onOpenKey);
  add.addEventListener('click', onOpen);
  retryAll.addEventListener('click', onRetryAll);
  clearBtn.addEventListener('click', onClear);

  const unwatchTheme = watchTheme(() => tiles.forEach((t) => t.applyColors()));

  const applyLayout = () => {
    if (opts.aspectRatio != null) root.style.setProperty('--du-aspect', String(opts.aspectRatio));
    if (opts.tileSize != null) root.style.setProperty('--du-tile', opts.tileSize);
    if (opts.tileAspectRatio != null) root.style.setProperty('--du-tile-aspect', String(opts.tileAspectRatio));
  };
  applyLayout();
  sync();

  return {
    list,
    element: root,
    open: dropzone.open,
    update(patch) {
      opts = { ...opts, ...patch };
      if (patch.labels) labels = { ...labelsEn, ...opts.labels };
      const {
        list: _l, labels: _lb, effect: _e, aspectRatio: _a, tileSize: _t, tileAspectRatio: _ta,
        reducedMotion: _r, disabled: _d, className: _c, cssLayer: _css,
        ...rest
      } = patch;
      if (Object.keys(rest).length) list.setOptions(rest);
      if (patch.className != null) root.className = `du du-gallery ${patch.className}`.trim();
      if ('disabled' in patch) dropzone.update({ disabled: patch.disabled });
      if (patch.effect !== undefined && !sameEffect(effect, patch.effect ?? {})) {
        effect = patch.effect ?? {};
        tiles.forEach((t) => t.rebuild());
      }
      applyLayout();
      tiles.forEach((t) => {
        t.applyColors();
        t.sync();
      });
      sync();
    },
    destroy() {
      unwatchTheme();
      unsubscribe();
      dropzone.destroy();
      ro?.disconnect();
      empty.removeEventListener('click', onOpen);
      empty.removeEventListener('keydown', onOpenKey);
      add.removeEventListener('click', onOpen);
      retryAll.removeEventListener('click', onRetryAll);
      clearBtn.removeEventListener('click', onClear);
      tiles.forEach((t) => t.destroy());
      tiles.clear();
      if (ownList) list.destroy();
      root.remove();
    },
  };
}
