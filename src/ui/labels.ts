import { formatBytes, parseSize } from '../core/format';
import type { UploadError } from '../core/types';
import { DEFAULT_ACCEPT, DEFAULT_MAX_SIZE } from '../core/uploader';

export interface Labels {
  idleTitle: string;
  dragTitle: string;
  or: string;
  browse: string;
  /** Text after "or browse ·". null = derive from accept + maxSize. */
  hint: string | null;
  of: string;
  left: (eta: string) => string;
  uploaded: string;
  retry: string;
  remove: string;
  cancel: string;
  previewUnavailable: string;
  error: (error: UploadError) => string;
  // Gallery (multiple files)
  /** Empty-state title when several files can be dropped. */
  idleTitleMultiple: string;
  addMore: string;
  /** Tile waiting for a free upload slot. */
  queued: string;
  summary: (done: number, total: number) => string;
  retryAll: string;
  clear: string;
  maxFiles: (n: number) => string;
}

export const labelsEn: Labels = {
  idleTitle: 'Drop an image to upload',
  dragTitle: 'Drop to upload',
  or: 'or',
  browse: 'browse',
  hint: null,
  of: 'of',
  left: (eta) => `${eta} left`,
  uploaded: 'Uploaded',
  retry: 'Retry',
  remove: 'Remove',
  cancel: 'Cancel upload',
  previewUnavailable: 'Preview unavailable',
  error: (e) => e.message,
  idleTitleMultiple: 'Drop images to upload',
  addMore: 'Add more',
  queued: 'Waiting',
  summary: (done, total) => `${done} of ${total} uploaded`,
  retryAll: 'Retry failed',
  clear: 'Clear all',
  maxFiles: (n) => `up to ${n} files`,
};

export const labelsUz: Labels = {
  idleTitle: 'Rasmni shu yerga tashlang',
  dragTitle: 'Yuklash uchun qo‘yib yuboring',
  or: 'yoki',
  browse: 'tanlang',
  hint: null,
  of: '/',
  left: (eta) => `${eta} qoldi`,
  uploaded: 'Yuklandi',
  retry: 'Qayta urinish',
  remove: 'O‘chirish',
  cancel: 'Bekor qilish',
  previewUnavailable: 'Ko‘rib bo‘lmaydi',
  error: (e) =>
    e.code === 'file-invalid-type'
      ? 'Bu fayl turi qo‘llab-quvvatlanmaydi'
      : e.code === 'file-too-large'
        ? 'Fayl hajmi juda katta'
        : e.code === 'too-many-files'
          ? 'Fayllar soni juda ko‘p'
          : e.message,
  idleTitleMultiple: 'Rasmlarni shu yerga tashlang',
  addMore: 'Yana qo‘shish',
  queued: 'Navbatda',
  summary: (done, total) => `${done} / ${total} yuklandi`,
  retryAll: 'Xatolarni qayta yuklash',
  clear: 'Hammasini o‘chirish',
  maxFiles: (n) => `${n} tagacha fayl`,
};

export const labelsRu: Labels = {
  idleTitle: 'Перетащите изображение сюда',
  dragTitle: 'Отпустите для загрузки',
  or: 'или',
  browse: 'выберите',
  hint: null,
  of: 'из',
  left: (eta) => `осталось ${eta}`,
  uploaded: 'Загружено',
  retry: 'Повторить',
  remove: 'Удалить',
  cancel: 'Отменить',
  previewUnavailable: 'Предпросмотр недоступен',
  error: (e) =>
    e.code === 'file-invalid-type'
      ? 'Этот тип файла не поддерживается'
      : e.code === 'file-too-large'
        ? 'Файл слишком большой'
        : e.code === 'too-many-files'
          ? 'Слишком много файлов'
          : e.message,
  idleTitleMultiple: 'Перетащите изображения сюда',
  addMore: 'Добавить ещё',
  queued: 'В очереди',
  summary: (done, total) => `Загружено ${done} из ${total}`,
  retryAll: 'Повторить неудачные',
  clear: 'Очистить всё',
  maxFiles: (n) => `до ${n} файлов`,
};

const NAMES: Record<string, string> = {
  'image/jpeg': 'JPG',
  'image/jpg': 'JPG',
  'image/png': 'PNG',
  'image/webp': 'WebP',
  'image/gif': 'GIF',
  'image/avif': 'AVIF',
  'image/heic': 'HEIC',
  'image/heif': 'HEIF',
  'image/svg+xml': 'SVG',
  'image/*': 'Images',
};

/** "JPG, PNG or HEIC, up to 25 MB" from an accept string and size limit. */
export function deriveHint(accept: string | undefined, maxSize: number | string | undefined, or = 'or', upTo = 'up to'): string {
  const acc = accept ?? DEFAULT_ACCEPT;
  let types: string[];
  if (acc === DEFAULT_ACCEPT) types = ['JPG', 'PNG', 'HEIC'];
  else {
    types = [];
    for (const raw of acc.split(',')) {
      const t = raw.trim().toLowerCase();
      if (!t) continue;
      const name = NAMES[t] ?? (t.startsWith('.') ? t.slice(1).toUpperCase() : t.split('/')[1]?.toUpperCase() ?? t);
      if (!types.includes(name)) types.push(name);
    }
  }
  const list = types.length > 1 ? `${types.slice(0, -1).join(', ')} ${or} ${types[types.length - 1]}` : (types[0] ?? '');
  const max = parseSize(maxSize ?? DEFAULT_MAX_SIZE);
  return max ? `${list}, ${upTo} ${formatBytes(max)}` : list;
}
