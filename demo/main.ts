import '../src/element/index';
import { simulatedTransport } from '../src/index';
import type { DitherUploadElement } from '../src/element/index';
import { sampleFile, sampleFiles } from './sample';

const el = document.querySelector('dither-upload:not([multiple])') as DitherUploadElement;
const gallery = document.querySelector('#gallery') as DitherUploadElement;
const speed = document.querySelector<HTMLInputElement>('#speed')!;
const speedOut = document.querySelector<HTMLOutputElement>('#speed-out')!;
const fail = document.querySelector<HTMLInputElement>('#fail')!;
const locale = document.querySelector<HTMLSelectElement>('#locale')!;
const log = document.querySelector<HTMLPreElement>('#log')!;

function applyTransport() {
  const mbps = parseFloat(speed.value);
  speedOut.textContent = `${mbps.toFixed(1)} MB/s`;
  el.transport = gallery.transport = simulatedTransport({
    bytesPerSecond: mbps * 1e6,
    failRate: fail.checked ? 1 : 0,
    // Small sample files are "inflated" so the reveal plays out like a real 8 MB photo.
    fakeSize: 8_400_000,
  });
}
speed.addEventListener('input', applyTransport);
fail.addEventListener('change', applyTransport);
locale.addEventListener('change', () => {
  el.setAttribute('locale', locale.value);
  gallery.setAttribute('locale', locale.value);
});
applyTransport();

for (const type of ['upload-start', 'upload-success', 'upload-error', 'upload-remove'] as const) {
  el.addEventListener(type, (e) => {
    const d = (e as CustomEvent).detail;
    const info = d?.error?.message ?? d?.file?.name ?? '';
    log.textContent = `${new Date().toLocaleTimeString()}  ${type}  ${info}\n` + log.textContent;
  });
}

document.querySelector('#sample')!.addEventListener('click', async () => {
  el.clear();
  await el.uploader?.select(await sampleFile());
});

document.querySelector('#samples')!.addEventListener('click', async () => {
  await gallery.list?.add(await sampleFiles(6));
});

Object.assign(window, { demo: { el, gallery, sampleFile, sampleFiles } });
