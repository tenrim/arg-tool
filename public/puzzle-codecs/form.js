import { Input, Select, Option, Textarea, Field } from '../ui/index.js';
import { codecFields, visibleOption, charset } from './options.js';

export function makeField(prefix, spec, value = spec.value) {
  const id = prefix + '-' + spec.name;
  let control;
  if (spec.choices) {
    control = Select({ id, children: spec.choices.map(([v, label]) => Option(label, v)) });
    if (spec.choices.some(([v]) => v === value)) control.value = value;
    else control.value = spec.value;
  } else if (spec.type === 'checkbox')
    control = Input({ id, type: 'checkbox', attrs: { checked: !!value } });
  else if (spec.type === 'area')
    control = Textarea({ id, rows: 2, value, attrs: { spellcheck: 'false', maxlength: 262144 } });
  else
    control = Input({
      id,
      type: spec.type,
      value,
      attrs: {
        min: spec.min,
        max: spec.max,
        step: spec.type === 'number' ? (spec.step ?? 1) : undefined,
      },
    });
  const field = Field({ label: spec.label, control });
  field.dataset.codecOption = spec.name;
  // Only pair controls whose longest option still fits a phone-size column.
  if (
    spec.type !== 'area' &&
    (!spec.choices ||
      spec.choices.every(([, label]) => label.replace(/[^\x00-\xff]/gu, 'xx').length <= 13))
  )
    field.dataset.codecCompact = '';
  function read() {
    return spec.type === 'checkbox'
      ? control.checked
      : spec.type === 'number'
        ? control.valueAsNumber
        : control.value;
  }
  return { control, field, read };
}
export function parameterForm({
  parent,
  id,
  prefix = id + '-option',
  decode,
  values = {},
  condition = false,
  onChange,
}) {
  const specs = codecFields(id, decode, condition);
  const charsetField =
    !['family-names', 'base-padding'].includes(id) &&
    ![
      'noita-runes',
      'noita-eyes',
      'galactic',
      'fez',
      'tuneic',
      'trunic',
      'dni',
      'animal-flute',
    ].includes(id);
  if (charsetField) specs.push(charset);
  const fields = new Map();
  for (const spec of specs) {
    const field = makeField(prefix, spec, values[spec.name]);
    fields.set(spec.name, field);
    parent.append(field.field);
    values[spec.name] = field.read();
    const update = () => {
      values[spec.name] = field.read();
      sync();
      onChange?.(spec.name, field.control);
    };
    field.control.addEventListener('input', update);
    field.control.addEventListener('change', update);
  }
  function sync() {
    for (const [name, { field }] of fields) {
      field.hidden =
        !visibleOption(id, name, values, decode) ||
        (name === 'charset' &&
          ((values.quantity && values.quantity !== 'bytes') || values.cccMode === 'digits'));
    }
  }
  sync();
  function read() {
    const next = {};
    for (const [name, { field, control, read }] of fields) {
      if (field.hidden) continue;
      if (control.type === 'number' && (!control.value || !control.checkValidity()))
        throw Error('请检查「' + field.textContent + '」的取值范围。');
      next[name] = read();
    }
    return next;
  }
  return {
    values,
    fields,
    read,
    sync,
    dispose() {
      for (const { field } of fields.values()) field.remove();
    },
  };
}
