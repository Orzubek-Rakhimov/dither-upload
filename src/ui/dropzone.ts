import type { UploadList } from '../core/list';
import type { Uploader, UploadState } from '../core/types';
import { DEFAULT_ACCEPT } from '../core/uploader';

/** A single-file Uploader or a multi-file UploadList. */
export type DropSource = Uploader | UploadList;

export function isUploadList(source: DropSource): source is UploadList {
  return typeof (source as UploadList).add === 'function';
}

/** What the drop zone needs from either kind of source. */
interface Target {
  multiple: boolean;
  accepting(disabled: boolean): boolean;
  accept(): string;
  take(files: FileList | DataTransfer | File[]): void;
  setDragging(d: boolean): void;
}

function toTarget(source: DropSource): Target {
  if (isUploadList(source)) {
    return {
      multiple: true,
      // Always accept while enabled: if the list is full, add() reports `too-many-files`.
      accepting: (disabled) => !disabled,
      accept: () => source.getOptions().accept ?? DEFAULT_ACCEPT,
      take: (files) => void source.add(files),
      setDragging: (d) => source.setDragging(d),
    };
  }
  return {
    multiple: false,
    accepting: (disabled) => canAcceptFile(source.getState(), disabled),
    accept: () => source.getOptions().accept ?? DEFAULT_ACCEPT,
    take: (files) => void source.select(files),
    setDragging: (d) => source.setDragging(d),
  };
}

export interface DropzoneOptions {
  disabled?: boolean;
  /** Element that opens the file picker on click / Enter / Space. Default: the drop target. null = never. */
  clickTarget?: HTMLElement | null;
  /** File input to use for the picker. Default: a hidden one appended to the drop target. */
  input?: HTMLInputElement;
  /** Called with the pointer position (CSS px, relative to `pointerOrigin` or the target) while dragging. */
  onDragPointer?: (x: number, y: number) => void;
  pointerOrigin?: HTMLElement;
}

export interface DropzoneBinding {
  /** Open the native file picker. */
  open(): void;
  update(options: Partial<Pick<DropzoneOptions, 'disabled'>>): void;
  destroy(): void;
}

/** True when a new file may be dropped/picked: nothing selected, or the last one was rejected. */
export function canAcceptFile(s: UploadState, disabled?: boolean): boolean {
  return !disabled && (!s.file || (s.status === 'error' && !s.retryable));
}

function hasFiles(dt: DataTransfer | null): boolean {
  return !!dt && Array.from(dt.types).includes('Files');
}

/**
 * Wire drag & drop, paste, click and keyboard file picking onto any element.
 * Markup and styling stay yours; state goes to the source (`dragging`, `select()` / `add()`).
 * With an UploadList, every dropped/pasted/picked file is added and the picker allows several.
 * Elements inside the target with `data-dropzone-ignore` don't open the picker when clicked.
 */
export function bindDropzone(target: HTMLElement, source: DropSource, options: DropzoneOptions = {}): DropzoneBinding {
  const src = toTarget(source);
  let disabled = !!options.disabled;
  const clickTarget = options.clickTarget === undefined ? target : options.clickTarget;
  const ownInput = !options.input;
  const input = options.input ?? document.createElement('input');
  if (ownInput) {
    input.type = 'file';
    input.hidden = true;
    input.tabIndex = -1;
    input.setAttribute('aria-hidden', 'true');
    target.append(input);
  }

  const accepting = () => src.accepting(disabled);

  const open = () => {
    if (disabled) return;
    input.accept = src.accept();
    input.multiple = src.multiple;
    input.value = '';
    input.click();
  };

  const onInputChange = () => {
    if (input.files?.length) src.take(input.files);
  };
  const onClick = (e: MouseEvent) => {
    if (e.defaultPrevented || !accepting()) return;
    const el = e.target as Element | null;
    if (el === input || el?.closest?.('[data-dropzone-ignore]')) return;
    e.preventDefault();
    open();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.target !== clickTarget || !accepting()) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      open();
    }
  };
  let depth = 0;
  const pointer = (e: DragEvent) => {
    if (!options.onDragPointer) return;
    const r = (options.pointerOrigin ?? target).getBoundingClientRect();
    options.onDragPointer(e.clientX - r.left, e.clientY - r.top);
  };
  const onDragEnter = (e: DragEvent) => {
    if (!hasFiles(e.dataTransfer) || !accepting()) return;
    e.preventDefault();
    depth++;
    pointer(e);
    src.setDragging(true);
  };
  const onDragOver = (e: DragEvent) => {
    if (!hasFiles(e.dataTransfer)) return;
    e.preventDefault();
    const ok = accepting();
    if (e.dataTransfer) e.dataTransfer.dropEffect = ok ? 'copy' : 'none';
    if (ok) pointer(e);
  };
  const onDragLeave = () => {
    if (depth === 0) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) src.setDragging(false);
  };
  const onDrop = (e: DragEvent) => {
    if (!hasFiles(e.dataTransfer)) return;
    e.preventDefault();
    depth = 0;
    src.setDragging(false);
    if (accepting() && e.dataTransfer) src.take(e.dataTransfer);
  };
  const onPaste = (e: ClipboardEvent) => {
    const files = Array.from(e.clipboardData?.files ?? []);
    if (files.length && accepting()) {
      e.preventDefault();
      src.take(src.multiple ? files : files.slice(0, 1));
    }
  };

  input.addEventListener('change', onInputChange);
  clickTarget?.addEventListener('click', onClick);
  clickTarget?.addEventListener('keydown', onKey);
  target.addEventListener('dragenter', onDragEnter);
  target.addEventListener('dragover', onDragOver);
  target.addEventListener('dragleave', onDragLeave);
  target.addEventListener('drop', onDrop);
  target.addEventListener('paste', onPaste);

  return {
    open,
    update(o) {
      if (o.disabled !== undefined) disabled = !!o.disabled;
    },
    destroy() {
      input.removeEventListener('change', onInputChange);
      clickTarget?.removeEventListener('click', onClick);
      clickTarget?.removeEventListener('keydown', onKey);
      target.removeEventListener('dragenter', onDragEnter);
      target.removeEventListener('dragover', onDragOver);
      target.removeEventListener('dragleave', onDragLeave);
      target.removeEventListener('drop', onDrop);
      target.removeEventListener('paste', onPaste);
      if (depth > 0) src.setDragging(false);
      if (ownInput) input.remove();
    },
  };
}
