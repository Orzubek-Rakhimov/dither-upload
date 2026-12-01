const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

/** 8_400_000 -> "8.4 MB" (decimal units, like the OS file browsers). */
export function formatBytes(bytes: number, digits = 1): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1000) return `${Math.round(bytes)} B`;
  let i = 0;
  let v = bytes;
  while (v >= 1000 && i < UNITS.length - 1) {
    v /= 1000;
    i++;
  }
  return `${v.toFixed(digits).replace(/\.0+$/, '')} ${UNITS[i]}`;
}

/** Same unit for both numbers: "0.2 of 8.4 MB". */
export function formatProgressBytes(loaded: number, total: number, of = 'of'): string {
  let i = 0;
  let t = total;
  while (t >= 1000 && i < UNITS.length - 1) {
    t /= 1000;
    i++;
  }
  const div = Math.pow(1000, i);
  const l = Math.min(loaded, total) / div;
  const digits = i === 0 ? 0 : 1;
  return `${l.toFixed(digits)} ${of} ${t.toFixed(digits).replace(/\.0+$/, '')} ${UNITS[i]}`;
}

export function formatSpeed(bytesPerSecond: number): string {
  return `${formatBytes(bytesPerSecond)}/s`;
}

/** 6.2 -> "7 s", 75 -> "1 min 15 s" */
export function formatEta(seconds: number | null): string {
  if (seconds == null || !Number.isFinite(seconds)) return '';
  const s = Math.max(0, Math.ceil(seconds));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m < 60) return r ? `${m} min ${r} s` : `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} h ${m % 60} min`;
}

const SIZE_RE = /^\s*(\d+(?:\.\d+)?)\s*(b|kb|mb|gb|kib|mib|gib)?\s*$/i;
const MULT: Record<string, number> = {
  b: 1,
  kb: 1e3,
  mb: 1e6,
  gb: 1e9,
  kib: 1024,
  mib: 1024 ** 2,
  gib: 1024 ** 3,
};

/** "25MB" -> 25_000_000. Numbers pass through. */
export function parseSize(size: number | string | undefined | null): number | undefined {
  if (size == null || size === '') return undefined;
  if (typeof size === 'number') return size;
  const m = SIZE_RE.exec(size);
  if (!m) throw new Error(`dither-upload: cannot parse size "${size}"`);
  return Math.round(parseFloat(m[1]!) * MULT[(m[2] ?? 'b').toLowerCase()]!);
}
