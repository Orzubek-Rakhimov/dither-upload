import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CanvasHTMLAttributes,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import { createUploadList, type UploadList, type UploadListOptions, type UploadListState } from '../core/list';
import type { Uploader, UploaderOptions, UploadState } from '../core/types';
import { createUploader } from '../core/uploader';
import { createBarRenderer, type BarRenderer, type BarRendererOptions } from '../render/bar';
import { createDitherRenderer, type DitherRenderer, type DitherRendererOptions } from '../render/dither';
import { cssValue, trackVisibility, watchTheme } from '../render/util';
import { bindDropzone, canAcceptFile, isUploadList, type DropSource, type DropzoneBinding } from '../ui/dropzone';
import { sameEffect, shallowEqual } from '../ui/effect';
import { mountGallery, type GalleryOptions, type MountedGallery } from '../ui/gallery';
import { mountUploader, type MountedUploader, type MountOptions } from '../ui/mount';
import { acquireReveal, IDLE_FRAME, peekReveal, type Reveal, type RevealFrame } from '../ui/reveal';

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

const CALLBACKS = ['onSelect', 'onStart', 'onProgress', 'onSuccess', 'onError', 'onRemove', 'validate', 'decode', 'transport'] as const;

/** Wraps function options so the latest prop is always called without re-creating anything. */
function latest<T extends Partial<UploaderOptions>>(ref: { current: T }): Partial<UploaderOptions> {
  const out: Record<string, unknown> = {};
  for (const k of CALLBACKS) {
    out[k] = (...args: unknown[]) => {
      const fn = ref.current[k] as ((...a: unknown[]) => unknown) | undefined;
      if (k === 'decode' && !fn) return import('../core/decode').then((m) => m.decodeImage(args[0] as File));
      if (k === 'transport' && !fn) return Promise.reject(new Error('dither-upload: `transport` is required'));
      return fn?.(...args);
    };
  }
  return out as Partial<UploaderOptions>;
}

/** Keeps the previous value while `same(prev, next)` holds, so inline objects can be effect deps. */
function useStable<T>(value: T, same: (a: T, b: T) => boolean): T {
  const ref = useRef(value);
  if (!same(ref.current, value)) ref.current = value;
  return ref.current;
}

export type UseUploaderResult = UploadState & { uploader: Uploader } & Pick<
    Uploader,
    'select' | 'start' | 'cancel' | 'remove' | 'retry' | 'setDragging'
  >;

/**
 * Headless hook: state + actions, bring your own UI.
 *   const up = useUploader({ transport })
 *   <Dropzone uploader={up}>…</Dropzone>
 */
export function useUploader(options: UploaderOptions): UseUploaderResult {
  const ref = useRef(options);
  ref.current = options;
  const [uploader] = useState(() => createUploader({ ...options, ...latest(ref) } as UploaderOptions));
  useEffect(() => {
    uploader.setOptions({ accept: options.accept, maxSize: options.maxSize, minSize: options.minSize, autoUpload: options.autoUpload });
  }, [uploader, options.accept, options.maxSize, options.minSize, options.autoUpload]);
  useEffect(() => () => uploader.destroy(), [uploader]);
  const state = useSyncExternalStore(uploader.subscribe, uploader.getState, uploader.getState);
  return {
    ...state,
    uploader,
    select: uploader.select,
    start: uploader.start,
    cancel: uploader.cancel,
    remove: uploader.remove,
    retry: uploader.retry,
    setDragging: uploader.setDragging,
  };
}

/** An Uploader, the result of useUploader(), or an UploadItem from a list. */
export type UploaderLike = Uploader | { uploader: Uploader };
/** An UploadList or the result of useUploads(). */
export type UploadListLike = UploadList | { list: UploadList };

function toUploader(u: UploaderLike): Uploader {
  return 'subscribe' in u && typeof u.subscribe === 'function' ? u : (u as { uploader: Uploader }).uploader;
}

function toSource(u: UploaderLike | UploadListLike): DropSource {
  if ('list' in u && u.list && isUploadList(u.list)) return u.list;
  if (isUploadList(u as DropSource)) return u as UploadList;
  return toUploader(u as UploaderLike);
}

const LIST_CALLBACKS = ['onAdd', 'onProgress', 'onSuccess', 'onError', 'onRemove', 'onComplete', 'transport'] as const;

export type UseUploadsResult = UploadListState & { list: UploadList } & Pick<
    UploadList,
    'add' | 'remove' | 'retry' | 'retryAll' | 'start' | 'move' | 'clear'
  >;

/**
 * Headless multi-file hook. Each item works with the single-file components:
 *   const uploads = useUploads({ transport, maxFiles: 12 })
 *   <Dropzone uploader={uploads}>…</Dropzone>
 *   {uploads.items.map((item) => <DitherPreview key={item.id} uploader={item} />)}
 */
export function useUploads(options: UploadListOptions): UseUploadsResult {
  const ref = useRef(options);
  ref.current = options;
  const [list] = useState(() => {
    const cb: Record<string, unknown> = {};
    for (const k of LIST_CALLBACKS) {
      cb[k] = (...args: unknown[]) => {
        const fn = ref.current[k] as ((...a: unknown[]) => unknown) | undefined;
        if (k === 'transport' && !fn) return Promise.reject(new Error('dither-upload: `transport` is required'));
        return fn?.(...args);
      };
    }
    // Always-latest validate/decode, keeping the list's memory-friendly default decode when none is given.
    cb.validate = (file: File) => ref.current.validate?.(file);
    cb.decode = (file: File) =>
      ref.current.decode
        ? ref.current.decode(file)
        : import('../core/decode').then((m) => m.decodeImage(file, { maxDimension: ref.current.previewSize ?? 1024 }));
    return createUploadList({ ...options, ...cb } as UploadListOptions);
  });
  const { accept, maxSize, minSize, maxFiles, concurrency, autoUpload, previewSize } = options;
  useEffect(() => {
    list.setOptions({ accept, maxSize, minSize, maxFiles, concurrency, autoUpload, previewSize });
  }, [list, accept, maxSize, minSize, maxFiles, concurrency, autoUpload, previewSize]);
  useEffect(() => () => list.destroy(), [list]);
  const state = useSyncExternalStore(list.subscribe, list.getState, list.getState);
  return {
    ...state,
    list,
    add: list.add,
    remove: list.remove,
    retry: list.retry,
    retryAll: list.retryAll,
    start: list.start,
    move: list.move,
    clear: list.clear,
  };
}

/**
 * State of one uploader, e.g. a single item of useUploads() inside a memoized tile:
 *   const s = useUploadState(item)  // re-renders only when this file changes
 */
export function useUploadState(uploaderLike: UploaderLike): UploadState {
  const uploader = toUploader(uploaderLike);
  return useSyncExternalStore(uploader.subscribe, uploader.getState, uploader.getState);
}

function useSourceState(source: DropSource): UploadState | UploadListState {
  const get = source.getState as () => UploadState | UploadListState;
  return useSyncExternalStore(source.subscribe as (cb: () => void) => () => void, get, get);
}

/**
 * Read the reveal animation (the same one <DitherPreview> / <DitherBar> draw), e.g. to show
 * "Uploaded" only once the image is fully revealed, or keep the preview visible while it
 * dissolves after remove. Re-renders only when the selected value changes, so select primitives:
 *   const leaving = useReveal(up, (f) => f.leaving)
 *   const revealed = useReveal(up, (f) => f.progress >= 0.999)
 */
export function useReveal<T>(uploaderLike: UploaderLike, select: (frame: RevealFrame) => T): T {
  const uploader = toUploader(uploaderLike);
  const subscribe = useCallback(
    (onChange: () => void) => {
      const { reveal, release } = acquireReveal(uploader);
      const unsubscribe = reveal.subscribe(onChange);
      return () => {
        unsubscribe();
        release();
      };
    },
    [uploader],
  );
  const snapshot = () => select(peekReveal(uploader)?.get() ?? IDLE_FRAME);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

// ---------------------------------------------------------------------------------------------
// <Dropzone>
// ---------------------------------------------------------------------------------------------

export interface DropzoneRenderProps {
  /** UploadState for a single uploader, UploadListState for a list. Both have `status` and `dragging`. */
  state: UploadState | UploadListState;
  /** Open the native file picker. */
  open: () => void;
  /** Whether a new file would be accepted right now. */
  accepting: boolean;
}

export interface DropzoneProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** useUploader() / Uploader for one file, or useUploads() / UploadList for many. */
  uploader: UploaderLike | UploadListLike;
  disabled?: boolean;
  /** Don't open the picker on click / Enter. Call `open()` from your own button instead. */
  noClick?: boolean;
  children?: ReactNode | ((props: DropzoneRenderProps) => ReactNode);
}

export interface DropzoneHandle {
  open(): void;
  element: HTMLDivElement | null;
}

/**
 * Unstyled drop target: drag & drop, paste, click / keyboard to browse. Style it however you like.
 * Exposes state as data attributes for Tailwind:
 *   data-dragging, data-accepting, data-disabled, data-status="idle|uploading|success|error"
 *   e.g. className="border-2 border-dashed data-[dragging]:border-primary"
 * Children inside with `data-dropzone-ignore` don't open the picker when clicked.
 */
export const Dropzone = forwardRef<DropzoneHandle, DropzoneProps>(function Dropzone(
  { uploader: uploaderLike, disabled, noClick, children, ...rest },
  ref,
) {
  const source = toSource(uploaderLike);
  const state = useSourceState(source);
  const host = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const binding = useRef<DropzoneBinding | null>(null);

  useIsoLayoutEffect(() => {
    if (!host.current || !input.current) return;
    const b = bindDropzone(host.current, source, {
      disabled,
      input: input.current,
      clickTarget: noClick ? null : host.current,
    });
    binding.current = b;
    return () => {
      b.destroy();
      binding.current = null;
    };
    // `disabled` is applied by the effect below without rebinding.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, noClick]);

  useEffect(() => binding.current?.update({ disabled }), [disabled]);

  const open = () => binding.current?.open();
  useImperativeHandle(ref, () => ({ open, get element() { return host.current; } }), []);

  const multiple = isUploadList(source);
  const accepting = multiple ? !disabled : canAcceptFile(state as UploadState, disabled);
  const interactive = !noClick && accepting;
  return (
    <div
      ref={host}
      role={noClick ? undefined : 'button'}
      tabIndex={interactive ? 0 : undefined}
      aria-disabled={disabled || undefined}
      data-dragging={state.dragging ? '' : undefined}
      data-accepting={accepting ? '' : undefined}
      data-disabled={disabled ? '' : undefined}
      data-status={state.status}
      {...rest}
    >
      {typeof children === 'function' ? children({ state, open, accepting }) : children}
      <input ref={input} type="file" multiple={multiple} hidden tabIndex={-1} aria-hidden="true" />
    </div>
  );
});

// ---------------------------------------------------------------------------------------------
// <DitherPreview> / <DitherBar>
// ---------------------------------------------------------------------------------------------

export interface DitherPreviewEffect extends DitherRendererOptions {
  /** Shortest time (ms) the reveal takes, even if the upload finishes instantly. Default 1400. */
  minDuration?: number;
  /** Duration (ms) of the dissolve when the file is removed. Default 650. */
  removeDuration?: number;
}

export interface DitherPreviewProps extends Omit<CanvasHTMLAttributes<HTMLCanvasElement>, 'children'> {
  uploader: UploaderLike;
  effect?: DitherPreviewEffect;
  /** 'auto' follows prefers-reduced-motion. Default 'auto'. */
  reducedMotion?: boolean | 'auto';
}

/**
 * Canvas that dithers the selected image in as it uploads, and dissolves it on remove.
 * Size it with CSS (e.g. className="w-full aspect-video rounded-lg").
 * Colors: ink = `--du-ink` or the CSS `color` (text-foreground); paper = `--du-paper` or the
 * background color (bg-muted). Follows theme changes.
 */
export const DitherPreview = forwardRef<HTMLCanvasElement, DitherPreviewProps>(function DitherPreview(
  { uploader: uploaderLike, effect, reducedMotion, style, ...rest },
  ref,
) {
  const uploader = toUploader(uploaderLike);
  const canvas = useRef<HTMLCanvasElement>(null);
  useImperativeHandle(ref, () => canvas.current!, []);
  const stableEffect = useStable(effect, sameEffect);
  const api = useRef<{ renderer: DitherRenderer; reveal: Reveal; applyColors(): void } | null>(null);

  useIsoLayoutEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const e = stableEffect ?? {};
    const colors = () => {
      const cs = getComputedStyle(el);
      return {
        ink: e.ink ?? (cssValue(el, '--du-ink') || cs.color),
        paper: e.paper ?? (cssValue(el, '--du-paper') || cs.backgroundColor),
      };
    };
    const c = colors();
    const renderer = createDitherRenderer(el, { ...e, ink: c.ink, paper: c.paper });
    const { reveal, release } = acquireReveal(uploader);
    reveal.setOptions({ minDuration: e.minDuration, removeDuration: e.removeDuration, reducedMotion });

    let shown: RevealFrame['image'] = null;
    const draw = (f: RevealFrame) => {
      if (!visibility.visible()) return; // off-screen (long galleries): catch up when scrolled into view
      if (f.image !== shown) {
        shown = f.image;
        renderer.setImage(f.image, f.seed);
      }
      renderer.render(f.progress);
    };
    const visibility = trackVisibility(el, () => draw(reveal.get()));
    let lastColors = `${c.ink}|${c.paper}`;
    const applyColors = () => {
      const c2 = colors();
      const key = `${c2.ink}|${c2.paper}`;
      if (key === lastColors) return;
      lastColors = key;
      renderer.setColors(c2.ink, c2.paper);
      draw(reveal.get());
    };
    api.current = { renderer, reveal, applyColors };
    draw(reveal.get());
    const unsubscribe = reveal.subscribe(draw);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { renderer.resize(); draw(reveal.get()); }) : null;
    ro?.observe(el);
    const unwatch = watchTheme(applyColors);
    return () => {
      unsubscribe();
      ro?.disconnect();
      visibility.disconnect();
      unwatch();
      renderer.destroy();
      release();
      api.current = null;
    };
  }, [uploader, stableEffect, reducedMotion]);

  // className / style may have changed the colors; re-reading is cheap (parsed colors are cached).
  useEffect(() => api.current?.applyColors());

  return <canvas ref={canvas} style={{ display: 'block', ...style }} {...rest} />;
});

export interface DitherBarProps extends Omit<CanvasHTMLAttributes<HTMLCanvasElement>, 'children'> {
  uploader: UploaderLike;
  options?: Omit<BarRendererOptions, 'ink'>;
}

/**
 * Thin progress bar with a dithered leading edge, in sync with <DitherPreview>.
 * Size with CSS (className="h-1 w-full"); color = `--du-ink` or the CSS `color` (text-primary).
 */
export const DitherBar = forwardRef<HTMLCanvasElement, DitherBarProps>(function DitherBar(
  { uploader: uploaderLike, options, style, ...rest },
  ref,
) {
  const uploader = toUploader(uploaderLike);
  const canvas = useRef<HTMLCanvasElement>(null);
  useImperativeHandle(ref, () => canvas.current!, []);
  const stableOptions = useStable(options, (a, b) => a === b || (!!a && !!b && shallowEqual(a, b)));
  const api = useRef<{ bar: BarRenderer; applyColors(): void } | null>(null);

  useIsoLayoutEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const ink = () => cssValue(el, '--du-ink') || getComputedStyle(el).color;
    let lastInk = ink();
    const bar = createBarRenderer(el, { ...stableOptions, ink: lastInk });
    const { reveal, release } = acquireReveal(uploader);
    const draw = (f: RevealFrame) => bar.render(f.progress);
    const applyColors = () => {
      const next = ink();
      if (next === lastInk) return;
      lastInk = next;
      bar.setInk(next);
      draw(reveal.get());
    };
    api.current = { bar, applyColors };
    draw(reveal.get());
    const unsubscribe = reveal.subscribe(draw);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => bar.resize()) : null;
    ro?.observe(el);
    const unwatch = watchTheme(applyColors);
    return () => {
      unsubscribe();
      ro?.disconnect();
      unwatch();
      release();
      api.current = null;
    };
  }, [uploader, stableOptions]);

  useEffect(() => api.current?.applyColors());

  return <canvas ref={canvas} style={{ display: 'block', ...style }} {...rest} />;
});

// ---------------------------------------------------------------------------------------------
// <DitherUpload> (ready-made)
// ---------------------------------------------------------------------------------------------

export interface DitherUploadProps extends Partial<MountOptions> {
  transport?: UploaderOptions['transport'];
  style?: CSSProperties;
  /** Class on the wrapper div. Use `className` for the inner card. */
  wrapperClassName?: string;
}

export interface DitherUploadHandle {
  open(): void;
  clear(): void;
  uploader: Uploader | null;
}

/** Full UI component. Callbacks can change freely between renders without remounting. */
export const DitherUpload = forwardRef<DitherUploadHandle, DitherUploadProps>(function DitherUpload(props, ref) {
  const host = useRef<HTMLDivElement>(null);
  const mounted = useRef<MountedUploader | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useIsoLayoutEffect(() => {
    if (!host.current) return;
    const { style: _s, wrapperClassName: _w, ...rest } = propsRef.current;
    const m = mountUploader(host.current, { ...rest, ...latest(propsRef as { current: Partial<UploaderOptions> }) });
    mounted.current = m;
    return () => {
      m.destroy();
      mounted.current = null;
    };
  }, [props.uploader]);

  // Non-callback options. `effect` is compared structurally inside update(), so inline objects are fine.
  const { accept, maxSize, minSize, autoUpload, labels, aspectRatio, disabled, className, reducedMotion, effect } = props;
  useEffect(() => {
    mounted.current?.update({ accept, maxSize, minSize, autoUpload, labels, aspectRatio, disabled, className, reducedMotion, effect });
  }, [accept, maxSize, minSize, autoUpload, labels, aspectRatio, disabled, className, reducedMotion, effect]);

  useImperativeHandle(
    ref,
    () => ({
      open: () => mounted.current?.open(),
      clear: () => mounted.current?.uploader.remove(),
      get uploader() {
        return mounted.current?.uploader ?? null;
      },
    }),
    [],
  );

  return <div ref={host} className={props.wrapperClassName} style={props.style} />;
});

// ---------------------------------------------------------------------------------------------
// <DitherGallery> (ready-made, multiple files)
// ---------------------------------------------------------------------------------------------

export interface DitherGalleryProps extends Partial<GalleryOptions> {
  transport?: UploadListOptions['transport'];
  style?: CSSProperties;
  /** Class on the wrapper div. Use `className` for the inner card. */
  wrapperClassName?: string;
}

export interface DitherGalleryHandle {
  open(): void;
  clear(): void;
  list: UploadList | null;
}

const GALLERY_CALLBACKS = ['onAdd', 'onProgress', 'onSuccess', 'onError', 'onRemove', 'onComplete', 'validate', 'transport'] as const;

/** Ready-made multi-file gallery. Callbacks and `effect` can change freely between renders. */
export const DitherGallery = forwardRef<DitherGalleryHandle, DitherGalleryProps>(function DitherGallery(props, ref) {
  const host = useRef<HTMLDivElement>(null);
  const mounted = useRef<MountedGallery | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useIsoLayoutEffect(() => {
    if (!host.current) return;
    const { style: _s, wrapperClassName: _w, ...rest } = propsRef.current;
    const cb: Record<string, unknown> = {};
    for (const k of GALLERY_CALLBACKS) {
      cb[k] = (...args: unknown[]) => {
        const fn = propsRef.current[k] as ((...a: unknown[]) => unknown) | undefined;
        if (k === 'transport' && !fn) return Promise.reject(new Error('dither-upload: `transport` is required'));
        return fn?.(...args);
      };
    }
    const m = mountGallery(host.current, { ...rest, ...cb } as GalleryOptions);
    mounted.current = m;
    return () => {
      m.destroy();
      mounted.current = null;
    };
  }, [props.list]);

  const {
    accept, maxSize, minSize, maxFiles, concurrency, autoUpload, previewSize,
    labels, aspectRatio, tileSize, tileAspectRatio, disabled, className, reducedMotion, effect,
  } = props;
  useEffect(() => {
    mounted.current?.update({
      accept, maxSize, minSize, maxFiles, concurrency, autoUpload, previewSize,
      labels, aspectRatio, tileSize, tileAspectRatio, disabled, className, reducedMotion, effect,
    });
  }, [accept, maxSize, minSize, maxFiles, concurrency, autoUpload, previewSize, labels, aspectRatio, tileSize, tileAspectRatio, disabled, className, reducedMotion, effect]);

  useImperativeHandle(
    ref,
    () => ({
      open: () => mounted.current?.open(),
      clear: () => mounted.current?.list.clear(),
      get list() {
        return mounted.current?.list ?? null;
      },
    }),
    [],
  );

  return <div ref={host} className={props.wrapperClassName} style={props.style} />;
});

export type { UploadState, Uploader, UploaderOptions } from '../core/types';
export type { UploadItem, UploadList, UploadListOptions, UploadListState } from '../core/list';
export type { RevealFrame } from '../ui/reveal';
