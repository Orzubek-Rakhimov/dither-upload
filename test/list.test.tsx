import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUploadList } from '../src/core/list';
import type { DrawableImage, Transport, TransportContext } from '../src/core/types';
import { DitherPreview, Dropzone, useUploads } from '../src/react/index';
import { bindDropzone } from '../src/ui/dropzone';
import { mountGallery } from '../src/ui/gallery';
import '../src/element/index';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const png = (name: string, size = 100) => new File([new Uint8Array(size)], name, { type: 'image/png' });
const fakeImage = { width: 40, height: 30 } as unknown as DrawableImage;
const flush = async (n = 3) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};

/** Transport where the test resolves/rejects each file's upload by name. */
function controlledTransport() {
  const pending = new Map<string, { ctx: TransportContext; resolve: (v: unknown) => void; reject: (e: unknown) => void }>();
  const started: string[] = [];
  const transport: Transport = (file, ctx) =>
    new Promise((resolve, reject) => {
      started.push(file.name);
      pending.set(file.name, { ctx, resolve, reject });
      ctx.signal.addEventListener('abort', () => {
        pending.delete(file.name);
        reject(new DOMException('aborted', 'AbortError'));
      });
    });
  return {
    transport,
    started,
    running: () => [...pending.keys()],
    progress: (name: string, p: number) => pending.get(name)!.ctx.onProgress(p * 100, 100),
    succeed: (name: string) => {
      pending.get(name)!.resolve({ ok: name });
      pending.delete(name);
    },
    fail: (name: string) => {
      pending.get(name)!.reject(new Error(`boom ${name}`));
      pending.delete(name);
    },
    signal: (name: string) => pending.get(name)?.ctx.signal,
  };
}

function dragEvent(type: string, files: File[] = []) {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'dataTransfer', { value: { types: ['Files'], files, dropEffect: 'none' } });
  Object.assign(e, { clientX: 0, clientY: 0 });
  return e;
}

function stubCanvas() {
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get: (t, k) =>
      k in t ? t[k] : k === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => {},
    set: (t, k, v) => ((t[k] = v), true),
  });
  vi.stubGlobal(
    'ImageData',
    class {
      data: Uint8ClampedArray;
      constructor(public width: number, public height: number) {
        this.data = new Uint8ClampedArray(width * height * 4);
      }
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as never);
}

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16) as unknown as number);
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('createUploadList', () => {
  it('uploads a few at a time, then the rest, with combined progress', async () => {
    const t = controlledTransport();
    const onComplete = vi.fn();
    const list = createUploadList({ transport: t.transport, decode: async () => null, concurrency: 2, onComplete });
    await list.add(['a', 'b', 'c', 'd', 'e'].map((n) => png(`${n}.png`)));

    expect(t.running()).toEqual(['a.png', 'b.png']);
    expect(list.getState().counts).toMatchObject({ uploading: 2, queued: 3 });
    expect(list.getState().status).toBe('uploading');

    t.progress('a.png', 0.5);
    expect(list.getState().progress).toBeCloseTo(50 / 500);

    t.succeed('a.png');
    await flush();
    expect(t.running()).toEqual(['b.png', 'c.png']); // the freed slot went to the next one

    for (const n of ['b', 'c', 'd', 'e']) {
      await flush();
      t.succeed(`${n}.png`);
    }
    await flush();
    expect(list.getState()).toMatchObject({ status: 'success', progress: 1, counts: { success: 5, queued: 0 } });
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(t.started).toEqual(['a.png', 'b.png', 'c.png', 'd.png', 'e.png']); // in order
  });

  it('enforces maxFiles, keeps rejected files out of the count and the queue', async () => {
    const t = controlledTransport();
    const onError = vi.fn();
    const list = createUploadList({ transport: t.transport, decode: async () => null, maxFiles: 3, onError });

    await list.add([png('1.png'), new File(['x'], 'doc.pdf', { type: 'application/pdf' })]);
    expect(list.getState().counts).toMatchObject({ rejected: 1, uploading: 1 });
    expect(list.getState().remaining).toBe(2); // the rejected pdf doesn't use up a slot

    await list.add([png('2.png'), png('3.png'), png('4.png')]);
    expect(list.getState().items.map((i) => i.file.name)).toEqual(['1.png', 'doc.pdf', '2.png', '3.png']);
    expect(list.getState().error?.code).toBe('too-many-files');
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'too-many-files' }), null);
    expect(list.getState().remaining).toBe(0);
    expect(t.started).not.toContain('doc.pdf');

    list.remove(list.getState().items[0]!.id);
    expect(list.getState().remaining).toBe(1);
    expect(list.getState().error).toBeNull();
  });

  it('retries failed files through the queue and cancels on remove', async () => {
    const t = controlledTransport();
    const list = createUploadList({ transport: t.transport, decode: async () => null, concurrency: 1 });
    await list.add([png('a.png'), png('b.png'), png('c.png')]);

    t.fail('a.png');
    await flush();
    t.fail('b.png');
    await flush();
    expect(list.getState().counts).toMatchObject({ error: 2, uploading: 1 });

    list.retryAll();
    expect(t.running()).toEqual(['c.png']); // still one at a time

    const signal = t.signal('c.png')!;
    list.remove(list.getState().items[2]!.id);
    expect(signal.aborted).toBe(true);
    await flush();
    expect(t.running()).toEqual(['a.png']); // a retry took the slot
    t.succeed('a.png');
    await flush();
    expect(t.running()).toEqual(['b.png']);
  });

  it('waits for start() with autoUpload: false', async () => {
    const t = controlledTransport();
    const list = createUploadList({ transport: t.transport, decode: async () => null, autoUpload: false });
    await list.add([png('a.png'), png('b.png')]);
    expect(t.running()).toEqual([]);
    expect(list.getState().counts.queued).toBe(2);
    list.start();
    expect(t.running()).toEqual(['a.png', 'b.png']);
  });

  it('keeps item objects stable across updates', async () => {
    const t = controlledTransport();
    const list = createUploadList({ transport: t.transport, decode: async () => null });
    await list.add([png('a.png')]);
    const before = list.getState().items;
    t.progress('a.png', 0.3);
    expect(list.getState().items).toBe(before);
    await list.add([png('b.png')]);
    expect(list.getState().items[0]).toBe(before[0]);
  });
});

describe('bindDropzone with a list', () => {
  it('adds every dropped file and makes the picker multiple', async () => {
    const t = controlledTransport();
    const list = createUploadList({ transport: t.transport, decode: async () => null });
    const el = document.createElement('div');
    document.body.append(el);
    const b = bindDropzone(el, list);
    el.dispatchEvent(dragEvent('dragenter'));
    expect(list.getState().dragging).toBe(true);
    el.dispatchEvent(dragEvent('drop', [png('a.png'), png('b.png'), png('c.png')]));
    await flush();
    expect(list.getState().dragging).toBe(false);
    expect(list.getState().items).toHaveLength(3);

    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    b.open();
    expect(click).toHaveBeenCalled();
    expect(el.querySelector('input')!.multiple).toBe(true);
    b.destroy();
  });
});

describe('useUploads', () => {
  it('drives a custom grid with per-item previews', async () => {
    stubCanvas();
    const t = controlledTransport();
    let uploads!: ReturnType<typeof useUploads>;
    function App() {
      uploads = useUploads({ transport: t.transport, decode: async () => fakeImage, concurrency: 1 });
      return (
        <Dropzone uploader={uploads} className="zone">
          <ul>
            {uploads.items.map((item) => (
              <li key={item.id} data-name={item.file.name}>
                <DitherPreview uploader={item} />
              </li>
            ))}
          </ul>
          <span className="summary">{`${uploads.counts.success}/${uploads.items.length}`}</span>
        </Dropzone>
      );
    }
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => root.render(<App />));
    const zone = host.querySelector<HTMLElement>('.zone')!;
    expect(zone.querySelector('input')!.multiple).toBe(true);

    await act(async () => {
      zone.dispatchEvent(dragEvent('drop', [png('a.png'), png('b.png')]));
      await flush();
    });
    expect(host.querySelectorAll('li')).toHaveLength(2);
    expect(host.querySelectorAll('canvas')).toHaveLength(2);
    expect(zone.dataset.status).toBe('uploading');
    expect(t.running()).toEqual(['a.png']);

    await act(async () => {
      t.succeed('a.png');
      await flush();
      t.succeed('b.png');
      await flush();
    });
    expect(host.querySelector('.summary')!.textContent).toBe('2/2');
    expect(zone.dataset.status).toBe('success');

    await act(async () => uploads.remove(uploads.items[0]!.id));
    expect(host.querySelectorAll('li')).toHaveLength(1);
    await act(async () => root.unmount());
  });
});

describe('registry: DitherUploadGallery', () => {
  it('uploads several files, summarizes, and removes a tile after its dissolve', async () => {
    stubCanvas();
    const { DitherUploadGallery } = await import('../registry/new-york/dither-upload/dither-upload-gallery');
    const t = controlledTransport();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    await act(async () =>
      root.render(
        // Dissolve long enough to observe mid-way even on a slow machine; reveal short to keep the test fast.
        <DitherUploadGallery transport={t.transport} decode={async () => fakeImage} maxFiles={4} effect={{ removeDuration: 500, minDuration: 30 }} />,
      ),
    );
    expect(host.textContent).toContain('Drag images here');

    const zone = host.querySelector<HTMLElement>('[data-status]')!;
    await act(async () => {
      zone.dispatchEvent(dragEvent('drop', [png('a.png'), png('b.png'), png('c.png')]));
      await flush();
    });
    expect(host.querySelectorAll('[title$=".png"]')).toHaveLength(3);
    expect(host.textContent).toContain('Add more');

    await act(async () => {
      for (const n of ['a', 'b', 'c']) t.succeed(`${n}.png`);
      await new Promise((r) => setTimeout(r, 120));
    });
    expect(host.textContent).toContain('3 of 3 uploaded');

    const removeA = host.querySelector<HTMLButtonElement>('[aria-label="Remove a.png"]')!;
    await act(async () => removeA.click());
    expect(host.querySelectorAll('[title$=".png"]')).toHaveLength(3); // still dissolving
    await act(async () => {
      await new Promise((r) => setTimeout(r, 800));
    });
    expect(host.querySelectorAll('[title$=".png"]')).toHaveLength(2);
    expect(host.textContent).toContain('2 of 2 uploaded');
    await act(async () => root.unmount());
  });
});

describe('mountGallery', () => {
  it('renders a tile per file and the footer summary', async () => {
    stubCanvas();
    const t = controlledTransport();
    const host = document.createElement('div');
    document.body.append(host);
    const g = mountGallery(host, { transport: t.transport, decode: async () => fakeImage, reducedMotion: true, maxFiles: 3 });
    const root = g.element;
    expect(root.hasAttribute('data-empty')).toBe(true);

    root.dispatchEvent(dragEvent('drop', [png('a.png'), png('b.png'), new File(['x'], 'bad.txt', { type: 'text/plain' })]));
    await flush();
    const tiles = () => [...root.querySelectorAll<HTMLElement>('.du-tile')];
    expect(root.hasAttribute('data-empty')).toBe(false);
    expect(tiles().map((x) => x.dataset.phase)).toEqual(['uploading', 'uploading', 'rejected']);
    expect(tiles()[2]!.querySelector('.du-tile-msg')!.textContent).toContain('not a supported file type');

    t.succeed('a.png');
    t.fail('b.png');
    await new Promise((r) => setTimeout(r, 40));
    expect(tiles().map((x) => x.dataset.phase)).toEqual(['done', 'error', 'rejected']);
    expect(root.querySelector('.du-footer-text')!.textContent).toBe('1 of 2 uploaded');
    expect(root.querySelector<HTMLButtonElement>('.du-footer .du-retry')!.hidden).toBe(false); // retry failed

    // Remove (reduced motion: no dissolve, removed right away).
    tiles()[2]!.querySelector<HTMLButtonElement>('.du-tile-remove')!.click();
    expect(tiles()).toHaveLength(2);

    g.list.clear();
    expect(root.hasAttribute('data-empty')).toBe(true);
    g.destroy();
    expect(host.childElementCount).toBe(0);
  });
});

describe('<dither-upload multiple>', () => {
  it('switches to the gallery and emits list events', async () => {
    stubCanvas();
    const t = controlledTransport();
    const el = document.createElement('dither-upload');
    el.setAttribute('multiple', '');
    el.setAttribute('max-files', '5');
    el.transport = t.transport;
    el.options = { decode: async () => null };
    const added = vi.fn();
    el.addEventListener('upload-add', (e) => added((e as CustomEvent).detail.items.length));
    document.body.append(el);

    expect(el.list).not.toBeNull();
    expect(el.uploader).toBeNull();
    expect(el.list!.getOptions().maxFiles).toBe(5);
    await el.list!.add([png('a.png'), png('b.png')]);
    expect(added).toHaveBeenCalledWith(2);

    el.removeAttribute('multiple'); // back to single mode
    expect(el.list).toBeNull();
    expect(el.uploader).not.toBeNull();
  });
});
