import { decodeImage } from './decode';
import type { ImageDecoder, Uploader, UploaderOptions, UploadError, UploadState, UploadStatus } from './types';
import { createUploader } from './uploader';

export interface UploadItem {
  /** Stable id, use as React key. */
  readonly id: string;
  readonly file: File;
  /** This file's own uploader: state, progress, cancel/retry. Pass the item to <DitherPreview uploader={item}>. */
  readonly uploader: Uploader;
}

export interface UploadListOptions
  extends Pick<UploaderOptions, 'transport' | 'accept' | 'maxSize' | 'minSize' | 'validate' | 'decode'> {
  /** Most files the list holds (rejected files don't count). Extra files are ignored with a `too-many-files` error. */
  maxFiles?: number;
  /** Uploads running at once; the rest wait their turn. Default 3. */
  concurrency?: number;
  /** Start uploads as files are added. With false, call start(). Default true. */
  autoUpload?: boolean;
  /**
   * Longest side (px) of decoded previews. Default 1024: plenty for grid tiles and keeps memory
   * flat with many photos. Ignored when you pass your own `decode`.
   */
  previewSize?: number;
  onAdd?: (items: UploadItem[]) => void;
  onProgress?: (state: UploadListState) => void;
  onSuccess?: (response: unknown, item: UploadItem) => void;
  /** `item` is null for list-level errors (too many files). */
  onError?: (error: UploadError, item: UploadItem | null) => void;
  onRemove?: (item: UploadItem) => void;
  /** Every file has finished (uploaded or failed) and nothing is queued. */
  onComplete?: (state: UploadListState) => void;
}

export interface UploadListState {
  items: readonly UploadItem[];
  dragging: boolean;
  /** Overall: 'uploading' while anything is queued or uploading, then 'error' if any failed, else 'success'. */
  status: UploadStatus;
  /** Bytes-weighted progress over files that are not rejected, 0..1. */
  progress: number;
  loaded: number;
  total: number;
  /** Combined bytes/second of running uploads. */
  speed: number;
  counts: { queued: number; uploading: number; success: number; error: number; rejected: number };
  /** Last list-level problem, e.g. too many files. Cleared on the next add/remove. */
  error: UploadError | null;
  /** Files that can still be added (Infinity without maxFiles). */
  remaining: number;
}

export interface UploadList {
  getState(): UploadListState;
  /** Fires on any change, including progress of any file. */
  subscribe(listener: (state: UploadListState) => void): () => void;
  add(input: File | FileList | DataTransfer | File[] | null | undefined): Promise<UploadItem[]>;
  /** Cancel (if uploading) and remove one file. */
  remove(id: string): void;
  /** Retry one failed file (respects concurrency). */
  retry(id: string): void;
  retryAll(): void;
  /** With autoUpload: false, start everything currently queued. */
  start(): void;
  /** Reorder, e.g. after a drag-to-sort. */
  move(fromIndex: number, toIndex: number): void;
  /** Cancel everything and empty the list. */
  clear(): void;
  setDragging(dragging: boolean): void;
  setOptions(patch: Partial<UploadListOptions>): void;
  getOptions(): Readonly<UploadListOptions>;
  destroy(): void;
}

interface Entry extends UploadItem {
  /** Wants to (re)start as soon as a slot is free. */
  armed: boolean;
  unsubscribe: () => void;
}

function toFiles(input: File | FileList | DataTransfer | File[] | null | undefined): File[] {
  if (!input) return [];
  if (typeof File !== 'undefined' && input instanceof File) return [input];
  if (Array.isArray(input)) return input;
  if ('files' in input) return Array.from(input.files ?? []); // DataTransfer
  return Array.from(input as FileList);
}

const isRejected = (s: UploadState) => s.status === 'error' && !s.retryable;

/** Runs at most `n` decodes at once, so dropping 50 photos doesn't decode 50 full-size images together. */
function limit(n: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active >= n) await new Promise<void>((r) => waiting.push(r));
    active++;
    try {
      return await fn();
    } finally {
      active--;
      waiting.shift()?.();
    }
  };
}

let nextId = 0;

/**
 * Headless multi-file uploader: one Uploader per file, a concurrency-limited queue, limits,
 * and combined progress. Build any UI on top; each item works with the single-file components.
 */
export function createUploadList(initial: UploadListOptions): UploadList {
  let options: UploadListOptions = { ...initial };
  let entries: Entry[] = [];
  let items: readonly UploadItem[] = [];
  let dragging = false;
  let listError: UploadError | null = null;
  const listeners = new Set<(s: UploadListState) => void>();
  const decodeSlot = limit(2);
  let state: UploadListState = compute();
  let wasBusy = false;
  let destroyed = false;

  function compute(): UploadListState {
    const counts = { queued: 0, uploading: 0, success: 0, error: 0, rejected: 0 };
    let loaded = 0;
    let total = 0;
    let speed = 0;
    for (const e of entries) {
      const s = e.uploader.getState();
      if (!s.file) continue; // being removed
      if (isRejected(s)) {
        counts.rejected++;
        continue;
      }
      const size = s.total || s.file.size;
      total += size;
      if (s.status === 'success') {
        counts.success++;
        loaded += size;
      } else if (s.status === 'uploading') {
        counts.uploading++;
        loaded += Math.min(size, s.loaded);
        speed += s.speed;
      } else if (s.status === 'error') counts.error++;
      else counts.queued++;
    }
    const busy = counts.queued + counts.uploading > 0;
    const status: UploadStatus = busy ? 'uploading' : counts.error ? 'error' : counts.success ? 'success' : 'idle';
    const active = entries.length - counts.rejected;
    return {
      items,
      dragging,
      status,
      progress: total ? loaded / total : 0,
      loaded,
      total,
      speed,
      counts,
      error: listError,
      remaining: options.maxFiles != null ? Math.max(0, options.maxFiles - active) : Infinity,
    };
  }

  function emit() {
    if (destroyed) return;
    state = compute();
    for (const l of [...listeners]) l(state);
    options.onProgress?.(state);
    const busy = state.status === 'uploading';
    if (wasBusy && !busy && state.items.length) options.onComplete?.(state);
    wasBusy = busy;
  }

  // Public item objects stay the same reference across updates (for React.memo / keys).
  const publicItems = new WeakMap<Entry, UploadItem>();
  function setItems() {
    items = entries.map(publicItem);
  }
  function publicItem(e: Entry): UploadItem {
    let p = publicItems.get(e);
    if (!p) {
      p = Object.freeze({ id: e.id, file: e.file, uploader: e.uploader });
      publicItems.set(e, p);
    }
    return p;
  }

  /** Start armed items while slots are free. */
  function pump() {
    const max = Math.max(1, options.concurrency ?? 3);
    let running = entries.filter((e) => e.uploader.getState().status === 'uploading').length;
    for (const e of entries) {
      if (running >= max) break;
      if (!e.armed) continue;
      const s = e.uploader.getState();
      if (!s.file || s.status === 'uploading' || s.status === 'success' || isRejected(s)) {
        e.armed = false;
        continue;
      }
      e.armed = false;
      running++;
      void e.uploader.start();
    }
  }

  const decodeFor = (): ImageDecoder => {
    const custom = options.decode;
    return (file) => decodeSlot(() => (custom ? custom(file) : decodeImage(file, { maxDimension: options.previewSize ?? 1024 })));
  };

  function makeEntry(file: File): Entry {
    const id = `du${++nextId}`;
    let entry!: Entry;
    const uploader = createUploader({
      transport: (f, ctx) => options.transport(f, ctx),
      accept: options.accept,
      maxSize: options.maxSize,
      minSize: options.minSize,
      validate: options.validate,
      decode: decodeFor(),
      autoUpload: false,
      onSuccess: (response) => options.onSuccess?.(response, publicItem(entry)),
      onError: (error) => options.onError?.(error, publicItem(entry)),
    });
    let lastStatus = uploader.getState().status;
    const unsubscribe = uploader.subscribe((s) => {
      const finished = lastStatus === 'uploading' && s.status !== 'uploading';
      lastStatus = s.status;
      if (finished) pump(); // a slot freed up
      emit();
    });
    entry = { id, file, uploader, armed: false, unsubscribe };
    return entry;
  }

  function dispose(e: Entry) {
    e.unsubscribe();
    e.uploader.destroy();
  }

  const api: UploadList = {
    getState: () => state,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async add(input) {
      let files = toFiles(input);
      if (!files.length || destroyed) return [];
      listError = null;
      const room = state.remaining;
      if (files.length > room) {
        const max = options.maxFiles!;
        listError = {
          code: 'too-many-files',
          message: room > 0 ? `Only ${room} more file${room === 1 ? '' : 's'} can be added (max ${max})` : `You can add up to ${max} files`,
        };
        options.onError?.(listError, null);
        files = files.slice(0, room);
      }
      const added = files.map(makeEntry);
      entries = [...entries, ...added];
      setItems();
      emit();
      const publicAdded = added.map(publicItem);
      if (publicAdded.length) options.onAdd?.(publicAdded);
      // Validate + start decoding each; queue each valid file as soon as it's checked.
      await Promise.all(
        added.map(async (e) => {
          await e.uploader.select(e.file);
          if (options.autoUpload !== false && entries.includes(e)) {
            e.armed = true;
            pump();
          }
        }),
      );
      emit();
      return publicAdded;
    },

    remove(id) {
      const e = entries.find((x) => x.id === id);
      if (!e) return;
      entries = entries.filter((x) => x !== e);
      listError = null;
      setItems();
      const item = publicItem(e);
      dispose(e);
      pump();
      emit();
      options.onRemove?.(item);
    },

    retry(id) {
      const e = entries.find((x) => x.id === id);
      const s = e?.uploader.getState();
      if (!e || !s || s.status !== 'error' || !s.retryable) return;
      e.armed = true;
      pump();
      emit();
    },

    retryAll() {
      for (const e of entries) {
        const s = e.uploader.getState();
        if (s.status === 'error' && s.retryable) e.armed = true;
      }
      pump();
      emit();
    },

    start() {
      for (const e of entries) {
        const s = e.uploader.getState();
        if (s.file && s.status === 'idle') e.armed = true;
      }
      pump();
    },

    move(from, to) {
      if (from === to || from < 0 || from >= entries.length) return;
      const next = [...entries];
      const [e] = next.splice(from, 1);
      next.splice(Math.max(0, Math.min(next.length, to)), 0, e!);
      entries = next;
      setItems();
      emit();
    },

    clear() {
      const removed = entries;
      entries = [];
      listError = null;
      setItems();
      for (const e of removed) dispose(e);
      emit();
      for (const e of removed) options.onRemove?.(publicItem(e));
    },

    setDragging(d) {
      if (d === dragging) return;
      dragging = d;
      emit();
    },

    setOptions(patch) {
      options = { ...options, ...patch };
      const { accept, maxSize, minSize, validate } = options;
      for (const e of entries) e.uploader.setOptions({ accept, maxSize, minSize, validate, decode: decodeFor() });
      pump();
      emit();
    },

    getOptions: () => options,

    destroy() {
      for (const e of entries) dispose(e);
      entries = [];
      setItems();
      listeners.clear();
      destroyed = true;
    },
  };
  return api;
}
