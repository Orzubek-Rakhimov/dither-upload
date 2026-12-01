import type { Transport, TransportContext } from './types';

type MaybePromise<T> = T | Promise<T>;
type HeaderInit = Record<string, string>;

export class HttpError extends Error {
  constructor(
    public status: number,
    public body: unknown,
    message = `Upload failed with HTTP ${status}`,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

function parseBody(xhr: XMLHttpRequest): unknown {
  const text = xhr.responseText;
  const ct = xhr.getResponseHeader('content-type') ?? '';
  if (ct.includes('json') || /^\s*[[{]/.test(text)) {
    try {
      return JSON.parse(text);
    } catch {
      /* fall through */
    }
  }
  return text;
}

/** Pull a human message out of common error payloads (Laravel, Rails, generic). */
function messageFrom(body: unknown, status: number): string {
  if (body && typeof body === 'object') {
    const b = body as Record<string, unknown>;
    if (typeof b.message === 'string' && b.message) return b.message;
    if (typeof b.error === 'string' && b.error) return b.error;
    if (b.errors && typeof b.errors === 'object') {
      const first = Object.values(b.errors as Record<string, unknown>)[0];
      if (Array.isArray(first) && typeof first[0] === 'string') return first[0];
    }
  }
  if (status === 413) return 'File is too large for the server';
  if (status === 0) return 'Network error';
  return `Upload failed (HTTP ${status})`;
}

function send(
  ctx: TransportContext,
  setup: (xhr: XMLHttpRequest) => void,
  body: XMLHttpRequestBodyInit,
  parse: (xhr: XMLHttpRequest) => unknown,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    setup(xhr);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) ctx.onProgress(e.loaded, e.total);
    };
    xhr.onload = () => {
      const parsed = parse(xhr);
      if (xhr.status >= 200 && xhr.status < 300) resolve(parsed);
      else reject(new HttpError(xhr.status, parsed, messageFrom(parsed, xhr.status)));
    };
    xhr.onerror = () => reject(new HttpError(0, null, 'Network error'));
    xhr.ontimeout = () => reject(new HttpError(0, null, 'Upload timed out'));
    xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
    if (ctx.signal.aborted) return reject(new DOMException('Upload cancelled', 'AbortError'));
    ctx.signal.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(body);
  });
}

export interface XhrTransportOptions {
  url: string | ((file: File) => MaybePromise<string>);
  method?: 'POST' | 'PUT' | 'PATCH';
  /** Multipart field name. Default "file". */
  fieldName?: string;
  /** Extra headers, e.g. { 'X-CSRF-TOKEN': token } for Laravel. Can be async (fresh auth token). */
  headers?: HeaderInit | ((file: File) => MaybePromise<HeaderInit>);
  /** Extra multipart fields. */
  data?: Record<string, string | Blob> | ((file: File) => MaybePromise<Record<string, string | Blob>>);
  withCredentials?: boolean;
  /** ms, 0 = none */
  timeout?: number;
  /** Transform the parsed response before it lands in state.response. */
  parseResponse?: (body: unknown, xhr: XMLHttpRequest) => unknown;
}

/**
 * multipart/form-data upload using XMLHttpRequest (fetch has no upload progress).
 */
export function xhrTransport(options: XhrTransportOptions): Transport {
  return async (file, ctx) => {
    const resolve = <T>(v: T | ((f: File) => MaybePromise<T>)) =>
      typeof v === 'function' ? (v as (f: File) => MaybePromise<T>)(file) : v;
    const [url, headers, data] = await Promise.all([
      resolve(options.url),
      resolve(options.headers ?? {}),
      resolve(options.data ?? {}),
    ]);
    const form = new FormData();
    for (const [k, v] of Object.entries(data)) form.append(k, v);
    form.append(options.fieldName ?? 'file', file, file.name);
    return send(
      ctx,
      (xhr) => {
        xhr.open(options.method ?? 'POST', url);
        xhr.withCredentials = !!options.withCredentials;
        xhr.timeout = options.timeout ?? 0;
        xhr.setRequestHeader('Accept', 'application/json');
        for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
      },
      form,
      (xhr) => (options.parseResponse ? options.parseResponse(parseBody(xhr), xhr) : parseBody(xhr)),
    );
  };
}

export interface PresignedTarget {
  url: string;
  method?: 'PUT' | 'POST';
  headers?: HeaderInit;
  /** For S3 POST policies: form fields that must precede the file. */
  fields?: Record<string, string>;
  /** Anything you want to end up in state.response (e.g. the object key). */
  result?: unknown;
}

/**
 * Direct-to-storage upload (S3, R2, GCS, MinIO...). You fetch a presigned URL from your backend;
 * the file goes straight to the bucket with real progress.
 */
export function presignedTransport(getTarget: (file: File) => Promise<PresignedTarget>): Transport {
  return async (file, ctx) => {
    const t = await getTarget(file);
    const method = t.method ?? (t.fields ? 'POST' : 'PUT');
    let body: XMLHttpRequestBodyInit = file;
    if (t.fields) {
      const form = new FormData();
      for (const [k, v] of Object.entries(t.fields)) form.append(k, v);
      form.append('file', file);
      body = form;
    }
    const res = await send(
      ctx,
      (xhr) => {
        xhr.open(method, t.url);
        if (!t.fields && !t.headers?.['Content-Type'] && file.type) xhr.setRequestHeader('Content-Type', file.type);
        for (const [k, v] of Object.entries(t.headers ?? {})) xhr.setRequestHeader(k, v);
      },
      body,
      parseBody,
    );
    return t.result !== undefined ? t.result : res;
  };
}

export interface SimulatedTransportOptions {
  /** Average throughput. Default 1.5 MB/s. */
  bytesPerSecond?: number;
  /** 0..1 random speed variation. Default 0.6. */
  jitter?: number;
  /** Chance (0..1) the upload fails halfway. Default 0. */
  failRate?: number;
  /** Pretend the file is this big (handy for demos with small files). */
  fakeSize?: number;
  response?: unknown | ((file: File) => unknown);
}

/** Fake network for demos, Storybook and tests. */
export function simulatedTransport(options: SimulatedTransportOptions = {}): Transport {
  const { bytesPerSecond = 1.5e6, jitter = 0.6, failRate = 0 } = options;
  return (file, ctx) =>
    new Promise((resolve, reject) => {
      const total = options.fakeSize ?? file.size;
      const failAt = Math.random() < failRate ? total * (0.3 + Math.random() * 0.4) : Infinity;
      let loaded = 0;
      let last = performance.now();
      let speed = bytesPerSecond;
      const tick = () => {
        if (ctx.signal.aborted) return reject(new DOMException('Upload cancelled', 'AbortError'));
        const now = performance.now();
        const dt = (now - last) / 1000;
        last = now;
        // random walk around the target speed
        speed += (bytesPerSecond * (1 + (Math.random() * 2 - 1) * jitter) - speed) * 0.35;
        loaded = Math.min(total, loaded + Math.max(0, speed) * dt);
        ctx.onProgress(loaded, total);
        if (loaded >= failAt) return reject(new Error('Simulated network failure'));
        if (loaded >= total) {
          const r = options.response;
          return resolve(typeof r === 'function' ? (r as (f: File) => unknown)(file) : (r ?? { ok: true, name: file.name }));
        }
        timer = setTimeout(tick, 80 + Math.random() * 60);
      };
      let timer = setTimeout(tick, 60);
      ctx.signal.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(new DOMException('Upload cancelled', 'AbortError'));
      });
    });
}
