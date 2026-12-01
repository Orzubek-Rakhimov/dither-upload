import { describe, expect, it, vi } from 'vitest';
import { formatBytes, formatEta, formatProgressBytes, parseSize } from '../src/core/format';
import { matchesAccept, checkFile, toUploadError } from '../src/core/validate';
import { createUploader } from '../src/core/uploader';
import type { Transport } from '../src/core/types';
import { deriveHint } from '../src/ui/labels';
import { BAYER8 } from '../src/render/util';
import { defaultStage } from '../src/render/dither';

const file = (name: string, size: number, type = 'image/jpeg') => new File([new Uint8Array(size)], name, { type });

describe('format', () => {
  it('formats bytes like the video', () => {
    expect(formatBytes(8_400_000)).toBe('8.4 MB');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatProgressBytes(200_000, 8_400_000)).toBe('0.2 of 8.4 MB');
    expect(formatProgressBytes(9e6, 8_400_000)).toBe('8.4 of 8.4 MB');
  });
  it('formats eta', () => {
    expect(formatEta(5.2)).toBe('6 s');
    expect(formatEta(75)).toBe('1 min 15 s');
    expect(formatEta(null)).toBe('');
  });
  it('parses sizes', () => {
    expect(parseSize('25MB')).toBe(25_000_000);
    expect(parseSize('1.5 kb')).toBe(1500);
    expect(parseSize('2MiB')).toBe(2 * 1024 * 1024);
    expect(parseSize(10)).toBe(10);
    expect(() => parseSize('lots')).toThrow();
  });
});

describe('validate', () => {
  it('matches accept rules', () => {
    expect(matchesAccept({ name: 'a.jpg', type: 'image/jpeg' }, 'image/*')).toBe(true);
    expect(matchesAccept({ name: 'a.pdf', type: 'application/pdf' }, 'image/*')).toBe(false);
    expect(matchesAccept({ name: 'IMG.HEIC', type: '' }, 'image/*,.heic')).toBe(true);
    expect(matchesAccept({ name: 'a.png', type: 'image/png' }, 'image/jpeg, image/png')).toBe(true);
  });
  it('checks size', () => {
    expect(checkFile(file('a.jpg', 100), { maxSize: 50 })?.code).toBe('file-too-large');
    expect(checkFile(file('a.jpg', 10), { minSize: 50 })?.code).toBe('file-too-small');
    expect(checkFile(file('a.jpg', 10), { accept: 'image/*', maxSize: 50 })).toBeNull();
  });
  it('maps errors to UploadError', () => {
    expect(toUploadError(new DOMException('x', 'AbortError')).code).toBe('aborted');
    expect(toUploadError(Object.assign(new Error('reset'), { code: 'ECONNRESET' })).code).toBe('upload-failed');
    expect(toUploadError({ code: 'file-too-large', message: 'big' })).toEqual({ code: 'file-too-large', message: 'big' });
    expect(toUploadError('nope')).toEqual({ code: 'custom', message: 'nope' });
  });
  it('derives the hint text', () => {
    expect(deriveHint(undefined, undefined)).toBe('JPG, PNG or HEIC, up to 25 MB');
    expect(deriveHint('image/png,.webp', '5MB')).toBe('PNG or WEBP, up to 5 MB');
  });
});

/** Transport we can drive by hand. */
function manualTransport() {
  let ctl!: { progress: (l: number, t: number) => void; resolve: (v: unknown) => void; reject: (e: unknown) => void; signal: AbortSignal };
  const transport: Transport = (_f, ctx) =>
    new Promise((resolve, reject) => {
      ctl = { progress: ctx.onProgress, resolve, reject, signal: ctx.signal };
    });
  return { transport, get: () => ctl };
}

const decode = async () => null;

describe('uploader', () => {
  it('runs idle -> uploading -> success with progress and speed', async () => {
    vi.useFakeTimers();
    const m = manualTransport();
    const onSuccess = vi.fn();
    const up = createUploader({ transport: m.transport, decode, onSuccess });
    const done = up.select(file('studio-shoot-04.jpg', 8_400_000));
    await vi.advanceTimersByTimeAsync(0);
    expect(up.getState().status).toBe('uploading');
    vi.advanceTimersByTime(1000);
    m.get().progress(1_500_000, 8_400_000);
    vi.advanceTimersByTime(1000);
    m.get().progress(3_000_000, 8_400_000);
    const s = up.getState();
    expect(s.progress).toBeCloseTo(3 / 8.4);
    expect(s.speed).toBeGreaterThan(1e6);
    expect(s.eta).toBeGreaterThan(0);
    m.get().resolve({ id: 42 });
    await done;
    expect(up.getState().status).toBe('success');
    expect(up.getState().response).toEqual({ id: 42 });
    expect(onSuccess).toHaveBeenCalledWith({ id: 42 }, expect.any(File));
    vi.useRealTimers();
  });

  it('rejects invalid files without calling the transport', async () => {
    const transport = vi.fn<Transport>();
    const up = createUploader({ transport, decode, maxSize: '1KB' });
    await up.select(file('big.jpg', 5000));
    expect(up.getState().status).toBe('error');
    expect(up.getState().error?.code).toBe('file-too-large');
    expect(up.getState().retryable).toBe(false);
    expect(transport).not.toHaveBeenCalled();
    await up.select(file('doc.pdf', 10, 'application/pdf'));
    expect(up.getState().error?.code).toBe('file-invalid-type');
  });

  it('supports custom validators', async () => {
    const up = createUploader({ transport: vi.fn<Transport>(), decode, validate: (f) => (f.name.startsWith('x') ? 'No x files' : null) });
    await up.select(file('x.jpg', 10));
    expect(up.getState().error).toEqual({ code: 'custom', message: 'No x files' });
  });

  it('turns a throwing validator into an error state', async () => {
    const transport = vi.fn<Transport>();
    const up = createUploader({ transport, decode, validate: async () => { throw new Error('validator blew up'); } });
    await expect(up.select(file('a.jpg', 10))).resolves.toBeUndefined();
    expect(up.getState().status).toBe('error');
    expect(up.getState().error).toMatchObject({ code: 'custom', message: 'validator blew up' });
    expect(up.getState().retryable).toBe(false);
    expect(transport).not.toHaveBeenCalled();
  });

  it('marks transport failures retryable and retries', async () => {
    const m = manualTransport();
    const up = createUploader({ transport: m.transport, decode });
    const p = up.select(file('a.jpg', 100));
    await Promise.resolve();
    await Promise.resolve();
    m.get().reject(new Error('HTTP 500'));
    await p;
    expect(up.getState().status).toBe('error');
    expect(up.getState().retryable).toBe(true);
    const r = up.retry();
    expect(up.getState().status).toBe('uploading');
    m.get().resolve('ok');
    await r;
    expect(up.getState().status).toBe('success');
  });

  it('remove() aborts the request and resets', async () => {
    const m = manualTransport();
    const onRemove = vi.fn();
    const up = createUploader({ transport: m.transport, decode, onRemove });
    void up.select(file('a.jpg', 100));
    await Promise.resolve();
    await Promise.resolve();
    const { signal } = m.get();
    up.remove();
    expect(signal.aborted).toBe(true);
    expect(up.getState().status).toBe('idle');
    expect(up.getState().file).toBeNull();
    expect(onRemove).toHaveBeenCalled();
    // late progress from the aborted request is ignored
    m.get().progress(50, 100);
    expect(up.getState().progress).toBe(0);
  });

  it('a new select replaces an in-flight upload', async () => {
    const m = manualTransport();
    const up = createUploader({ transport: m.transport, decode });
    void up.select(file('one.jpg', 100));
    await Promise.resolve();
    await Promise.resolve();
    const first = m.get();
    void up.select(file('two.jpg', 100));
    expect(first.signal.aborted).toBe(true);
    expect(up.getState().file?.name).toBe('two.jpg');
  });

  it('autoUpload: false waits for start()', async () => {
    const transport = vi.fn<Transport>(async () => 'ok');
    const up = createUploader({ transport, decode, autoUpload: false });
    await up.select(file('a.jpg', 10));
    expect(up.getState().status).toBe('idle');
    expect(transport).not.toHaveBeenCalled();
    await up.start();
    expect(up.getState().status).toBe('success');
  });

  it('notifies subscribers with prev state', async () => {
    const up = createUploader({ transport: async () => 'ok', decode });
    const seen: string[] = [];
    up.subscribe((s, prev) => seen.push(`${prev.status}->${s.status}`));
    await up.select(file('a.jpg', 10));
    expect(seen).toContain('idle->uploading');
    expect(seen).toContain('uploading->success');
  });
});

describe('dither math', () => {
  it('Bayer 8x8 holds each threshold exactly once', () => {
    const sorted = Array.from(BAYER8).sort((a, b) => a - b);
    sorted.forEach((v, i) => expect(v).toBeCloseTo((i + 0.5) / 64));
  });
  it('default stage gets finer and more revealed as progress grows', () => {
    let prev = defaultStage(0);
    expect(prev.reveal).toBe(0);
    for (let q = 0.02; q <= 1.0001; q += 0.02) {
      const s = defaultStage(q);
      expect(s.block).toBeGreaterThanOrEqual(prev.block);
      expect(s.levels).toBeGreaterThanOrEqual(prev.levels - 1e-9);
      expect(s.color).toBeGreaterThanOrEqual(prev.color);
      expect(s.reveal).toBeGreaterThanOrEqual(prev.reveal);
      prev = s;
    }
    expect(prev).toMatchObject({ block: 5, color: 1, reveal: 1 });
  });
});
