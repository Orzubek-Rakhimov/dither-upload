# dither-upload

**[Live demo](https://orzubek-rakhimov.github.io/dither-upload/)** · [React + shadcn/ui demo](https://orzubek-rakhimov.github.io/dither-upload/shadcn.html) · [npm](https://www.npmjs.com/package/dither-upload)

Framework-agnostic image uploader where the preview **dithers in as the bytes go up**: coarse 1-bit blocks → grayscale → colour dither → crisp image, in glitchy regions that resolve at different speeds. It also has a dot-matrix halo that follows the dragged file, a dithered progress bar, and a dissolve when the file is removed.

- **Headless core**: state machine, validation, speed/ETA, abort and retry. It has no DOM dependency.
- **Pluggable transports**: multipart XHR (with real upload progress), presigned PUT/POST (S3, R2, GCS, MinIO), a simulated network for demos, or your own.
- **Ready-made UI**: `mountUploader(el, options)`, the `<dither-upload>` Web Component, or React (`<DitherUpload>` / `useUploader`).
- **Canvas 2D renderers** are exported separately, so you can put the effect on any canvas.
- Zero runtime dependencies. Labels ship in English, Uzbek and Russian.

```bash
npm i dither-upload
```

## Web Component (works in plain HTML, Laravel Blade, Vue, Svelte...)

```html
<script type="module">import 'dither-upload/element';</script>

<dither-upload endpoint="/api/upload" field-name="image" max-size="25MB" locale="uz"></dither-upload>

<script>
  document.querySelector('dither-upload').addEventListener('upload-success', (e) => {
    console.log(e.detail.response); // whatever your server returned
  });
</script>
```

| Attribute | Default | |
|---|---|---|
| `endpoint` | — | POST target (multipart) |
| `method` | `POST` | `POST` / `PUT` / `PATCH` |
| `field-name` | `file` | multipart field |
| `accept` | `image/*,.heic,.heif` | same syntax as `<input accept>` |
| `max-size` | `25MB` | number of bytes or `"10MB"` |
| `headers` | — | JSON, e.g. `'{"Authorization":"Bearer …"}'` |
| `with-credentials` | off | send cookies cross-origin |
| `locale` | `en` | `en` · `uz` · `ru` |
| `aspect-ratio` | `16 / 10` | preview box |
| `disabled` | off | |
| `multiple` | off | gallery of many files (see [Multiple files](#multiple-files)) |
| `max-files` | — | with `multiple` |
| `concurrency` | `3` | with `multiple`: uploads at once |
| `tile-size` | `132px` | with `multiple`: smallest tile width |

If the page has `<meta name="csrf-token">` (Laravel), the element sends it as `X-CSRF-TOKEN` automatically.

Events (all `CustomEvent`, bubbling and composed): `upload-select`, `upload-start`, `upload-progress`, `upload-success`, `upload-error`, `upload-remove`.

Properties: `el.transport = …` (overrides `endpoint`), `el.options = { labels, effect, validate, decode, … }`, `el.uploader`, `el.open()`, `el.clear()`.

## Vanilla

```ts
import { mountUploader, xhrTransport } from 'dither-upload';

const ui = mountUploader(document.getElementById('avatar')!, {
  transport: xhrTransport({ url: '/api/upload', headers: { 'X-CSRF-TOKEN': token } }),
  maxSize: '10MB',
  onSuccess: (res) => console.log(res),
});
// ui.open(), ui.update({ disabled: true }), ui.destroy()
```

## React

```tsx
import { DitherUpload } from 'dither-upload/react';
import { xhrTransport } from 'dither-upload';

const transport = xhrTransport({ url: '/api/upload' });

<DitherUpload transport={transport} maxSize="25MB" onSuccess={(res) => setImageId(res.id)} />;
```

Callbacks and `effect` can change on every render without remounting. Use a `ref` to get `open()`, `clear()` and `uploader`.

### Your own drop zone, same effect

`<DitherUpload>` is the ready-made version. To design the drop zone yourself, compose the pieces it is built from. They're unstyled, so you can use Tailwind or any CSS:

```tsx
import { useUploader, useReveal, Dropzone, DitherPreview, DitherBar } from 'dither-upload/react';

function AvatarUpload() {
  const up = useUploader({ transport, maxSize: '5MB' });
  const revealed = useReveal(up, (f) => f.progress >= 0.999); // re-renders only when this flips

  return (
    <Dropzone
      uploader={up}
      className="relative aspect-square w-40 rounded-full border-2 border-dashed data-[dragging]:border-primary"
    >
      {({ state, accepting }) => (
        <>
          <DitherPreview uploader={up} className="absolute inset-0 size-full rounded-full bg-muted text-foreground" />
          {accepting && <span className="absolute inset-0 grid place-items-center text-sm">Drop a photo</span>}
          {state.status === 'success' && revealed && <span>Done</span>}
        </>
      )}
    </Dropzone>
  );
}
```

| Piece | What it does |
|---|---|
| `useUploader(options)` | State (`status`, `progress`, `speed`, `eta`, `file`, `error`, …) and actions (`select`, `remove`, `retry`, …). |
| `<Dropzone>` | Handles drag and drop, paste, click and keyboard. Sets `data-dragging`, `data-accepting`, `data-disabled` and `data-status` for styling. `noClick` turns off click-to-open, so you can call `open()` (via `ref`, or the render prop) from your own button. Clicks on children marked `data-dropzone-ignore` don't open the picker. |
| `<DitherPreview>` | Canvas with the reveal and the remove dissolve. Size it with CSS. Ink is the CSS `color` (or `--du-ink`), paper is the `background-color` (or `--du-paper`). |
| `<DitherBar>` | The dithered progress bar, in sync with the preview. Its color is the CSS `color`. |
| `useReveal(up, select)` | Reads the animation: `progress` and `leaving` (true while the dissolve plays). |

Without React, the same pieces are `bindDropzone(el, uploader)`, `createReveal(uploader)` and `createDitherRenderer(canvas)` from `dither-upload`.

## Multiple files

Every file gets its own uploader and its own dither reveal. Uploads run a few at a time (`concurrency`, default 3), and the rest wait in a queue.

```html
<dither-upload multiple max-files="12" endpoint="/api/upload"></dither-upload>
```

```tsx
import { DitherGallery } from 'dither-upload/react';

<DitherGallery transport={transport} maxFiles={12} onComplete={(s) => console.log(s.counts)} />;
```

Vanilla: `mountGallery(el, { transport, maxFiles })`. Your own UI (React):

```tsx
import { useUploads, useUploadState, Dropzone, DitherPreview } from 'dither-upload/react';

const uploads = useUploads({ transport, maxFiles: 12, concurrency: 3 });

<Dropzone uploader={uploads} className="grid grid-cols-4 gap-2 data-[dragging]:outline-dashed">
  {uploads.items.map((item) => (
    <DitherPreview key={item.id} uploader={item} className="aspect-square bg-muted text-foreground" />
  ))}
</Dropzone>
<p>{uploads.counts.success} of {uploads.items.length} · {Math.round(uploads.progress * 100)}%</p>
```

- `useUploads` returns `items`, `status` (overall), `progress` (weighted by file size), `speed`, `counts` (`queued`/`uploading`/`success`/`error`/`rejected`), `remaining`, `error` (e.g. `too-many-files`), and the actions `add`, `remove`, `retry`, `retryAll`, `clear`, `move` and `start`.
- Each `item` works with all the single-file pieces: `<DitherPreview uploader={item}>`, `<DitherBar uploader={item}>`, `useReveal(item, …)`, and `useUploadState(item)` (re-renders only when that file changes).
- Files rejected by `accept`/`maxSize`/`validate` stay in the list with their error, but they don't upload and don't count toward `maxFiles`.
- To keep memory flat, previews are decoded at most 1024 px on the long side (`previewSize`) and two at a time. Tiles that are off screen skip drawing.
- Headless, no DOM: `createUploadList(options)` from `dither-upload`.

## shadcn/ui

The ready-made component works with shadcn's theme variables:

```css
.my-uploader {
  --du-ink: var(--foreground);
  --du-paper: var(--muted);
  --du-card: var(--card);
  --du-border: var(--border);
  --du-muted: var(--muted-foreground);
  --du-danger: var(--destructive);
  --du-radius: var(--radius);
}
```

Colors can be any CSS color, including the `oklch()` values Tailwind v4 uses. Light/dark switches (`.dark` on `<html>`, next-themes, or the OS setting) are picked up automatically.

You can also get the component as source code in your project, built from the pieces above with your `Button`, `cn` and Tailwind tokens:

```bash
npx shadcn@latest add https://orzubek-rakhimov.github.io/dither-upload/r/dither-upload.json          # single image
npx shadcn@latest add https://orzubek-rakhimov.github.io/dither-upload/r/dither-upload-gallery.json  # multiple images
```

(Maintainers: `pnpm registry:build` writes `public/r/*.json` from [registry.json](registry.json). The Pages workflow publishes it with the demos on every push to `main`.)

## Transports

```ts
xhrTransport({ url, method, fieldName, headers, data, withCredentials, timeout, parseResponse })
//   url / headers / data can be async functions of the file (fresh tokens, per-file paths)

presignedTransport(async (file) => {
  const { url, key } = await api.post('/uploads/presign', { name: file.name, type: file.type });
  return { url, method: 'PUT', result: { key } };   // result ends up in state.response
})

simulatedTransport({ bytesPerSecond: 1.5e6, jitter: 0.6, failRate: 0, fakeSize })
```

A custom transport is just a function:

```ts
const transport: Transport = (file, { onProgress, signal }) => { /* …resolve(response) / reject(error) */ };
```

Server errors in the common shapes (`{message}`, `{error}`, Laravel's `{errors: {field: [msg]}}`) are shown as the error text.

## Theming

Set CSS custom properties on the element or any ancestor:

```css
dither-upload, .my-uploader {
  --du-ink: #111;        /* 1-bit/gray stages, halo, bar */
  --du-paper: #f4f1ea;   /* unrevealed background */
  --du-card: #fff;
  --du-muted: #8b877e;
  --du-border: #cfcac0;
  --du-success: #2f7d4f;
  --du-danger: #b4402f;
  --du-radius: 16px;
  --du-aspect: 16 / 10;
  --du-font: system-ui;
  --du-mono: ui-monospace;
}
```

The built-in stylesheet is in the CSS layer `components`, so Tailwind utilities passed as `className` override it without `!important`. If your site has unlayered global rules for `button` (Bootstrap, for example) that leak into the uploader, pass `cssLayer: false` to make the built-in styles unlayered. The Web Component uses Shadow DOM, so page styles can't affect it.

To tune the effect, pass `effect` (`mountUploader`/React props, or `el.options` on the Web Component):

```ts
effect: {
  pixelSize: 2,        // CSS px per finest dither cell
  spread: 0.14,        // how far regions run ahead of each other
  minDuration: 1400,   // reveal never faster than this, even on instant uploads
  removeDuration: 650, // dissolve on remove
  sharpenFrom: 0.86,   // when the crisp image scans in
  stage: (q) => ({ block, levels, color, reveal }), // fully restyle the progression
  halo: { radius: 90, spacing: 6 } /* or false */,
}
```

`prefers-reduced-motion` is respected: the image appears without the animated reveal.

## The effect on its own

```ts
import { createDitherRenderer } from 'dither-upload';

const r = createDitherRenderer(canvas, { ink: '#111', paper: '#eee' });
r.setImage(await createImageBitmap(blob));
r.render(0.4); // any progress 0..1, e.g. for image *downloads* or scroll effects
```

## Notes

- HEIC: Safari decodes it. Other browsers still upload it but show "Preview unavailable". Plug in a decoder (e.g. `heic2any`) via `decode: async (file) => …`.
- Paste works when the uploader has focus. The drop zone is keyboard-operable, and status changes are announced to screen readers.

## Develop

```bash
pnpm install
pnpm build         # dist/ (ESM + CJS + types)
pnpm test          # vitest
pnpm demo          # demo/dist/index.html (Web Component) and demo/dist/shadcn.html (React + shadcn/ui,
                   #   Tailwind v4, light/dark + accent colors). Simulated network, speed/fail controls.
```
