// A missing currency is otherwise parsed as a product of unrelated units.
// Identify the request, then require the actual target in the engine output.
const codes = new Set(Intl.supportedValuesOf?.('currency') || ['USD', 'CNY', 'GBP', 'JPY']);
const currencyHint = (s) =>
  codes.has(s.toUpperCase()) || /^(?:RMB|美元|人民币|dollars?|yuan|yen|\p{Sc})$/iu.test(s);
const aliases = (unit) => [unit.name, ...unit.aliases];
// These are output directives, not names of currencies. Other unknown
// targets must not be parsed as products of unrelated units and variables.
const displayFormat =
  /^(?:hex(?:adecimal|\d+)?|bin(?:ary|\d+)?|dec(?:imal)?|oct(?:al)?|duo(?:decimal)?|roman|fraction|mixed|base\s+\d+)$/i;

export function verifyCurrency(output, target) {
  if (
    !target ||
    !aliases(target).some(
      (alias) =>
        output.split(/[^a-zA-Z]+/).includes(alias) ||
        (/^\p{Sc}$/u.test(alias) && output.includes(alias)),
    )
  )
    throw Error('未能确认结果以目标货币计价。请使用「货币单位」中的可用币种。');
}

export function currencyTarget(expression, catalogue) {
  const [source, ...steps] = expression.split(/\s+(?:to|in)\s+|\s*(?:->|→)\s*/i);
  if (!steps.length) return null;
  const units = new Map();
  for (const unit of catalogue().units)
    if (unit.active) for (const alias of aliases(unit)) units.set(alias.toLowerCase(), unit);
  const lookup = (token) => units.get(token.toLowerCase());
  function unsupported() {
    throw Error('当前离线汇率不支持所选货币。请查看「货币单位」中的可用币种。');
  }
  function currency(text) {
    const tokens = text.match(/[a-zA-Z]+|\p{Sc}|人民币|美元/gu) || [];
    // Check complete tokens on both sides, including e.g. USD/day and US$.
    // Prefer the live unit catalogue when an ISO code is also a unit (cup).
    if (tokens.some((token) => !lookup(token) && currencyHint(token))) unsupported();
    return tokens.map(lookup).find((unit) => unit?.currency);
  }
  let expected = currency(source);
  for (const step of steps) {
    const target = step.trim().replace(/^\(([^()]+)\)$/, '$1');
    if (displayFormat.test(target)) continue;
    const unit = currency(target);
    if (expected && !unit) unsupported();
    if (unit) {
      // Preserve valid rate conversions (e.g. EUR/day to FRF/hour).
      // A plain monetary amount cannot silently become a rate.
      if (!lookup(target)?.currency && !(/[\/∕]/.test(source) && /[\/∕]/.test(target)))
        unsupported();
      expected = unit;
    }
  }
  if (expected && /\s+in\s+/i.test(expression))
    throw Error('货币换算请使用 to。当前内核将 in 识别为英寸。');
  return expected || null;
}
