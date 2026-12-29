import { currencyTarget, verifyCurrency } from './currency.js';

const privateNames = new WeakMap();
// calculateAndPrint() emits presentation text (including ellipses, grouping
// and non-decimal digits). For a reusable result, evaluate *once* with the
// native save(value, name, category, title, precalculate) and read the
// engine's own serialized value. Do not replay the expression (e.g. rand()).
function captureRequest(engine, expression) {
  // Leave commands, definitions, conversions, comparisons and special
  // parsers to the native engine. They are not single infix operands.
  if (/["'`#:=<>→\\]|\b(?:to|where|plot|save|export|load|command)\b/i.test(expression)) return null;
  let depth = 0;
  for (const char of expression) {
    if (char === '(') depth++;
    if (char === ')' && --depth < 0) return null;
  }
  // Qalculate closes missing right parentheses at the end of an infix
  // expression. Close them before the save() arguments, not after them.
  expression += ')'.repeat(depth);
  const options = Object.fromEntries(engine.options().map((o) => [o.name, o.value]));
  if (
    options['evaluate.parse_options.parsing_mode'] === 4 ||
    options['evaluate.parse_options.base'] !== 10 ||
    !options['evaluate.parse_options.functions_enabled']
  )
    return null;
  let name = privateNames.get(engine);
  if (!name) {
    name =
      'mistResult' +
      Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) =>
        n.toString(16).padStart(8, '0'),
      ).join('');
    privateNames.set(engine, name);
  }
  return { name, expression: 'save((' + expression + '),"' + name + '","Temporary","",1)' };
}

function verifyUnitTarget(engine, expression, output, catalogue) {
  const [source, ...steps] = expression.split(/\s+to\s+|\s*(?:->|→)\s*/i);
  if (!steps.length || /["'`#:=<>\\]/.test(source)) return;
  const { units, prefixes } = catalogue();
  const names = new Map();
  for (const unit of units)
    if (unit.active && !unit.currency)
      for (const alias of unit.aliases) names.set(alias, unit.name);
  // The engine may print "mi" for "miles" or "km" for "kilometres".
  // Match aliases and spelled-out prefixes without folding SI symbols (m/M).
  const baseUnit = (s) => names.get(s) || (s.length > 2 && names.get(s.toLowerCase()));
  function unitId(symbol) {
    const exact = baseUnit(symbol);
    if (exact) return exact;
    const lower = symbol.toLowerCase();
    for (const { name, title } of prefixes) {
      const prefix = title && lower.startsWith(title) ? title : symbol.startsWith(name) ? name : '';
      if (!prefix) continue;
      const unit = baseUnit(symbol.slice(prefix.length));
      if (unit) return name + ':' + unit;
    }
    return '';
  }
  // Probe only a unit product, never replay a value, command or function.
  // The input quantity may be a formula; use the engine's final unit string.
  // The catalogue includes a_j (Julian year), mH₂O and solar symbols.
  const symbolPattern = /[\p{L}_°℃℉µΩ☉℔₂℧]+/gu;
  const unitsOf = (text) => {
    const unit = text.trim().replaceAll('−', '-').replaceAll('∕', '/').replaceAll('⋅', '*');
    const product = unit.replace(symbolPattern, 'u');
    if (!/^[u\d²³⁻+*/^().\s-]+$/u.test(product) || /u\s*\(/.test(product)) return '';
    const symbols = unit.match(symbolPattern);
    return symbols?.every(unitId) ? unit : '';
  };
  const target = steps.map(unitsOf).filter(Boolean).at(-1);
  if (!target) return;
  const result = output.split(/[≈=]/).at(-1).trim();
  const actual = unitsOf(
    result.replace(/^[−+-]?(?:0x[\da-f]+|[\d.\s…]+(?:[eE][−+-]?\d+)?)\s*[⋅*]?\s*/i, ''),
  );
  if (!actual || actual === target) return;
  // A simple target may be one component of a compound (m/s to km).
  const component = unitId(target);
  if (component && actual.match(symbolPattern)?.some((s) => unitId(s) === component)) return;
  const ratio = 'isNumber((' + actual + ')/(' + target + '))';
  const reciprocal = 'isNumber((' + actual + ')*(' + target + '))';
  const check = engine.calculate(ratio + ' || ' + reciprocal);
  if (/^(?:0[xb])?0[\s0]*$/i.test(check.output))
    throw Error('原单位与目标单位量纲不匹配，无法换算。');
}

function takeOperand(definitions, name) {
  // The pinned bridge serializes its own Temporary variables, never a
  // caller-supplied XML fragment. Strip just this random private variable.
  const variable = new RegExp(
    '<variable><names>' + name + '</names><value[^>]*>([^<]*)</value></variable>',
  );
  const value = variable.exec(definitions.temporary)?.[1];
  definitions.temporary = definitions.temporary.replace(variable, '');
  if (definitions.temporary.includes(name)) throw Error('内核返回了无法读取的临时计算值。');
  // Commands, quoted strings and XML entities must never be inserted as a new calculation.
  return value && value.length <= 100000 && !/[&"'<>\r\n]/.test(value) ? value : '';
}

export function calculateWorksheet(engine, expressions, readGenerated = () => []) {
  const values = [];
  let capture, catalog;
  for (const [index, expression] of expressions.entries()) {
    const target = currencyTarget(expression, () => (catalog ||= engine.catalog()));
    capture = index === expressions.length - 1 ? captureRequest(engine, expression) : null;
    const value = engine.calculate(capture?.expression || expression);
    const failures = value.messages.filter(
      (m) =>
        m.type === 0 ||
        /ignored|misplaced|division by zero|too (?:few|many) arguments|you need at least|error\(s\) in unit expression/i.test(
          m.text,
        ),
    );
    if (failures.length) {
      const prefix = expressions.length > 1 ? '第 ' + (index + 1) + ' 行' : '';
      throw Error(
        prefix + '算式有误，请检查运算符和参数。' + failures.map((m) => m.text).join('\n'),
      );
    }
    if (target) verifyCurrency(value.output, target);
    else verifyUnitTarget(engine, expression, value.output, () => (catalog ||= engine.catalog()));
    values.push({ ...value, expression, input: capture ? expression : value.input });
  }
  // exportDefinitions itself writes XML into /tmp. It must run only after
  // capturing files the player actually requested via export().
  const generatedFiles = readGenerated();
  const definitions = engine.exportDefinitions();
  const name = privateNames.get(engine);
  const operand = name ? takeOperand(definitions, name) : '';
  return { values, generatedFiles, definitions, operand: capture ? operand : '' };
}
