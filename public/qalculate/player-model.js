import { translate, unitExpression } from './model.js';
import { unitTitle, unitSymbol } from './unit-labels.js';
import { verifyCurrency } from './currency.js';

const categoryNames = {
  Mass: '质量',
  Force: '力',
  Information: '数据容量',
  Typography: '印刷尺寸',
  'Molar Flux': '摩尔通量',
  'Acceleration Change': '加速度变化率',
  'Fourth Derivative': '位移的四阶时间导数',
  'Fifth Derivative': '位移的五阶时间导数',
  'Sixth Derivative': '位移的六阶时间导数',
};
// The upstream acceleration-change category also contains higher time
// derivatives. Each order has a different dimension.
const derivativeGroups = {
  m_p_sfourth: 'Speed/Acceleration/Fourth Derivative',
  m_p_sfifth: 'Speed/Acceleration/Fifth Derivative',
  m_p_ssixth: 'Speed/Acceleration/Sixth Derivative',
};
const common = [
  'Length',
  'Area',
  'Volume',
  'Mass',
  'Time',
  'Temperature',
  'Speed',
  'Angle/Plane Angle',
  'Information',
  'Time/Frequency',
  'Energy',
  'Energy/Power',
  'Force/Pressure',
];
const volume = new Set([
  'Volume',
  'Volume/Cooking',
  'Volume/Imperial Capacity',
  'Volume/U.S. Capacity',
]);

// The catalogue enumerates unit definitions, not all combinations with the
// engine's SI prefixes. Apply a prefix to the numerator of the executable
// notation, never to an internal unit ID or to a numerical conversion factor.
const prefixLabels = { n: '纳', μ: '微', m: '毫', c: '厘', k: '千', M: '兆', G: '吉', p: '皮' };
const numeratorPrefixes = {
  Hz: 'kMG',
  H_p_m: 'μn',
  C_p_cum: 'mμ',
  A_p_sqm: 'm',
  F_p_m: 'np',
  C_p_sqm: 'mμ',
  cd: 'mk',
  W_p_sqm_sr: 'mμ',
  W_p_sr: 'mμ',
  rad_p_sqs: 'm',
  N_p_m: 'mk',
  N_m: 'km',
  J_p_kg_K: 'km',
  W_p_m_K: 'mk',
  J_p_mol: 'km',
  J_p_mol_K: 'km',
  J_p_cum: 'kM',
  m_p_sfourth: 'mc',
  m_p_sfifth: 'mc',
  m_p_ssixth: 'mc',
  kat_p_cum: 'mμ',
  g_p_mol: 'km',
};
// These alternatives change the denominator or the unit itself. Their
// dimensions are checked by Qalculate just like the fixed XML definitions.
const compoundChoices = {
  A_p_sqm: [
    ['A_p_sqcm', '(A)*(cm)^(-2)', '安培每平方厘米'],
    ['mA_p_sqcm', '(mA)*(cm)^(-2)', '毫安培每平方厘米'],
  ],
  N_m: [
    ['N_cm', '(N)*(cm)', '牛顿厘米'],
    ['N_mm', '(N)*(mm)', '牛顿毫米'],
  ],
  rad_p_sqs: [['deg_p_sqs', '(deg)*(s)^(-2)', '度每平方秒']],
  cum_p_kg: [
    ['L_p_kg', '(L)*(kg)^(-1)', '升每千克'],
    ['mL_p_kg', '(mL)*(kg)^(-1)', '毫升每千克'],
  ],
  kg_p_kg: [
    ['g_p_kg', '(g)*(kg)^(-1)', '克每千克'],
    ['mg_p_kg', '(mg)*(kg)^(-1)', '毫克每千克'],
  ],
};
function unitChoices(base, prefixes) {
  const choices = [];
  for (const prefix of numeratorPrefixes[base.name] || '') {
    if (!prefixes.has(prefix)) continue;
    const expression = base.expression.replace(/[A-Za-z]+/, (symbol) => prefix + symbol);
    choices.push([prefix + base.name, expression, prefixLabels[prefix] + base.label]);
  }
  choices.push(...(compoundChoices[base.name] || []));
  return choices.map(([name, expression, label]) => ({
    name,
    title: label,
    label,
    expression,
    symbol: unitSymbol(expression),
    aliases: [name],
    active: base.active,
    category: base.category,
    derivedFrom: base.name,
  }));
}
export function unitGroups(catalogue, definitions, translations = {}) {
  const groups = new Map(),
    prefixes = new Set(catalogue.prefixes?.map((p) => p.name));
  for (const unit of catalogue.units) {
    const expression =
      definitions.notation[unit.name] ||
      (unit.currency && /^[A-Z]{3}$/.test(unit.name) ? unit.name : null);
    if (!expression) throw Error('缺少可执行的单位定义：' + unit.name);
    const category =
      derivativeGroups[unit.name] || (volume.has(unit.category) ? 'Volume' : unit.category);
    if (!groups.has(category))
      groups.set(category, {
        id: category,
        label: category
          .split('/')
          .map((p) => categoryNames[p] || translate(p, translations))
          .join(' / '),
        units: [],
      });
    const base = {
      ...unit,
      expression,
      symbol: unitSymbol(expression),
      label: unitTitle(unit.title, translations),
    };
    groups.get(category).units.push(base, ...unitChoices(base, prefixes));
  }
  return [...groups.values()].sort((a, b) => {
    const rank = (g) => (common.includes(g.id) ? common.indexOf(g.id) : common.length);
    return rank(a) - rank(b) || a.label.localeCompare(b.label, 'zh-Hans');
  });
}
export function findUnit(groups, value) {
  const clean = (s) => String(s).replace(/[()\s]/g, '');
  const units = groups.flatMap((g) => g.units);
  return (
    units.find((u) => u.name === value) ||
    units.find((u) => clean(u.expression) === clean(value) || u.aliases.includes(value))
  );
}
export function conversionRequest(value, from, to, category) {
  if (
    category === 'Energy/Power' &&
    ['dBm', 'dBW'].includes(to) &&
    !['dBm', 'dBW'].includes(from)
  ) {
    // Check the decimal significand rather than coercing to Number. Positive
    // values such as 1e-400 remain valid in the arbitrary-precision engine.
    const mantissa = value.split(/[eE]/, 1)[0];
    if (mantissa.startsWith('-') || !/[1-9]/.test(mantissa))
      throw Error('换算为 ' + to + ' 时，输入功率必须大于 0。');
  }
  // Qalculate can return the source unchanged for an incompatible target.
  // Check dimensions in the engine, independently of the entered magnitude.
  const reciprocal = category === 'Speed' || category === 'Volume/Fuel Economy';
  const ratio = 'isNumber((' + from + ')/(' + to + '))';
  const check = reciprocal ? ratio + ' || isNumber((' + from + ')*(' + to + '))' : ratio;
  return { category, expressions: [check, unitExpression(value, from, to)] };
}
export function checkedConversion(result, category, target) {
  const [check, answer] = result.values;
  const errors = result.values
    .flatMap((v) => v.messages)
    .filter((message) => {
      // Fixed rates and logarithmic scales are declared to the user. The probe
      // itself converts dBm/dBW to power before cancelling dimensions.
      if (
        category === 'Currency' &&
        message.type === 1 &&
        /exchange rates last were updated/.test(message.text)
      )
        return false;
      if (
        category === 'Ratio' &&
        message.type === 2 &&
        /Logarithmic ratio units/.test(message.text)
      )
        return false;
      if (
        category === 'Energy/Power' &&
        check.messages.includes(message) &&
        message.type === 1 &&
        message.text === 'Log-based units were converted before calculation.'
      )
        return false;
      return true;
    });
  if (errors.length) throw Error('无法确认换算结果。' + errors.map((m) => m.text).join('\n'));
  if (check.output !== '1' || !answer?.output)
    throw Error('原单位与目标单位量纲不匹配，无法换算。');
  if (category === 'Currency') verifyCurrency(answer.output, target);
  return { ...result, values: [answer] };
}
export function calculatorInsertion(source, start, end, token) {
  const selected = source.slice(start, end);
  let text = token;
  if (token === '±') text = selected ? '-(' + selected + ')' : source ? '-(' + source + ')' : '-';
  else if (token === 'x²') text = selected ? '(' + selected + ')^2' : '^2';
  else if (token === '1/x') text = selected ? '1/(' + selected + ')' : '1/(';
  else if (token.endsWith('(') && selected) text = token + selected + ')';
  if (token === '±' && !selected) return { text, caret: text.length };
  const result = source.slice(0, start) + text + source.slice(end);
  return { text: result, caret: start + text.length };
}
export function memoryExpression(memory, value, action) {
  if (!value) throw Error('请先完成一次计算。');
  if (action === 'store') return value;
  if (!memory) return action === 'subtract' ? '-(' + value + ')' : value;
  return '(' + memory + ')' + (action === 'subtract' ? '-' : '+') + '(' + value + ')';
}
// Live conversions accept numbers only. Definitions and arbitrary expressions
// remain in the explicit calculator, so a warm units worker has no draft state.
export function unitAmount(input) {
  const value = String(input).trim().replace(/−/g, '-');
  if (/^[+-]?(?:\.?|(?:\d+(?:\.\d*)?|\.\d+)[eE][+-]?)$/.test(value)) return null;
  if (value.length > 1000 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value))
    throw Error('请输入数值，可使用小数或科学计数法。');
  if (value.includes('e') || value.includes('E'))
    if (Math.abs(Number(value.split(/[eE]/)[1])) > 10000)
      throw Error('科学计数法的指数需在 −10000 至 10000 之间。');
  return value;
}
