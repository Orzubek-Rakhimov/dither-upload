export const CSS = /* css */ `
.du {
  --_ink: var(--du-ink, #1a1917);
  --_paper: var(--du-paper, #f4f1ea);
  --_card: var(--du-card, #ffffff);
  --_muted: var(--du-muted, #8b877e);
  --_border: var(--du-border, #cfcac0);
  --_success: var(--du-success, #2f7d4f);
  --_danger: var(--du-danger, #b4402f);
  --_radius: var(--du-radius, 16px);
  --_gap: var(--du-gap, 6px);
  --_aspect: var(--du-aspect, 16 / 10);
  --_font: var(--du-font, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif);
  --_mono: var(--du-mono, ui-monospace, "SF Mono", "JetBrains Mono", Menlo, Consolas, monospace);
  position: relative;
  display: block;
  box-sizing: border-box;
  background: var(--_card);
  border-radius: var(--_radius);
  padding: var(--_gap);
  box-shadow: 0 0 0 1px rgba(0,0,0,.04), 0 1px 2px rgba(0,0,0,.05), 0 12px 32px -12px rgba(0,0,0,.18);
  font-family: var(--_font);
  color: var(--_ink);
  -webkit-font-smoothing: antialiased;
  text-align: left;
}
.du *, .du *::before, .du *::after { box-sizing: border-box; }
.du-stage {
  position: relative;
  aspect-ratio: var(--_aspect);
  border-radius: calc(var(--_radius) - var(--_gap));
  overflow: hidden;
  background: var(--_paper);
}
.du-stage > canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.du-preview { opacity: 0; }
.du[data-has-file] .du-preview { opacity: 1; }
.du-zone {
  position: absolute; inset: 0;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px;
  padding: 16px;
  border: 1px dashed var(--_border);
  border-radius: inherit;
  cursor: pointer; outline: none;
  transition: border-color .15s, opacity .25s;
}
.du-zone:focus-visible { box-shadow: inset 0 0 0 2px var(--_ink); }
.du[data-phase="dragging"] .du-zone { border-color: var(--_ink); }
.du[data-has-file] .du-zone, .du[data-has-file] .du-halo { opacity: 0; pointer-events: none; }
.du-icon {
  width: 34px; height: 34px; border-radius: 10px; margin-bottom: 8px;
  display: grid; place-items: center;
  background: var(--_card);
  box-shadow: 0 0 0 1px rgba(0,0,0,.05), 0 1px 3px rgba(0,0,0,.08);
  position: relative;
}
.du-title { font-size: 13px; font-weight: 600; letter-spacing: -.01em; position: relative; text-align: center; }
.du-hint { font-size: 11px; color: var(--_muted); position: relative; text-align: center; }
.du[data-phase="invalid"] .du-hint .du-hint-text { color: var(--_danger); }
.du-browse {
  all: unset; cursor: pointer; color: var(--_ink);
  text-decoration: underline; text-underline-offset: 2px; text-decoration-color: var(--_border);
}
.du-browse:focus-visible { outline: 2px solid var(--_ink); outline-offset: 2px; border-radius: 2px; }
.du-noprev {
  position: absolute; inset: 0; display: none; place-items: center;
  font-size: 12px; color: var(--_muted);
}
.du[data-has-file][data-preview="none"] .du-noprev { display: grid; }
.du-meta { display: grid; grid-template-rows: 0fr; transition: grid-template-rows .32s cubic-bezier(.2,.8,.2,1); }
.du[data-has-file] .du-meta { grid-template-rows: 1fr; }
.du-meta-inner { overflow: hidden; min-height: 0; padding: 0 6px; }
.du-row { display: flex; align-items: center; gap: 8px; padding-top: 10px; min-height: 34px; }
.du-name {
  flex: 1; min-width: 0; font-family: var(--_mono); font-size: 12px; font-weight: 500;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.du-rate { font-size: 11px; color: var(--_muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.du-btn {
  all: unset; cursor: pointer; display: none; place-items: center;
  width: 22px; height: 22px; border-radius: 6px; color: var(--_muted);
  transition: background .15s, color .15s;
}
.du-btn:hover { background: rgba(0,0,0,.06); color: var(--_ink); }
.du-btn:focus-visible { outline: 2px solid var(--_ink); outline-offset: 1px; }
.du[data-phase="done"] .du-remove, .du[data-phase="error"] .du-remove { display: grid; }
.du[data-phase="uploading"]:is(:hover, :focus-within) .du-remove { display: grid; }
.du[data-phase="uploading"]:is(:hover, :focus-within) .du-rate { display: none; }
.du-retry { all: unset; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; margin-left: 4px; color: var(--_ink); }
.du-retry[hidden], .du-btn[hidden] { display: none !important; }
.du-retry:focus-visible { outline: 2px solid var(--_ink); outline-offset: 2px; }
.du-sub {
  display: flex; align-items: center; gap: 4px; margin-top: 1px;
  font-size: 11px; color: var(--_muted); font-variant-numeric: tabular-nums; min-height: 16px;
}
.du[data-phase="done"] .du-sub { color: var(--_success); }
.du[data-phase="error"] .du-sub { color: var(--_danger); }
.du-check { display: none; }
.du[data-phase="done"] .du-check { display: inline-block; }
.du-bar { display: block; width: 100%; height: 3px; margin: 9px 0 6px; border-radius: 2px; }
.du-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.du-input { display: none; }
@media (prefers-reduced-motion: reduce) { .du-meta, .du-zone { transition: none; } }

/* ---------- gallery (multiple files) ---------- */
.du-gallery { --_tile: var(--du-tile, 132px); --_tile-aspect: var(--du-tile-aspect, 1); }
.du-empty {
  position: relative; aspect-ratio: var(--_aspect);
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; padding: 16px;
  border-radius: calc(var(--_radius) - var(--_gap)); background: var(--_paper);
  border: 1px dashed var(--_border); cursor: pointer; outline: none; transition: border-color .15s;
}
.du-empty:focus-visible { box-shadow: inset 0 0 0 2px var(--_ink); }
.du-gallery[data-dragging] .du-empty { border-color: var(--_ink); }
.du-gallery[data-dragging] .du-grid { outline: 1px dashed var(--_ink); outline-offset: 2px; }
.du-gallery[data-empty] .du-grid, .du-gallery[data-empty] .du-footer { display: none; }
.du-gallery:not([data-empty]) .du-empty { display: none; }
.du-grid {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(min(var(--_tile), 100%), 1fr)); gap: var(--_gap);
  border-radius: calc(var(--_radius) - var(--_gap));
}
.du-tile {
  position: relative; aspect-ratio: var(--_tile-aspect); overflow: hidden;
  border-radius: calc(var(--_radius) - var(--_gap) - 2px); background: var(--_paper);
}
.du-tile > canvas.du-tile-preview { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.du-tile-bar { position: absolute; left: 8px; right: 8px; bottom: 7px; height: 3px; display: block; transition: opacity .3s; }
.du-tile[data-phase="done"] .du-tile-bar, .du-tile[data-phase="rejected"] .du-tile-bar,
.du-tile[data-phase="leaving"] .du-tile-bar, .du-tile[data-phase="error"] .du-tile-bar { opacity: 0; }
.du-tile-label {
  position: absolute; left: 8px; bottom: 16px; max-width: calc(100% - 16px);
  font-size: 10px; font-family: var(--_mono); color: var(--_muted); background: var(--_card);
  padding: 1px 5px; border-radius: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: none;
}
.du-tile[data-phase="queued"] .du-tile-label { display: block; }
.du-tile-msg {
  position: absolute; inset: 0; display: none; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
  padding: 10px; text-align: center; font-size: 11px; line-height: 1.35; color: var(--_danger);
}
.du-tile[data-phase="rejected"] { background: var(--_card); box-shadow: inset 0 0 0 1px var(--_danger); }
.du-tile[data-phase="rejected"] .du-tile-msg { display: flex; }
.du-tile[data-phase="error"] .du-tile-msg { display: flex; background: color-mix(in srgb, var(--_card) 82%, transparent); }
.du-tile-msg .du-retry { margin: 0; }
.du-tile[data-phase="rejected"] .du-retry { display: none; }
.du-tile-noprev { position: absolute; inset: 0; display: none; place-items: center; padding: 8px; text-align: center; font-size: 11px; color: var(--_muted); }
.du-tile[data-preview="none"]:is([data-phase="uploading"], [data-phase="done"], [data-phase="queued"]) .du-tile-noprev { display: grid; }
.du-tile-remove {
  all: unset; cursor: pointer; position: absolute; top: 6px; right: 6px; width: 22px; height: 22px;
  display: grid; place-items: center; border-radius: 6px; color: var(--_ink);
  background: color-mix(in srgb, var(--_card) 88%, transparent); box-shadow: 0 1px 2px rgba(0,0,0,.12);
  opacity: 0; transition: opacity .15s;
}
.du-tile:is(:hover, :focus-within) .du-tile-remove, .du-tile[data-phase="rejected"] .du-tile-remove, .du-tile[data-phase="error"] .du-tile-remove { opacity: 1; }
@media (hover: none) { .du-tile-remove { opacity: 1; } }
.du-tile-remove:focus-visible { opacity: 1; outline: 2px solid var(--_ink); outline-offset: 1px; }
.du-tile[data-phase="leaving"] .du-tile-remove { display: none; }
.du-tile-check {
  position: absolute; top: 6px; left: 6px; width: 18px; height: 18px; border-radius: 999px; display: none; place-items: center;
  color: var(--_card); background: var(--_success);
}
.du-tile[data-phase="done"] .du-tile-check { display: grid; }
.du-add {
  all: unset; box-sizing: border-box; cursor: pointer; aspect-ratio: var(--_tile-aspect);
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
  border: 1px dashed var(--_border); border-radius: calc(var(--_radius) - var(--_gap) - 2px);
  font-size: 11px; color: var(--_muted); transition: border-color .15s, color .15s;
}
.du-add:hover, .du-gallery[data-dragging] .du-add { border-color: var(--_ink); color: var(--_ink); }
.du-add:focus-visible { outline: 2px solid var(--_ink); outline-offset: 2px; }
.du-add[hidden] { display: none; }
.du-footer { display: flex; align-items: center; gap: 10px; padding: 10px 6px 4px; font-size: 11px; color: var(--_muted); min-height: 30px; font-variant-numeric: tabular-nums; }
.du-footer-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.du-footer-text[data-error] { color: var(--_danger); }
.du-footer .du-retry[hidden] { display: none; }
`;

/**
 * Tailwind v4's layer order (4.1+ adds `properties` first). Declaring it ourselves keeps the order
 * right whichever stylesheet loads first; without Tailwind these are just empty layers.
 */
const TAILWIND_LAYERS = '@layer properties, theme, base, components, utilities;';

/**
 * The stylesheet, optionally inside a cascade layer. In the "components" layer (the default),
 * Tailwind utilities such as `className="rounded-none p-0"` override the built-in styles
 * without `!important`, and Tailwind's preflight in "base" stays below them.
 */
export function getStylesheet(layer: string | false = 'components'): string {
  if (!layer) return CSS;
  return `${layer === 'components' ? TAILWIND_LAYERS + '\n' : ''}@layer ${layer} {\n${CSS}\n}`;
}

const injected = new WeakSet<Document | ShadowRoot>();

/**
 * Insert the stylesheet once into the document or shadow root that hosts `el`.
 * `layer`: cascade layer to put it in, or false for unlayered (wins over any layered CSS).
 * The first uploader mounted into a document decides.
 */
export function injectStyles(el: Element, layer: string | false = 'components'): void {
  const root = el.getRootNode() as Document | ShadowRoot;
  const target: Document | ShadowRoot = root instanceof ShadowRoot || root instanceof Document ? root : document;
  if (injected.has(target)) return;
  injected.add(target);
  const style = document.createElement('style');
  style.setAttribute('data-dither-upload', '');
  style.textContent = getStylesheet(layer);
  if (target instanceof ShadowRoot) target.prepend(style);
  else (target.head ?? target.documentElement).prepend(style);
}
