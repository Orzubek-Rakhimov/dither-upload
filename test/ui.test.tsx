import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DrawableImage, Transport, TransportContext } from '../src/core/types';
import { createUploader } from '../src/core/uploader';
import { DitherBar, DitherPreview, Dropzone, useUploader } from '../src/react/index';
import { bindDropzone } from '../src/ui/dropzone';
import { mountUploader } from '../src/ui/mount';
import { createReveal } from '../src/ui/reveal';
import { getStylesheet } from '../src/ui/styles';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const png = (name = 'a.png') => new File([new Uint8Array(10)], name, { type: 'image/png' });
const fakeImage = { width: 40, height: 30 } as unknown as DrawableImage;

/** Transport that hands control to the test. */
function manualTransport() {
  let ctx!: TransportContext;
  let finish!: (v: unknown) => void;
  const transport: Transport = (_f, c) =>
    new Promise((r) => {
      ctx = c;
      finish = r;
    });
  return { transport, progress: (p: number) => ctx.onProgress(p * 100, 100), finish: (v: unknown = 'ok') => finish(v) };
}

/** A DragEvent-like event carrying files (jsdom has no DataTransfer). */
function dragEvent(type: string, files: File[] = []) {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'dataTransfer', { value: { types: ['Files'], files, dropEffect: 'none' } });
  Object.assign(e, { clientX: 0, clientY: 0 });
  return e;
}

/** jsdom has no canvas; give renderers a do-nothing 2D context. */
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
  return vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as never);
}

const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16) as unknown as number);
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('createReveal', () => {
  it('follows progress, swaps images per file and dissolves on remove', async () => {
    const m = manualTransport();
    const up = createUploader({ transport: m.transport, decode: async () => fakeImage });
    const reveal = createReveal(up, { reducedMotion: true });

    void up.select(png('one.png'));
    await flush();
    expect(reveal.get().image).toBe(fakeImage);
    const seed = reveal.get().seed;
    expect(seed).toBeTypeOf('number');

    m.progress(0.5);
    await new Promise((r) => setTimeout(r, 40));
    expect(reveal.get().progress).toBeCloseTo(0.5);

    // A new file must not keep showing the previous image while its own preview decodes.
    const other = createUploader({ transport: m.transport, decode: () => new Promise(() => {}) });
    const r2 = createReveal(other, { reducedMotion: true });
    void other.select(png('first.png'));
    await flush();
    void other.select(png('second.png'));
    expect(r2.get().image).toBeNull();
    r2.destroy();

    up.remove();
    expect(reveal.get().leaving).toBe(true);
    expect(reveal.get().image).toBe(fakeImage); // kept for the dissolve
    await new Promise((r) => setTimeout(r, 40));
    expect(reveal.get()).toMatchObject({ leaving: false, image: null, progress: 0 });
    reveal.destroy();
  });
});

describe('bindDropzone', () => {
  it('selects dropped files only while accepting, and tracks dragging', async () => {
    const m = manualTransport();
    const up = createUploader({ transport: m.transport, decode: async () => null });
    const el = document.createElement('div');
    document.body.append(el);
    const b = bindDropzone(el, up);

    el.dispatchEvent(dragEvent('dragenter'));
    expect(up.getState().dragging).toBe(true);
    el.dispatchEvent(dragEvent('drop', [png('dropped.png')]));
    expect(up.getState().dragging).toBe(false);
    await flush();
    expect(up.getState().file?.name).toBe('dropped.png');
    expect(up.getState().status).toBe('uploading');

    // Busy: a second drop is ignored.
    el.dispatchEvent(dragEvent('drop', [png('ignored.png')]));
    await flush();
    expect(up.getState().file?.name).toBe('dropped.png');

    b.destroy();
    expect(el.querySelector('input')).toBeNull();
  });

  it('does not open the picker from data-dropzone-ignore children or when disabled', () => {
    const up = createUploader({ transport: manualTransport().transport, decode: async () => null });
    const el = document.createElement('div');
    const ignored = document.createElement('button');
    ignored.setAttribute('data-dropzone-ignore', '');
    el.append(ignored);
    document.body.append(el);
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    const b = bindDropzone(el, up);

    ignored.click();
    expect(click).not.toHaveBeenCalled();
    el.click();
    expect(click).toHaveBeenCalledTimes(1);
    b.update({ disabled: true });
    el.click();
    expect(click).toHaveBeenCalledTimes(1);
    b.destroy();
  });
});

describe('React building blocks', () => {
  it('Dropzone + DitherPreview + DitherBar render, expose state attributes and clean up', async () => {
    stubCanvas();
    const m = manualTransport();
    let api!: ReturnType<typeof useUploader>;
    function App() {
      api = useUploader({ transport: m.transport, decode: async () => null });
      return (
        <Dropzone uploader={api} className="zone">
          {({ accepting }) => (
            <>
              <span className="state">{accepting ? 'ready' : 'busy'}</span>
              <DitherPreview uploader={api} effect={{ pixelSize: 2 }} className="preview" />
              <DitherBar uploader={api} className="bar" />
            </>
          )}
        </Dropzone>
      );
    }
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => root.render(<App />));

    const zone = host.querySelector<HTMLDivElement>('.zone')!;
    expect(zone.getAttribute('role')).toBe('button');
    expect(zone.dataset.status).toBe('idle');
    expect(zone.hasAttribute('data-accepting')).toBe(true);
    expect(host.querySelectorAll('canvas')).toHaveLength(2);

    await act(async () => void zone.dispatchEvent(dragEvent('dragenter')));
    expect(zone.hasAttribute('data-dragging')).toBe(true);

    await act(async () => {
      zone.dispatchEvent(dragEvent('drop', [png('photo.png')]));
      await flush();
    });
    expect(zone.hasAttribute('data-dragging')).toBe(false);
    expect(zone.dataset.status).toBe('uploading');
    expect(host.querySelector('.state')!.textContent).toBe('busy');

    await act(async () => {
      m.progress(1);
      m.finish();
      await flush();
    });
    expect(zone.dataset.status).toBe('success');

    await act(async () => root.unmount());
    expect(host.innerHTML).toBe('');
  });
});

describe('mountUploader (built on the shared pieces)', () => {
  it('walks through the phases and dissolves on remove', async () => {
    stubCanvas();
    const m = manualTransport();
    const host = document.createElement('div');
    document.body.append(host);
    const ui = mountUploader(host, { transport: m.transport, decode: async () => fakeImage, reducedMotion: true });
    const root = ui.element;
    expect(root.dataset.phase).toBe('idle');

    root.dispatchEvent(dragEvent('dragenter'));
    expect(root.dataset.phase).toBe('dragging');
    root.dispatchEvent(dragEvent('drop', [png('cat.png')]));
    await flush();
    expect(root.dataset.phase).toBe('uploading');
    expect(root.querySelector('.du-name')!.textContent).toBe('cat.png');

    m.progress(1);
    m.finish();
    await new Promise((r) => setTimeout(r, 40));
    expect(root.dataset.phase).toBe('done');

    // Effect changes rebuild the renderers without losing the state.
    ui.update({ effect: { pixelSize: 3 } });
    expect(root.dataset.phase).toBe('done');

    ui.uploader.remove();
    expect(root.dataset.phase).toBe('leaving');
    await new Promise((r) => setTimeout(r, 40));
    expect(root.dataset.phase).toBe('idle');

    ui.destroy();
    expect(host.childElementCount).toBe(0);
  });
});

describe('stylesheet', () => {
  it('goes into the Tailwind components layer by default', () => {
    const css = getStylesheet();
    expect(css.startsWith('@layer properties, theme, base, components, utilities;')).toBe(true);
    expect(css).toContain('@layer components {');
    expect(getStylesheet(false)).not.toContain('@layer');
    expect(getStylesheet('vendor')).toMatch(/^@layer vendor \{/);
  });
});
