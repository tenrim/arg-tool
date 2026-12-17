import { CHEF_OPERATION_PAIRS } from '../capabilities/registry.js';
// Both discovery and explicit result reversal use the same declared real pairs.
export const INVERSES = Object.freeze(
  Object.fromEntries(
    CHEF_OPERATION_PAIRS.flatMap(([a, b]) => [
      [a, b],
      [b, a],
    ]),
  ),
);
// GCHQ/CyberChef 11b86fec, operations/GOSTEncrypt.mjs:100 and
// GOSTKeyWrap.mjs:90: input and output describe opposite sides of the operation.
function oppositeFormat(name) {
  const match = /^(input|output)( type| format| units)?$/i.exec(name);
  return (
    match &&
    (match[1].toLowerCase() === 'input' ? 'output' : 'input') + (match[2] || '').toLowerCase()
  );
}
export function inverseArgs(
  source,
  target,
  args,
  schemas,
  defaults,
  { draft = defaults(target), formatsOnly = false, keepFormats = false } = {},
) {
  const result = structuredClone(draft);
  const previous = schemas(source);
  schemas(target).forEach((arg, i) => {
    const opposite = oppositeFormat(arg.name);
    if (opposite ? keepFormats : formatsOnly) return;
    const n = previous.findIndex(
      (a) =>
        a.type === arg.type && (opposite ? a.name.toLowerCase() === opposite : a.name === arg.name),
    );
    if (n < 0) return;
    const value = args[n];
    if (
      ['option', 'argSelector', 'populateOption', 'populateMultiOption'].includes(arg.type) &&
      Array.isArray(arg.value) &&
      !arg.value.some((option) => (typeof option === 'object' ? option.name : option) === value)
    )
      return;
    if (
      arg.type === 'number' &&
      (!Number.isFinite(value) ||
        (arg.min !== undefined && value < arg.min) ||
        (arg.max !== undefined && value > arg.max) ||
        (arg.integer && !Number.isInteger(value)))
    )
      return;
    if (arg.type === 'toggleString' && !arg.toggleValues.includes(value?.option)) return;
    result[i] = structuredClone(value);
  });
  return result;
}
