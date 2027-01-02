/**
 * Money is an integer count of an asset's smallest unit. Never a float.
 *
 * Binary floating point cannot represent most decimal fractions exactly, so a
 * balance held as a float drifts as entries accumulate — and no distributed
 * ledger will accept a fractional value anyway. Every amount in this package is
 * a `Minor`: a whole number of minor units, interpreted against the asset's
 * `decimals`. Gold at 2 decimals stores 12.34 as 1234; wheat at 0 decimals
 * stores 5 as 5.
 */

/** A whole number of an asset's smallest unit. Branded so a raw number cannot pass. */
export type Minor = number & { readonly __brand: 'Minor' };

export class PrecisionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PrecisionError';
  }
}

/** JavaScript integers are exact only to 2^53-1; beyond that, arithmetic lies. */
const MAX_SAFE = Number.MAX_SAFE_INTEGER;

export function minor(value: number): Minor {
  if (!Number.isInteger(value)) {
    throw new PrecisionError(`Minor units must be whole numbers, got ${value}`);
  }
  if (!Number.isSafeInteger(value)) {
    throw new PrecisionError(`${value} exceeds exact integer range`);
  }
  return value as Minor;
}

export const ZERO = minor(0);

/**
 * Parse a human-facing decimal amount into minor units.
 *
 * Rejects anything carrying more precision than the asset allows rather than
 * rounding it: silently rounding a member's balance invents or destroys value,
 * and doing so inside a ledger is indefensible.
 *
 * The check is integer-exact, by decomposing the number's own canonical
 * decimal form (`String(value)`, the shortest digits that round-trip to this
 * exact double) rather than by multiplying. The previous version multiplied
 * and compared against an absolute 1e-9 epsilon, and a float product's
 * representation error outgrows that epsilon around 10^7 minor units —
 * `fromDecimal(1234567.89, 2)` computed 123456788.99999999 and was refused as
 * over-precise while neighbouring mantissas passed. Digits have no epsilon to
 * outgrow, at any magnitude `Minor` can hold. The same exactness removes the
 * old tolerance's quiet rounding: a value within 1e-9 of the grid but not on
 * it (float noise such as `0.1 + 0.2`) is now refused, which is what the
 * contract above always said.
 */
export function fromDecimal(value: number, decimals: number): Minor {
  if (!Number.isFinite(value)) {
    throw new PrecisionError(`Amount must be finite, got ${value}`);
  }
  // Every finite double prints as `-?digits(.digits)?(e±digits)?`.
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(value));
  if (!match) {
    throw new PrecisionError(`Amount must be a decimal number, got ${value}`);
  }
  const [, sign = '', whole = '0', fraction = '', exponent = '0'] = match;
  // Digits to the right of the decimal point once the exponent is applied.
  const places = fraction.length - Number(exponent);
  if (places > decimals) {
    throw new PrecisionError(
      `${value} carries more precision than ${decimals} decimals permit`,
    );
  }
  // An exactly-parsed integer times a non-negative power of ten. `minor()`
  // bounds both the digits and the product to the exact integer range, and
  // IEEE multiplication is correctly rounded, so a product inside that range
  // is the true product.
  const scaled = minor(Number(sign + whole + fraction)) * 10 ** (decimals - places);
  return minor(scaled);
}

/** Render minor units for display. Presentation only — never feed this back in. */
export function toDecimal(value: Minor, decimals: number): number {
  return value / 10 ** decimals;
}

export function add(a: Minor, b: Minor): Minor {
  const sum = a + b;
  if (Math.abs(sum) > MAX_SAFE) {
    throw new PrecisionError('Sum exceeds exact integer range');
  }
  return sum as Minor;
}

export function negate(a: Minor): Minor {
  return (a * -1) as Minor;
}

export function isNegative(a: Minor): boolean {
  return a < 0;
}

export function isZero(a: Minor): boolean {
  return a === 0;
}
