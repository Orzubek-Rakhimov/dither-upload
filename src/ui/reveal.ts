import type { DrawableImage, Uploader, UploadState } from '../core/types';
import { seedFromString } from '../render/util';

export interface RevealOptions {
  /** Shortest time (ms) the reveal takes, even if the upload finishes instantly. Default 1400. */
  minDuration?: number;
  /** Duration (ms) of the dissolve when the file is removed. Default 650. */
  removeDuration?: number;
  /** 'auto' follows prefers-reduced-motion. Default 'auto'. */
  reducedMotion?: boolean | 'auto';
}

export interface RevealFrame {
  /** Displayed progress 0..1: eased toward upload progress, never faster than minDuration. */
  progress: number;
  /** True while the removed file's image dissolves out. */
  leaving: boolean;
  /** Image to draw (kept during the dissolve even though the uploader already cleared it). */
  image: DrawableImage | null;
  /** Stable per-file seed, so the glitch pattern is the same on every redraw. */
  seed: number | undefined;
}

export interface Reveal {
  get(): RevealFrame;
  /** Called on every animation frame while something moves, and on every change. */
  subscribe(listener: (frame: RevealFrame) => void): () => void;
  setOptions(options: RevealOptions): void;
  destroy(): void;
}

/**
 * The timing behind the dither effect, independent of any DOM: turns the uploader's raw progress
 * into a smooth displayed progress and handles the remove dissolve. Drive any renderer from it.
 */
export function createReveal(uploader: Uploader, options: RevealOptions = {}): Reveal {
  let opts = { ...options };
  // Start from where the uploader already is, so a preview mounted mid-upload (or remounted)
  // shows the current image instead of waiting for the next state change.
  const s0 = uploader.getState();
  let frame: RevealFrame = {
    progress: s0.status === 'success' ? 1 : s0.status === 'idle' ? 0 : s0.progress,
    leaving: false,
    image: s0.file ? s0.image : null,
    seed: s0.file && s0.image ? seedFromString(s0.file.name + s0.file.size) : undefined,
  };
  const listeners = new Set<(f: RevealFrame) => void>();
  let raf = 0;
  let lastT = 0;

  const reduced = () =>
    opts.reducedMotion === 'auto' || opts.reducedMotion == null
      ? typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
      : opts.reducedMotion;

  const target = (s: UploadState) =>
    frame.leaving ? 0 : s.status === 'success' ? 1 : s.status === 'idle' ? 0 : s.progress;

  const emit = (patch: Partial<RevealFrame>) => {
    frame = { ...frame, ...patch };
    for (const l of [...listeners]) l(frame);
  };

  function tick(t: number) {
    raf = 0;
    const dt = lastT ? Math.min(0.1, (t - lastT) / 1000) : 1 / 60;
    lastT = t;
    const goal = target(uploader.getState());
    let p = frame.progress;
    if (reduced()) p = goal;
    else if (frame.leaving) p = Math.max(0, p - dt / ((opts.removeDuration ?? 650) / 1000));
    else {
      const maxStep = dt / ((opts.minDuration ?? 1400) / 1000);
      const eased = (goal - p) * (1 - Math.exp(-dt / 0.16));
      p += Math.max(-maxStep * 3, Math.min(maxStep, eased));
      if (Math.abs(goal - p) < 0.0005) p = goal;
    }
    if (frame.leaving && p <= 0) emit({ progress: 0, leaving: false, image: null, seed: undefined });
    else emit({ progress: p });

    if (frame.leaving || frame.progress !== target(uploader.getState())) kick();
    else lastT = 0;
  }

  let destroyed = false;
  function kick() {
    if (!raf && !destroyed && typeof requestAnimationFrame !== 'undefined') raf = requestAnimationFrame(tick);
  }

  const unsubscribe = uploader.subscribe((s, prev) => {
    const patch: Partial<RevealFrame> = {};
    if (s.file !== prev.file) {
      if (s.file) {
        // New file: start from nothing. Drop the old image right away, otherwise a file whose
        // preview can't be decoded would reveal the previous picture.
        Object.assign(patch, { progress: 0, leaving: false, image: null, seed: undefined });
      } else if (prev.file && frame.progress > 0 && frame.image) {
        patch.leaving = true; // removed while visible: dissolve
      } else {
        Object.assign(patch, { progress: 0, image: null, seed: undefined });
      }
    }
    const current = 'image' in patch ? patch.image : frame.image;
    if (s.image && s.image !== current) {
      patch.image = s.image;
      patch.seed = s.file ? seedFromString(s.file.name + s.file.size) : undefined;
    }
    emit(patch);
    kick();
  });

  return {
    get: () => frame,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setOptions(o) {
      opts = { ...opts, ...o };
      kick();
    },
    destroy() {
      destroyed = true;
      if (raf && typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(raf);
      raf = 0;
      unsubscribe();
      listeners.clear();
    },
  };
}

const shared = new WeakMap<Uploader, { reveal: Reveal; refs: number }>();

/** The shared reveal for this uploader, if any component currently holds one. */
export function peekReveal(uploader: Uploader): Reveal | undefined {
  return shared.get(uploader)?.reveal;
}

export const IDLE_FRAME: RevealFrame = Object.freeze({ progress: 0, leaving: false, image: null, seed: undefined });

/**
 * One reveal per uploader, shared by every component that draws it (preview + progress bar),
 * so they stay frame-perfectly in sync. Call `release()` when done.
 */
export function acquireReveal(uploader: Uploader): { reveal: Reveal; release: () => void } {
  let entry = shared.get(uploader);
  if (!entry) {
    entry = { reveal: createReveal(uploader), refs: 0 };
    shared.set(uploader, entry);
  }
  entry.refs++;
  const e = entry;
  let released = false;
  return {
    reveal: e.reveal,
    release() {
      if (released) return;
      released = true;
      if (--e.refs === 0) {
        e.reveal.destroy();
        shared.delete(uploader);
      }
    },
  };
}
