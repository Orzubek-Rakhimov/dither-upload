export type UploadStatus = 'idle' | 'uploading' | 'success' | 'error';

export type UploadErrorCode =
  | 'file-invalid-type'
  | 'file-too-large'
  | 'file-too-small'
  | 'upload-failed'
  | 'aborted'
  | 'too-many-files'
  | 'custom';

export interface UploadError {
  code: UploadErrorCode;
  message: string;
  /** Original error / HTTP details, when available. */
  cause?: unknown;
}

/** A decoded image the renderer can draw. */
export type DrawableImage = ImageBitmap | HTMLImageElement | HTMLCanvasElement;

export interface UploadState {
  status: UploadStatus;
  /** True while a file is being dragged over the drop zone. */
  dragging: boolean;
  file: File | null;
  /** Decoded preview, or null while decoding / if the browser cannot decode it (e.g. HEIC in Chrome). */
  image: DrawableImage | null;
  /** Preview decoding: show "Preview unavailable" only for 'unavailable', not while 'decoding'. */
  preview: 'none' | 'decoding' | 'ready' | 'unavailable';
  width: number | null;
  height: number | null;
  /** Bytes sent so far. */
  loaded: number;
  /** Total bytes (falls back to file.size). */
  total: number;
  /** 0..1 */
  progress: number;
  /** Smoothed bytes/second. */
  speed: number;
  /** Estimated seconds remaining, or null when unknown. */
  eta: number | null;
  error: UploadError | null;
  /** True when the error came from the upload itself (network/server), so retry() makes sense. */
  retryable: boolean;
  /** Whatever the transport resolved with (parsed server response). */
  response: unknown;
}

export interface TransportContext {
  /** Report bytes sent. `total` may differ from file.size (multipart overhead) — that's fine. */
  onProgress(loaded: number, total: number): void;
  signal: AbortSignal;
}

/**
 * A transport sends one file and resolves with the server response.
 * It must reject (or throw) on failure, and abort when `signal` fires.
 */
export type Transport = (file: File, ctx: TransportContext) => Promise<unknown>;

export type Validator = (file: File) => UploadError | string | null | undefined | Promise<UploadError | string | null | undefined>;

export type ImageDecoder = (file: File) => Promise<DrawableImage | null>;

export interface UploaderOptions {
  transport: Transport;
  /** Same syntax as <input accept>: "image/*,.heic". Default "image/*". */
  accept?: string;
  /** Bytes, or a string like "25MB". Default 25 MB. */
  maxSize?: number | string;
  minSize?: number | string;
  /** Extra validation, runs after accept/size checks. Return an error or message to reject. */
  validate?: Validator;
  /** Override image decoding (e.g. plug in a HEIC decoder). */
  decode?: ImageDecoder;
  /** Start uploading as soon as a file is selected. Default true. */
  autoUpload?: boolean;
  onSelect?: (file: File) => void;
  onStart?: (file: File) => void;
  onProgress?: (state: UploadState) => void;
  onSuccess?: (response: unknown, file: File) => void;
  onError?: (error: UploadError, file: File | null) => void;
  onRemove?: (file: File | null) => void;
}

export type Listener = (state: UploadState, prev: UploadState) => void;

export interface Uploader {
  getState(): UploadState;
  subscribe(listener: Listener): () => void;
  /** Accepts a File, FileList, DataTransfer or array; only the first file is used. */
  select(input: File | FileList | DataTransfer | File[] | null | undefined): Promise<void>;
  /** Start uploading the selected file (only needed with autoUpload: false). */
  start(): Promise<void>;
  /** Abort an in-flight upload and go back to idle. */
  cancel(): void;
  /** Abort if needed and clear everything. */
  remove(): void;
  retry(): Promise<void>;
  setDragging(dragging: boolean): void;
  setOptions(options: Partial<UploaderOptions>): void;
  getOptions(): Readonly<UploaderOptions>;
  destroy(): void;
}
