import {
  element as uiElement,
  Option as uiOption,
  Box,
  Field,
  CheckGroup,
  uid,
  Disclosure,
  FormGrid,
} from '../ui/index.js';
import { parameterName, optionName, operationName } from '../cyberchef-i18n.js';
import { schemas, defaults, populate, optionGroup } from './parameter-model.js';
export { schemas, defaults, populate, recipeArgs, optionGroup } from './parameter-model.js';
const elem = uiElement;

export function renderParameters(fields, definition, step, onChange) {
  const expanded = fields.querySelector('.ct-advanced')?.open || false;
  fields.replaceChildren();
  let refreshSummary = () => {};
  const args = schemas(definition);
  let checks;
  args.forEach((arg, i) => {
    if (arg.type === 'label') return;
    const composite = arg.type === 'toggleString' || arg.type.startsWith('editable');
    const field = Field({
      tag: composite ? 'div' : 'label',
      className: 'chef-arg',
      label: parameterName(arg.name),
      span: composite ? 'wide' : undefined,
    });
    field.dataset.arg = i;
    if (composite) {
      field.classList.add('chef-composite');
      field.firstChild.id = uid('parameter-label');
      field.setAttribute('role', 'group');
      field.setAttribute('aria-labelledby', field.firstChild.id);
    }
    let control;
    const change = (value) => {
      step.args[i] = value;
      onChange();
      refreshSummary();
      if (arg.type === 'argSelector') visibility();
      if (arg.type.startsWith('populate')) {
        populate(arg, value, step.args);
        renderParameters(fields, definition, step, onChange);
      }
    };
    if (arg.type === 'boolean') {
      control = elem('input');
      control.type = 'checkbox';
      control.checked = !!step.args[i];
      control.onchange = () => change(control.checked);
      field.classList.add('chef-check');
    } else if (arg.type === 'toggleString') {
      const row = elem('div', undefined, 'chef-toggle-string'),
        format = elem('select'),
        value = elem('input');
      value.type = 'text';
      for (const option of arg.toggleValues) format.append(uiOption(optionName(option), option));
      format.value = step.args[i]?.option || arg.toggleValues[0];
      value.value = step.args[i]?.string || '';
      value.setAttribute('aria-label', `${operationName(step.op)} ${parameterName(arg.name)}`);
      format.setAttribute('aria-label', `${operationName(step.op)} ${parameterName(arg.name)}格式`);
      value.oninput = () => change({ option: format.value, string: value.value });
      format.onchange = () => change({ option: format.value, string: value.value });
      row.append(format, value);
      control = row;
    } else if (
      ['option', 'argSelector', 'populateOption', 'populateMultiOption'].includes(arg.type)
    ) {
      control = elem('select');
      let group;
      for (const option of arg.value) {
        const marker = optionGroup(option);
        if (marker) {
          group = null;
          if (!marker[1]) {
            group = elem('optgroup');
            group.label = optionName(marker[2]);
            control.append(group);
          }
          continue;
        }
        const name = typeof option === 'object' ? option.name : String(option);
        (group || control).append(uiOption(optionName(name), name));
      }
      control.value = String(step.args[i]);
      control.onchange = () => change(control.value);
    } else {
      // Only upstream multiline text/byte arguments need an editor. String
      // fields (names, emails, passwords, separators) stay on one line.
      const multiline =
        ['text', 'binaryString'].includes(arg.type) ||
        arg.name === 'Text' ||
        (typeof step.args[i] === 'string' && /[\r\n]/.test(step.args[i]));
      control = elem(multiline ? 'textarea' : 'input');
      if (control.tagName === 'INPUT')
        control.type =
          arg.type === 'number'
            ? 'number'
            : /password|passphrase/i.test(arg.name)
              ? 'password'
              : 'text';
      if (control.tagName === 'TEXTAREA') {
        control.rows = 3;
        field.dataset.span = 'full';
      }
      control.value = step.args[i] ?? '';
      if (arg.type === 'number') {
        control.step = arg.integer ? '1' : 'any';
        for (const key of ['min', 'max']) if (arg[key] !== undefined) control[key] = arg[key];
      }
      if (arg.type.startsWith('editable')) {
        const choices = elem('select');
        choices.setAttribute('aria-label', `${parameterName(arg.name)}预设`);
        const placeholder = uiOption('选择预设…', '');
        placeholder.disabled = true;
        choices.append(placeholder);
        for (const option of arg.value) {
          const item = uiOption(optionName(option.name), option.value);
          // Older presets stored '' for both custom text and a real empty delimiter.
          // Only a newly saved, explicit empty option is safe to restore.
          if (option.value === '') item.dataset.presetValue = 'empty:' + option.name;
          choices.append(item);
        }
        choices.onchange = () => {
          if (choices.selectedIndex <= 0) return;
          control.value = choices.value;
          change(control.value);
        };
        field.append(choices);
      }
      control.oninput = () =>
        change(arg.type === 'number' ? parseFloat(control.value) : control.value);
    }
    if (control.tagName !== 'DIV')
      control.setAttribute('aria-label', `${operationName(step.op)} ${parameterName(arg.name)}`);
    if (!composite) {
      control.id = uid('parameter');
      field.htmlFor = control.id;
    }
    if (arg.type.startsWith('editable')) {
      const choices = field.querySelector('select');
      const syncPreset = () => {
        choices.selectedIndex = 1 + arg.value.findIndex((option) => option.value === control.value);
      };
      control.addEventListener('input', syncPreset);
      syncPreset();
      field.append(Box({ className: 'chef-editable-value', children: [choices, control] }));
    } else field.append(control);
    if (arg.type === 'boolean') {
      if (!checks) {
        checks = CheckGroup();
        fields.append(checks);
      }
      checks.append(field);
    } else {
      checks = null;
      fields.append(field);
    }
  });
  function visibility() {
    const labels = new Map(
      [...fields.querySelectorAll('[data-arg]')].map((field) => [+field.dataset.arg, field]),
    );
    for (const field of labels.values()) field.hidden = false;
    args.forEach((arg, i) => {
      if (arg.type === 'argSelector') {
        const option = arg.value.find((v) => v.name === step.args[i]);
        for (const n of option?.off || []) if (labels.has(n)) labels.get(n).hidden = true;
        for (const n of option?.on || []) if (labels.has(n)) labels.get(n).hidden = false;
      }
    });
  }
  visibility();
  const compactBase = /^(?:From|To) Base(?:32|45|58|62|64|85|92)$/.test(step.op);
  const optionalNames = compactBase
    ? args.map((a) => a.name)
    : step.op === 'Magic'
      ? ['Intensive mode', 'Extensive language support']
      : /^AES /.test(step.op)
        ? ['IV from input', 'IV Length', 'Additional Authenticated Data', 'Include IV in output']
        : [];
  const advancedNames = optionalNames.filter((name) => args.some((arg) => arg.name === name));
  if (advancedNames.length && fields.closest('.ct-tool')) {
    const summary = elem('summary');
    const advanced = Disclosure({
      className: 'ct-advanced',
      preference: 'advancedParameters',
      children: [summary],
    });
    advanced.open = expanded;
    const body = FormGrid({ layout: 'flow' });
    for (const field of [...fields.querySelectorAll('[data-arg]')]) {
      if (advancedNames.includes(args[+field.dataset.arg].name)) body.append(field);
    }
    for (const group of fields.querySelectorAll('[data-ui=check-group]'))
      if (!group.children.length) group.remove();
    const original = defaults(definition);
    refreshSummary = () => {
      const changed = args.filter(
        (a, i) =>
          advancedNames.includes(a.name) &&
          JSON.stringify(step.args[i]) !== JSON.stringify(original[i]),
      ).length;
      summary.textContent = `高级参数${changed ? ' · 已调整 ' + changed + ' 项' : ''}`;
    };
    refreshSummary();
    advanced.append(body);
    fields.append(advanced);
  }
  if (step.op === 'Generate PGP Key Pair' && fields.closest('.ct-tool')) {
    const password = fields.querySelector('[data-arg="1"]');
    const advanced = Disclosure({
      className: 'ct-advanced',
    });
    advanced.append(elem('summary', '私钥密码（可选）'), password);
    fields.append(advanced);
  }
}
