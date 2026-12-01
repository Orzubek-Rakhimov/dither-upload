import type { BarRendererOptions } from '../render/bar';
import type { DitherRendererOptions } from '../render/dither';
import type { HaloRendererOptions } from '../render/halo';

export interface EffectOptions extends DitherRendererOptions {
  /** Shortest time (ms) the reveal takes, even if the upload finishes instantly. Default 1400. */
  minDuration?: number;
  /** Duration (ms) of the dissolve when the file is removed. Default 650. */
  removeDuration?: number;
  halo?: HaloRendererOptions | false;
  bar?: BarRendererOptions;
}

export function shallowEqual(a: object, b: object): boolean {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/**
 * Compares effect options one level deep (plus `halo` / `bar`), so an inline object literal
 * passed on every React render doesn't rebuild the renderers each time.
 */
export function sameEffect(a: EffectOptions | undefined, b: EffectOptions | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const { halo: ha, bar: ba, ...ra } = a;
  const { halo: hb, bar: bb, ...rb } = b;
  const sameNested = (x: object | false | undefined, y: object | false | undefined) =>
    x === y || (typeof x === 'object' && typeof y === 'object' && shallowEqual(x, y));
  return shallowEqual(ra, rb) && sameNested(ha, hb) && sameNested(ba, bb);
}
