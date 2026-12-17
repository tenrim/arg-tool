// Shared parameter semantics for page forms and non-UI callers.
// Labels occupy real ingredient slots (Colossus uses indexes up to 56).
// Only the view may skip them. Ingredient.mjs:144–170 excludes group markers.
export const schemas = (operation) => operation.args;
export function optionGroup(option) {
  const name = typeof option === 'object' ? option?.name : option;
  return typeof name === 'string' ? /^\[(\/?)([a-z0-9 ()^-]+)\]$/i.exec(name) : null;
}
export function defaults(operation) {
  const args = schemas(operation).map((arg) => {
    if (arg.type === 'toggleString')
      return { option: arg.toggleValues[0], string: arg.value || '' };
    if (Array.isArray(arg.value)) {
      // The bundled Custom CRC starts with width 0, which is never a checksum.
      const crc = arg.type === 'argSelector' && arg.value.find((v) => v.name === 'CRC-32/ISO-HDLC');
      const initial = arg.value[arg.defaultIndex || 0];
      const option =
        crc || (optionGroup(initial) ? arg.value.find((v) => !optionGroup(v)) : initial);
      return typeof option === 'object'
        ? arg.type.startsWith('editable')
          ? option.value
          : option.name
        : option;
    }
    if (
      arg.type === 'number' &&
      typeof arg.value === 'string' &&
      arg.value.trim() &&
      Number.isFinite(Number(arg.value))
    )
      return Number(arg.value);
    return arg.value ?? '';
  });
  schemas(operation).forEach((arg, i) => {
    if (arg.type.startsWith('populate')) populate(arg, args[i], args);
  });
  return args;
}
export function recipeArgs(operation, saved) {
  const args = defaults(operation);
  const fields = schemas(operation);
  const compact =
    saved.length < args.length &&
    saved.length === fields.filter((arg) => arg.type !== 'label').length;
  let index = 0;
  fields.forEach((arg, i) => {
    if (compact && arg.type === 'label') return;
    const value = saved[index++];
    if (value === undefined || arg.type === 'label') return;
    if (arg.type === 'option' && optionGroup(value) && arg.value.includes(value)) return;
    args[i] = value;
  });
  return args;
}
export function populate(arg, name, args) {
  const selected = arg.value.find((v) => v.name === name);
  if (!selected) return;
  if (Array.isArray(arg.target))
    arg.target.forEach((index, i) => {
      args[index] = selected.value[i];
    });
  else args[arg.target] = selected.value;
}
