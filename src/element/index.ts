import type { UploadItem, UploadList, UploadListState } from '../core/list';
import { xhrTransport } from '../core/transports';
import type { Transport, UploadError, Uploader, UploadState } from '../core/types';
import { mountGallery, type GalleryOptions, type MountedGallery } from '../ui/gallery';
import { labelsEn, labelsRu, labelsUz, type Labels } from '../ui/labels';
import { mountUploader, type MountedUploader, type MountOptions } from '../ui/mount';

const LOCALES: Record<string, Labels> = { en: labelsEn, uz: labelsUz, ru: labelsRu };

const BaseElement: typeof HTMLElement =
  typeof HTMLElement !== 'undefined' ? HTMLElement : (class {} as unknown as typeof HTMLElement);

export interface DitherUploadEventMap {
  'upload-select': CustomEvent<{ file: File }>;
  'upload-start': CustomEvent<{ file: File }>;
  /** Single mode: UploadState. `multiple` mode: UploadListState. */
  'upload-progress': CustomEvent<UploadState | UploadListState>;
  /** `item` is set in `multiple` mode. */
  'upload-success': CustomEvent<{ response: unknown; file: File; item?: UploadItem }>;
  'upload-error': CustomEvent<{ error: UploadError; file: File | null; item?: UploadItem | null }>;
  'upload-remove': CustomEvent<{ file: File | null; item?: UploadItem }>;
  /** `multiple` mode: files were added. */
  'upload-add': CustomEvent<{ items: UploadItem[] }>;
  /** `multiple` mode: every file finished (uploaded or failed). */
  'upload-complete': CustomEvent<UploadListState>;
}

/** Extra options for either mode (labels, effect, validate, decode, callbacks…). */
export type DitherUploadElementOptions = Partial<MountOptions> | Partial<GalleryOptions>;

/**
 * <dither-upload endpoint="/api/upload" field-name="image" max-size="25MB"></dither-upload>
 * <dither-upload multiple max-files="12" endpoint="/api/upload"></dither-upload>
 *
 * Attributes: endpoint, method, field-name, accept, max-size, with-credentials, headers (JSON),
 *             csrf (auto-reads <meta name="csrf-token"> when present), locale (en|uz|ru), aspect-ratio, disabled,
 *             multiple, max-files, concurrency, tile-size
 * Properties: transport, options, uploader (single mode), list (multiple mode)
 * Events:     upload-select, upload-start, upload-progress, upload-success, upload-error, upload-remove,
 *             upload-add + upload-complete (multiple mode)
 */
export class DitherUploadElement extends BaseElement {
  static observedAttributes = [
    'endpoint',
    'method',
    'field-name',
    'accept',
    'max-size',
    'with-credentials',
    'headers',
    'locale',
    'aspect-ratio',
    'disabled',
    'multiple',
    'max-files',
    'concurrency',
    'tile-size',
  ];

  private single: MountedUploader | null = null;
  private gallery: MountedGallery | null = null;
  private _transport: Transport | null = null;
  private _options: DitherUploadElementOptions = {};

  /** Override the network layer (S3 presigned, tus, custom). Takes precedence over `endpoint`. */
  get transport(): Transport | null {
    return this._transport;
  }
  set transport(t: Transport | null) {
    this._transport = t;
    this.refresh();
  }

  /** Any extra options for the current mode (labels, effect, validate, decode...). */
  get options(): DitherUploadElementOptions {
    return this._options;
  }
  set options(o: DitherUploadElementOptions) {
    this._options = o;
    this.refresh();
  }

  /** The single-file uploader (null in `multiple` mode). */
  get uploader(): Uploader | null {
    return this.single?.uploader ?? null;
  }

  /** The upload list (null unless `multiple`). */
  get list(): UploadList | null {
    return this.gallery?.list ?? null;
  }

  /** Open the file picker. */
  open() {
    (this.single ?? this.gallery)?.open();
  }
  /** Remove the file(s), cancelling uploads in flight. */
  clear() {
    this.single?.uploader.remove();
    this.gallery?.list.clear();
  }

  connectedCallback() {
    if (this.single || this.gallery) return;
    if (!this.style.display) this.style.display = 'block';
    this.mount();
  }

  disconnectedCallback() {
    // Moving the element (remove + re-insert in the same task, as frameworks do when reordering)
    // must not cancel an in-flight upload, so only tear down if it's still detached afterwards.
    queueMicrotask(() => {
      if (!this.isConnected) this.unmount();
    });
  }

  attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null) {
    if (name === 'multiple' && (oldValue === null) !== (newValue === null) && (this.single || this.gallery)) {
      this.unmount();
      this.mount();
      return;
    }
    this.refresh();
  }

  private mount() {
    const shadow = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
    const host = document.createElement('div');
    shadow.append(host);
    if (this.hasAttribute('multiple')) this.gallery = mountGallery(host, this.galleryOptions());
    else this.single = mountUploader(host, this.singleOptions());
  }

  private unmount() {
    this.single?.destroy();
    this.gallery?.destroy();
    this.single = this.gallery = null;
    this.shadowRoot?.replaceChildren();
  }

  private refresh() {
    this.single?.update(this.singleOptions());
    this.gallery?.update(this.galleryOptions());
  }

  private emit<K extends keyof DitherUploadEventMap>(type: K, detail: DitherUploadEventMap[K]['detail']) {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private attr(n: string) {
    return this.getAttribute(n);
  }

  private shared() {
    const endpoint = this.attr('endpoint');
    let headers: Record<string, string> = {};
    const h = this.attr('headers');
    if (h) {
      try {
        headers = JSON.parse(h);
      } catch {
        console.warn('dither-upload: `headers` attribute must be JSON');
      }
    }
    const csrf = typeof document !== 'undefined' ? document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content : undefined;
    if (csrf && !('X-CSRF-TOKEN' in headers)) headers['X-CSRF-TOKEN'] = csrf;

    const transport: Transport =
      this._transport ??
      (endpoint
        ? xhrTransport({
            url: endpoint,
            method: (this.attr('method')?.toUpperCase() as 'POST' | 'PUT' | 'PATCH') || 'POST',
            fieldName: this.attr('field-name') ?? 'file',
            headers,
            withCredentials: this.hasAttribute('with-credentials'),
          })
        : () => Promise.reject(new Error('No endpoint or transport configured')));

    const locale = LOCALES[(this.attr('locale') ?? 'en').toLowerCase()] ?? labelsEn;
    const o = this._options;
    return {
      transport,
      accept: this.attr('accept') ?? o.accept,
      maxSize: this.attr('max-size') ?? o.maxSize,
      aspectRatio: this.attr('aspect-ratio') ?? o.aspectRatio,
      disabled: this.hasAttribute('disabled') || o.disabled,
      labels: { ...locale, ...o.labels },
    };
  }

  private singleOptions(): MountOptions {
    const o = this._options as Partial<MountOptions>;
    return {
      ...o,
      ...this.shared(),
      onSelect: (file) => {
        o.onSelect?.(file);
        this.emit('upload-select', { file });
      },
      onStart: (file) => {
        o.onStart?.(file);
        this.emit('upload-start', { file });
      },
      onProgress: (state) => {
        o.onProgress?.(state);
        this.emit('upload-progress', state);
      },
      onSuccess: (response, file) => {
        o.onSuccess?.(response, file);
        this.emit('upload-success', { response, file });
      },
      onError: (error, file) => {
        o.onError?.(error, file);
        this.emit('upload-error', { error, file });
      },
      onRemove: (file) => {
        o.onRemove?.(file);
        this.emit('upload-remove', { file });
      },
    };
  }

  private galleryOptions(): GalleryOptions {
    const o = this._options as Partial<GalleryOptions>;
    const num = (n: string) => {
      const v = this.attr(n);
      return v != null && v !== '' && Number.isFinite(+v) ? +v : undefined;
    };
    return {
      ...o,
      ...this.shared(),
      maxFiles: num('max-files') ?? o.maxFiles,
      concurrency: num('concurrency') ?? o.concurrency,
      tileSize: this.attr('tile-size') ?? o.tileSize,
      onAdd: (items) => {
        o.onAdd?.(items);
        this.emit('upload-add', { items });
      },
      onProgress: (state) => {
        o.onProgress?.(state);
        this.emit('upload-progress', state);
      },
      onSuccess: (response, item) => {
        o.onSuccess?.(response, item);
        this.emit('upload-success', { response, file: item.file, item });
      },
      onError: (error, item) => {
        o.onError?.(error, item);
        this.emit('upload-error', { error, file: item?.file ?? null, item });
      },
      onRemove: (item) => {
        o.onRemove?.(item);
        this.emit('upload-remove', { file: item.file, item });
      },
      onComplete: (state) => {
        o.onComplete?.(state);
        this.emit('upload-complete', state);
      },
    };
  }
}

/** Register the element (safe to call more than once). */
export function defineDitherUpload(tagName = 'dither-upload'): void {
  if (typeof customElements === 'undefined') return;
  if (!customElements.get(tagName)) customElements.define(tagName, class extends DitherUploadElement {});
}

defineDitherUpload();

declare global {
  interface HTMLElementTagNameMap {
    'dither-upload': DitherUploadElement;
  }
}
