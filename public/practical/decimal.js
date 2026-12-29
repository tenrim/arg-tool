// Use the same decimal representation as the expressions sent to Qalculate.
// Keep the original decimal input (including exponent notation) until the
// final rounding. Bound the scale before constructing powers of ten.
export function scaledDecimals(values) {
  const parts = values.map((value) => {
    const text = String(value).trim();
    const [digits, exponent = '0'] = text.split(/[eE]/);
    if (
      text.length > 1000 ||
      !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text) ||
      Math.abs(Number(exponent)) > 1000
    )
      throw Error('十进制数过长或指数超出计算范围。');
    const [whole, fraction = ''] = digits.split('.');
    return { amount: BigInt(whole + fraction), places: fraction.length - Number(exponent) };
  });
  const scale = Math.max(0, ...parts.map((p) => p.places));
  return {
    integers: parts.map(({ amount, places }) => amount * 10n ** BigInt(scale - places)),
    denominator: 10n ** BigInt(scale),
  };
}

// Check the supplied digits before Number can round a fraction to an integer
// or an out-of-range value to the nearest valid endpoint.
export function decimalInRange(value, min, max, { positive = false, integer = false } = {}) {
  if (
    !['number', 'string'].includes(typeof value) ||
    !String(value).trim() ||
    !Number.isFinite(Number(value))
  )
    return false;
  const {
    integers: [amount, lower, upper],
    denominator,
  } = scaledDecimals([value, min, max]);
  return (
    amount >= lower &&
    amount <= upper &&
    (!positive || amount > 0n) &&
    (!integer || amount % denominator === 0n) &&
    (amount === 0n || Number(value) !== 0)
  );
}

// Both arguments are non-negative integers. The divisor comes directly from
// decimal scaling and unit factors (100 km or 1000 W), hence a power of ten.
export function decimalText(numerator, denominator) {
  const places = String(denominator).length - 1;
  if (!places) return String(numerator);
  const digits = String(numerator).padStart(places + 1, '0');
  const fraction = digits.slice(-places).replace(/0+$/, '');
  return digits.slice(0, -places) + (fraction ? '.' + fraction : '');
}
