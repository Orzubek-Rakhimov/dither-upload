import { decodeImage as defaultDecode, imageSize } from './decode';
import { parseSize } from './format';
import type { Listener, UploadError, Uploader, UploaderOptions, UploadState, Validator } from './types';
import { checkFile, toUploadError } from './validate';

export const DEFAULT_ACCEPT = 'image/*,.heic,.heif';
export const DEFAULT_MAX_SIZE = 25_000_000;

export function initialState(): UploadState {
  return {
    status: 'idle',
    dragging: false,
    file: null,
    image: null,
    preview: 'none',
    width: null,
    height: null,
    loaded: 0,
    total: 0,
    progress: 0,
    speed: 0,
    eta: null,
    error: null,
    retryable: false,
    response: undefined,
  };
}

function firstFile(input: File | FileList | DataTransfer | File[] | null | undefined): File | null {
  if (!input) return null;
  if (typeof File !== 'undefined' && input instanceof File) return input;
  if (Array.isArray(input)) return input[0] ?? null;
  if ('files' in input) return input.files?.[0] ?? null; // DataTransfer
  return (input as FileList)[0] ?? null;
}

/**
 * Headless uploader: state machine + validation + transport + speed/ETA.
 * No DOM required — build any UI on top via subscribe().
 */
export function createUploader(initial: UploaderOptions): Uploader {
  let options: UploaderOptions = { ...initial };
  let state = initialState();
  const listeners = new Set<Listener>();
  let controller: AbortController | null = null;
  /** Incremented on every select/remove so stale async work is ignored. */
  let generation = 0;
  let lastSample: { t: number; loaded: number } | null = null;

  const set = (patch: Partial<UploadState>) => {
    const prev = state;
    state = { ...state, ...patch };
    for (const l of [...listeners]) l(state, prev);
  };

  const fail = (error: UploadError, file: File | null, retryable = false) => {
    set({ status: 'error', error, retryable, speed: 0, eta: null });
    options.onError?.(error, file);
  };

  const closeImage = () => {
    const img = state.image;
    if (img && 'close' in img && typeof img.close === 'function') {
      // Defer so a UI still animating the old image out can finish drawing it.
      setTimeout(() => (img as ImageBitmap).close(), 2000);
    }
  };

  const start = async () => {
    const file = state.file;
    if (!file || state.status === 'uploading') return;
    const gen = generation;
    controller?.abort();
    const ctrl = (controller = new AbortController());
    lastSample = { t: now(), loaded: 0 };
    set({ status: 'uploading', loaded: 0, total: file.size, progress: 0, speed: 0, eta: null, error: null, retryable: false });
    options.onStart?.(file);
    try {
      const response = await options.transport(file, {
        signal: ctrl.signal,
        onProgress: (loaded, total) => {
          if (gen !== generation || ctrl.signal.aborted) return;
          total = total > 0 ? total : file.size;
          const t = now();
          let speed = state.speed;
          const last = lastSample!;
          const dt = (t - last.t) / 1000;
          if (dt >= 0.05) {
            const inst = Math.max(0, loaded - last.loaded) / dt;
            speed = speed > 0 ? speed * 0.7 + inst * 0.3 : inst; // EMA
            lastSample = { t, loaded };
          }
          const eta = speed > 0 ? (total - loaded) / speed : null;
          set({ loaded, total, progress: Math.min(1, loaded / total), speed, eta });
          options.onProgress?.(state);
        },
      });
      if (gen !== generation) return;
      set({ status: 'success', loaded: state.total || file.size, progress: 1, eta: 0, response });
      options.onSuccess?.(response, file);
    } catch (e) {
      if (gen !== generation) return;
      const err = toUploadError(e);
      if (err.code === 'aborted') return; // cancel() already reset state
      fail(err, file, true);
    } finally {
      if (controller === ctrl) controller = null;
    }
  };

  const api: Uploader = {
    getState: () => state,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async select(input) {
      const file = firstFile(input);
      if (!file) return;
      controller?.abort();
      closeImage();
      const gen = ++generation;
      set({ ...initialState(), dragging: false, file, total: file.size });

      const error = checkFile(file, {
        accept: options.accept ?? DEFAULT_ACCEPT,
        maxSize: parseSize(options.maxSize ?? DEFAULT_MAX_SIZE),
        minSize: parseSize(options.minSize),
      });
      if (error) return fail(error, file);
      if (options.validate) {
        let custom: Awaited<ReturnType<Validator>>;
        try {
          custom = await options.validate(file);
        } catch (e) {
          if (gen !== generation) return;
          return fail(toUploadError(e, 'custom'), file);
        }
        if (gen !== generation) return;
        if (custom) return fail(typeof custom === 'string' ? { code: 'custom', message: custom } : custom, file);
      }
      options.onSelect?.(file);

      // Decode the preview in parallel with the upload.
      set({ preview: 'decoding' });
      (options.decode ?? defaultDecode)(file)
        .catch(() => null)
        .then((image) => {
          if (gen !== generation) return;
          if (!image) return set({ preview: 'unavailable' });
          const { width, height } = imageSize(image);
          set({ image, width, height, preview: 'ready' });
        });

      if (options.autoUpload !== false) await start();
    },

    start,

    cancel() {
      if (state.status !== 'uploading') return;
      api.remove();
    },

    remove() {
      const file = state.file;
      controller?.abort();
      controller = null;
      generation++;
      closeImage();
      set({ ...initialState(), dragging: state.dragging });
      options.onRemove?.(file);
    },

    async retry() {
      if (state.status !== 'error' || !state.file) return;
      if (!state.retryable) return; // validation errors can't be retried
      await start();
    },

    setDragging(dragging) {
      if (state.dragging !== dragging) set({ dragging });
    },

    setOptions(patch) {
      options = { ...options, ...patch };
    },

    getOptions: () => options,

    destroy() {
      controller?.abort();
      generation++;
      closeImage();
      listeners.clear();
    },
  };
  return api;
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
