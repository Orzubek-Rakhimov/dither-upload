import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { useUploader } from '../src/react/index';
import type { Transport } from '../src/core/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('useUploader', () => {
  it('re-renders through the upload and calls the latest callback', async () => {
    let finish!: (v: unknown) => void;
    const transport: Transport = (_f, ctx) =>
      new Promise((r) => {
        ctx.onProgress(50, 100);
        finish = r;
      });
    const seen: string[] = [];
    let api!: ReturnType<typeof useUploader>;
    let label = 'first';
    function App() {
      api = useUploader({ transport, decode: async () => null, onSuccess: () => seen.push(label) });
      return <span>{`${api.status}:${Math.round(api.progress * 100)}`}</span>;
    }
    const host = document.createElement('div');
    const root = createRoot(host);
    await act(async () => root.render(<App />));
    expect(host.textContent).toBe('idle:0');
    await act(async () => {
      void api.select(new File(['x'], 'a.png', { type: 'image/png' }));
    });
    expect(host.textContent).toBe('uploading:50');
    label = 'second';
    await act(async () => root.render(<App />));
    await act(async () => finish('ok'));
    expect(host.textContent).toBe('success:100');
    expect(seen).toEqual(['second']);
    await act(async () => root.unmount());
  });
});
