import { UNIT_DISCIPLINES, unitDiscipline } from '../public/capabilities/unit-catalog.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import create from '../public/vendor/qalculate/qalculate.mjs';
import {
  catalogueItems,
  unitExpression,
  validateSession,
  recordJSON,
} from '../public/qalculate/model.js';
import { snapshotVirtualFiles, changedVirtualFiles } from '../public/qalculate/files.js';
import {
  calculatorInsertion,
  checkedConversion,
  conversionRequest,
  findUnit,
  memoryExpression,
  unitGroups,
} from '../public/qalculate/player-model.js';
import { unitSymbol } from '../public/qalculate/unit-labels.js';
import { calculateWorksheet } from '../public/qalculate/worksheet.js';

const q = await create({ print: () => {}, printErr: () => {} });
test('单位显示名称与记号不泄漏内部标识，保留原始计算表达式', async () => {
  const definitions = JSON.parse(await readFile('public/qalculate/unit-definitions.json', 'utf8')),
    zh = JSON.parse(await readFile('public/vendor/qalculate/zh-CN.json', 'utf8'));
  const units = unitGroups(q.catalog(), definitions, zh).flatMap((group) => group.units);
  assert.equal(units.filter((u) => !u.derivedFrom).length, 452);
  assert.equal(units.filter((u) => u.derivedFrom).length, 52);
  assert.equal(new Set(units.map((u) => u.name)).size, 504);
  assert.deepEqual(
    units.filter((unit) => !/[\u4e00-\u9fff]/.test(unit.label)).map((unit) => unit.title),
    [],
  );
  assert.equal(unitSymbol('(m)^(2)'), 'm²');
  assert.equal(unitSymbol('(m)*(s)^(-2)'), 'm·s⁻²');
  assert.equal(unitSymbol('(ℏ_unit)*(c_unit)*(eV)^(-1)'), 'ℏ·c·eV⁻¹');
  assert.equal(unitSymbol('light_second'), '');
  assert.equal(units.find((unit) => unit.name === 'cm_c').expression, '(cm)');
  for (const [id, label] of [
    ['zentner', '德制担（Zentner，50 千克）'],
    ['mol_p_cum', '摩尔每立方米'],
    ['mol_p_cudm', '摩尔每立方分米'],
    ['erg_p_g', '尔格每克'],
    ['recs_mol', '摩尔每秒'],
    ['C_m', '库仑米'],
    ['d', '日'],
    ['month', '月'],
  ]) {
    assert.equal(units.find((u) => u.name === id).label, label);
    assert(catalogueItems({ units }, 'units', label, '', zh).some((u) => u.name === id));
  }
  assert(!units.some((u) => u.label === '公担'));
  assert(
    !UNIT_DISCIPLINES.find((d) => d.id === 'currency').aliases.some((a) => /美元|人民币/.test(a)),
  );
});
test('分类换算保留全部真实单位，并使用实际输入语法而非内部目录标识', async () => {
  const definitions = JSON.parse(await readFile('public/qalculate/unit-definitions.json', 'utf8')),
    zh = JSON.parse(await readFile('public/vendor/qalculate/zh-CN.json', 'utf8'));
  assert.equal(
    createHash('sha256')
      .update(await readFile(definitions.source))
      .digest('hex'),
    definitions.sha256,
  );
  const groups = unitGroups(q.catalog(), definitions, zh);
  assert.deepEqual(
    groups.flatMap((g) => g.units.filter((u) => !u.derivedFrom).map((u) => u.name)).sort(),
    q
      .catalog()
      .units.map((u) => u.name)
      .sort(),
  );
  assert.ok(groups.find((g) => g.id === 'Volume').units.some((u) => u.name === 'US_teaspoon'));
  assert.ok(!groups.find((g) => g.id === 'Volume').units.some((u) => u.name === 'l_p_s'));
  for (const [amount, from, to, expected] of [
    ['72', 'km_p_h', 'm_p_s', /^20 m/],
    ['1', 'km_c', 'm', /^1000 m/],
    ['1', 'kg_c', 'g', /^1000 g/],
    ['20', 'oC', 'oF', /^68/],
    ['1', 'kbyte_c', 'byte', /^1000/],
    ['1', 'Kibyte_c', 'byte', /^1024/],
    ['1', 'L', 'ml_c', /^1000/],
    ['1', 'zentner', 'kg_c', /^50 kg$/],
    ['1', 'mol_p_cum', 'mol_p_cudm', /^0\.001 mol/],
    ['1', 'erg_p_g', 'Gy', /^0\.0001 Gy$/],
    ['1', 'recs_mol', 'kat', /^1 kat$/],
    ['1', 'd', 'h', /^24 h$/],
  ]) {
    const result = q.calculate(
      unitExpression(amount, findUnit(groups, from).expression, findUnit(groups, to).expression),
    );
    assert.match(result.output, expected, from + ' → ' + to);
    assert.deepEqual(result.messages, []);
  }
  assert.equal(findUnit(groups, 'celsius').name, 'oC');
  assert.equal(findUnit(groups, 'cm').name, 'cm_c');
});
test('全部单位相邻换算的量纲、六组原子单位双向数值及异常拒绝', async () => {
  const engine = await create({ print() {}, printErr() {} });
  engine.setOption('precision 20');
  const groups = unitGroups(
    engine.catalog(),
    JSON.parse(await readFile('public/qalculate/unit-definitions.json')),
  );
  const convert = (from, to, category, amount = '2') => {
    const { expressions } = conversionRequest(amount, from, to, category);
    const values = expressions.map((expression) => engine.calculate(expression));
    const checked = checkedConversion({ values }, category, findUnit(groups, to));
    assert.equal(checked.values.length, 1);
    assert.equal(checked.values[0], values[1]);
    return checked.values[0].output;
  };
  let count = 0;
  for (const { id, units } of groups) {
    for (const [index, unit] of units.entries()) {
      assert.equal(findUnit(groups, unit.name), unit);
      convert(unit.expression, units[(index + 1) % units.length].expression, id);
      count++;
    }
  }
  assert.equal(count, 504);
  assert.equal(groups.length, 81);
  assert.equal(groups.filter((g) => g.units.some((u) => u.derivedFrom)).length, 24);
  for (const group of groups) {
    assert.ok(group.units.filter((u) => u.active).length >= 2, group.id);
    for (const choice of group.units.filter((u) => u.derivedFrom)) {
      const base = group.units.find((u) => u.name === choice.derivedFrom);
      const forward = parseFloat(convert(base.expression, choice.expression, group.id, '1'));
      const reverse = parseFloat(convert(choice.expression, base.expression, group.id, '1'));
      assert.notEqual(forward, 1, choice.name);
      assert.ok(Math.abs(forward * reverse - 1) < 1e-12, choice.name);
    }
  }
  assert.equal(convert('Hz', 'kHz', 'Time/Frequency', '1500'), '1.5 kHz');
  assert.match(convert('(N)*(m)', '(N)*(cm)', 'Force/Moment of Force', '1'), /^100 cm/);
  assert.match(
    convert('(A)*(m)^(-2)', '(mA)*(cm)^(-2)', 'Electricity/Current Density', '1'),
    /^0\.1 mA/,
  );
  for (const log of ['dBm', 'dBW']) {
    for (const value of ['-1', '0', '0E10', '-2.3e-22'])
      assert.throws(() => convert('W', log, 'Energy/Power', value), /功率必须大于 0/);
  }
  assert.match(convert('dBm', 'W', 'Energy/Power', '0'), /^0\.001 W/);
  assert.match(convert('dBm', 'dBW', 'Energy/Power', '-1'), /^−31/);
  assert.match(convert('W', 'dBm', 'Energy/Power', '1e-400'), /^−3970/);
  assert.match(engine.calculate('(-1) W to dBm').output, /i\)/);
  for (const [name, si, expected] of [
    ['bohr_unit', 'm', 5.2917721e-11],
    ['bohr_Ha_p_planck', 'm_p_s', 2187691.262],
    ['Ha_p_bohr', 'm_kg_p_sqs', 8.2387235e-8],
    ['planck_p_bohr', 'kg_m_p_s', 1.99285192e-24],
    ['planck_p_e_sqbohr', 'Wb_p_sqm', 235051.757],
    ['Ha_p_e_bohr', 'V_p_m', 5.14220675e11],
  ]) {
    const u = findUnit(groups, name),
      v = findUnit(groups, si);
    assert.match(unitSymbol(u.expression), /a₀/);
    for (const [a, b, factor] of [
      [u, v, expected],
      [v, u, 1 / expected],
    ]) {
      const result = convert(a.expression, b.expression, a.category, '1');
      assert.ok(Math.abs(parseFloat(result.replaceAll('−', '-')) / factor - 1) < 1e-7, result);
    }
  }
  assert.throws(() => convert('m', 's', 'Length'), /量纲/);
  assert.throws(() => convert('a_0unit', 'm', 'Length'), /无法确认/);
  assert.throws(() => convert('mph', '(min)*(km)^(-1)', 'Speed', '0'), /无法确认/);
  assert.throws(
    () =>
      checkedConversion(
        {
          values: [
            { output: '1', messages: [] },
            { output: '€1', messages: [] },
          ],
        },
        'Currency',
        findUnit(groups, 'FRF'),
      ),
    /目标货币/,
  );
});
test('计算工作表复用内核数值，保留精确分数与大整数，不泄漏内部变量', async () => {
  const engine = await create({ print() {}, printErr() {} });
  const calculate = (expression) => {
    const result = calculateWorksheet(engine, [expression]);
    assert.doesNotMatch(recordJSON(result), /mistResult/);
    return result;
  };
  const a = calculate('2/3').operand;
  assert.equal(a, '2/3');
  assert.equal(calculate('(' + a + ')*3').operand, '2');
  assert.equal(calculate('1/3+1/6').operand, '1/2');
  assert.equal(calculate('123456789123456789+1').operand, '123456789123456790');
  const memory = calculate(memoryExpression('', calculate('1/3').operand, 'store'));
  assert.equal(calculate(memoryExpression(memory.operand, '2/3', 'add')).operand, '1');
  calculate('save(1/3,"clue")');
  const multiplied = calculate('clue*3');
  assert.equal(multiplied.operand, '1');
  assert.match(multiplied.definitions.temporary, /<names>clue<\/names>/);
  assert.equal(engine.setOption('print.base 2'), true);
  const binary = calculate('2+5');
  assert.equal(binary.operand, '7');
  assert.equal(calculate('(' + binary.operand + ')+1').values[0].output, '0000 1000');
  assert.equal(engine.setOption('print.base 10'), true);
  const random = calculate('rand()');
  assert.equal(calculate(random.operand).values[0].output, random.values[0].output);
  for (const [expression, expected] of [
    ['sqrt(9', '3'],
    ['sqrt((25', '5'],
    ['1/(2', '1/2'],
    ['log10(100', '2'],
    ['(2+3', '5'],
  ]) {
    const { values, operand } = calculate(expression);
    assert.equal(operand, expected);
    assert.equal(values[0].input, expression);
  }
  assert.equal(engine.setOption('evaluate.parse_options.parsing_mode 4'), true);
  assert.equal(calculate('2 3 +').values[0].output, '5');
});
test('计算工作表拦截内核忽略的符号、除零和无效汇率，保留有效换算', async () => {
  const engine = await create({ print() {}, printErr() {} });
  const calculate = (expression) => calculateWorksheet(engine, [expression]).values[0].output;
  for (const value of ['5*/2', '3/', '1.2.3', '1/0', '1 m to m@@'])
    assert.throws(() => calculate(value), /算式有误/);
  for (const value of [
    '1 EUR to USD',
    '1 USD to EUR',
    '1USD to CNY',
    '€1 -> usd',
    '1 dollar to EUR',
    '1 EUR to US Dollar',
    '1 EUR to US$',
    '1 EUR to yuan',
    '1 EUR to USD/day',
    '1 USD/day to EUR/hour',
    '1 EUR to notacurrency',
    '1 euro to yen',
    '1 EUR in FRF',
    '1 EUR to FRF to GBP',
  ]) {
    assert.throws(() => calculate(value), /货币/);
  }
  assert.match(calculate('1 EUR to FRF'), /₣6\.55957/);
  assert.match(calculate('1 EUR to eurocent'), /100 eurocents/);
  assert.match(calculate('1 EUR/day to FRF/hour'), /₣ ∕ h/);
  assert.match(calculate('1 EUR to FRF to hex'), /₣ ⋅ 0x/);
  assert.match(calculate('1 EUR to hex'), /€ ⋅ 0x/);
  assert.equal(calculate('1 cup to ml'), '240 mL');
  assert.equal(calculate('1 kg to g'), '1000 g');
  for (const expression of [
    '7 kg to cm',
    '1 m to s',
    '5 m to kg',
    '7 kg -> cm',
    '0 m to s',
    '1 m/s to kg',
    '1 yr to kg',
    '1 kg to a_j',
    'sqrt(9 m^2) to s',
    '1e-60 m to s',
    '1.2e-100 kg to meters',
    '1 m to kilograms',
    '1 m to Seconds',
    '1 m to milliSeconds',
    '1 m/s to kilogram',
  ])
    assert.throws(() => calculate(expression), /量纲/);
  assert.equal(calculate('1 in to cm'), '2.54 cm');
  assert.equal(calculate('5 m to m'), '5 m');
  assert.equal(calculate('1 m/s to s/km'), '1000 s ∕ km');
  assert.equal(calculate('1 yr to day'), '365 d + 6 h');
  assert.equal(calculate('1 m/s to km'), '0.001 km ∕ s');
  assert.equal(calculate('1 m/s to kilometres'), '0.001 km ∕ s');
  assert.equal(calculate('1 m/s to hours'), '3600 m ∕ h');
  assert.equal(calculate('1 m/s to seconds'), '1 m ∕ s');
  assert.match(calculate('1 m/s to miles'), /^0\.00062137.* mi ∕ s$/);
  assert.match(calculate('1 m^3 to feet'), /^35\.3146.* ft³$/);
  assert.equal(calculate('1 g to KILOGRAMS'), '0.001 kg');
  assert.equal(calculate('1e-60 m to cm'), '1E−58 cm');
  assert.equal(calculate('1 kg to g to hex'), '0x3E8 ⋅ g');
});
test('计算键盘按真实选区插入函数、平方与正负号，内存保存可继续计算的值', () => {
  assert.deepEqual(calculatorInsertion('12+34', 3, 5, 'sqrt('), { text: '12+sqrt(34)', caret: 11 });
  assert.equal(calculatorInsertion('2+3', 0, 3, '±').text, '-(2+3)');
  assert.equal(q.calculate(memoryExpression('3', '2', 'add')).output, '5');
  assert.equal(q.calculate(memoryExpression('3', '2', 'subtract')).output, '1');
  assert.throws(() => memoryExpression('3', '', 'add'), /先完成/);
});
test('完整官方内核目录、数据集和前缀没有裁剪', () => {
  const c = q.catalog();
  assert.equal(c.version, '5.13.0');
  assert.deepEqual(
    Object.fromEntries(
      ['functions', 'units', 'variables', 'prefixes'].map((k) => [k, c[k].length]),
    ),
    { functions: 425, units: 452, variables: 186, prefixes: 34 },
  );
  assert.ok(
    c.functions.every((f) => Array.isArray(f.arguments) && f.name && Array.isArray(f.aliases)),
  );
  assert.deepEqual(
    q.datasets().map((d) => [d.name, d.properties.length, d.rows.length]),
    [
      ['atom', 10, 118],
      ['planet', 12, 10],
    ],
  );
  assert.equal(q.options().length, 97);
  assert.ok(
    q
      .options()
      .some(
        (o) =>
          o.name === 'evaluate.parse_options.parsing_mode' &&
          o.choices.some((c) => c.name === 'PARSING_MODE_RPN'),
      ),
  );
});
test('真实算术、符号、微积分、矩阵、统计、数据集与复数', () => {
  for (const [input, pattern] of [
    ['(1/3+1/6)*2', /^1$/],
    ['solve(x^2=4,x)', /2.*−2/],
    ['integrate(x^2,0,1)', /1 ∕ 3/],
    ['diff(x^3,x)', /3.*x/],
    ['det([1,2;3,4])', /−2/],
    ['mean([1,2,6])', /^3$/],
    ['sqrt(-1)', /^i$/],
    ['atom(79,"weight")', /196.96657/],
    ['planet(Mars,mass)', /6.4171/],
  ])
    assert.match(q.calculate(input).output, pattern, input);
});
test('统一单位覆盖复合量、偏移温度、数据容量与其他维度', () => {
  for (const [input, pattern] of [
    ['36 km/h to m/s', /^10 m/],
    ['20 celsius to fahrenheit', /^68/],
    ['1 acre to m^2', /4046/],
    ['1 lb to g', /453.59237/],
    ['1 GiB to byte', /1073741824/],
    ['1 bar to Pa', /100000/],
  ])
    assert.match(q.calculate(input).output, pattern, input);
  assert.equal(unitExpression('36', 'km/h', 'm/s'), '(36) km/h to m/s');
});
test('原生设置保留精度，错误设置拒绝', () => {
  assert.equal(q.setOption('evaluate.approximation APPROXIMATION_TRY_EXACT'), true);
  assert.equal(q.setOption('precision 80'), true);
  assert.match(
    q.calculate('sqrt(2)').output,
    /1\.4142135623730950488016887242096980785696718753769480731766797379907324784621070/,
  );
  assert.equal(q.setOption('print.base 16'), true);
  assert.match(q.calculate('255').output, /FF/);
  assert.equal(q.setOption('print.base 10'), true);
  assert.equal(q.setOption('evaluate.parse_options.parsing_mode PARSING_MODE_RPN'), true);
  assert.equal(q.calculate('2 3 +').output, '5');
  q.setOption('evaluate.parse_options.parsing_mode PARSING_MODE_ADAPTIVE');
  assert.equal(q.setOption('not.a.setting 1'), false);
  assert.equal(q.setOption('evaluate.approximation BAD_ENUM'), false);
});
test('临时变量及自定义函数导出后在全新内核恢复', async () => {
  q.calculate('save(1/3,"clue")');
  const definitions = q.exportDefinitions();
  assert.match(definitions.temporary, /clue/);
  const fresh = await create({ print: () => {}, printErr: () => {} });
  for (const text of Object.values(definitions)) assert.ok(fresh.loadDefinitions(text) > 0);
  assert.equal(fresh.calculate('clue*3').output, '1');
  const xml =
    '<?xml version="1.0"?><QALCULATE version="5.13.0"><function name="doubleclue"><names>r:doubleclue</names><expression>2*\\x</expression></function></QALCULATE>';
  assert.ok(fresh.loadDefinitions(xml) > 0);
  assert.equal(fresh.calculate('doubleclue(21)').output, '42');
  assert.ok(fresh.catalog().functions.some((f) => f.name === 'doubleclue'));
});
test('原生绘图返回完整采样与实际绘图指令', () => {
  const result = q.calculate('plot(sin(x),0,6)');
  assert.ok(result.plot);
  assert.ok(Object.values(result.plot.data)[0].split('\n').length > 1000);
  assert.match(result.plot.commands, /plot/);
});
test('原生 CSV 导出生成完整可下载文件，load 真实读取原矩阵', () => {
  q.FS.chdir('/tmp');
  const before = snapshotVirtualFiles(q.FS);
  q.calculate('export([1,2;3,4],"core-export.csv")');
  const files = changedVirtualFiles(before, snapshotVirtualFiles(q.FS));
  assert.equal(files.length, 1);
  assert.equal(files[0].path, '/tmp/core-export.csv');
  assert.match(q.calculate('load("core-export.csv")').output, /\[1\s+2;\s*3\s+4\]/);
  const saved = JSON.parse(recordJSON({ files }));
  assert.equal(saved.files[0].bytes.encoding, 'base64');
  assert.deepEqual(
    Buffer.from(saved.files[0].bytes.data, 'base64'),
    Buffer.from(q.FS.readFile('/tmp/core-export.csv')),
  );
  assert.deepEqual(changedVirtualFiles(snapshotVirtualFiles(q.FS), snapshotVirtualFiles(q.FS)), []);
  assert.throws(
    () =>
      changedVirtualFiles(new Map(), new Map([['/tmp/too-big', new Uint8Array(33 * 1024 * 1024)]])),
    /未返回删减结果/,
  );
});
test('完整目录搜索和官方中文翻译不改变引擎名称', async () => {
  const zh = JSON.parse(await readFile('public/vendor/qalculate/zh-CN.json', 'utf8'));
  assert.ok(Object.keys(zh).length > 2700);
  const c = q.catalog();
  assert.equal(catalogueItems(c, 'units').length, 452);
  assert.ok(catalogueItems(c, 'units', '米', '', zh).length > 0);
  assert.throws(() => validateSession({ format: 'x' }));
  const valid = {
    format: 'mist-qalculate-session',
    version: 1,
    expression: '1+2',
    options: '',
    settings: { precision: '20' },
    definitions: [],
    history: [],
  };
  assert.equal(validateSession(valid), valid);
  assert.throws(() =>
    validateSession({ ...valid, history: [{ expressions: ['1+2'], output: 3 }] }),
  );
  assert.throws(() => validateSession({ ...valid, settings: { precision: 20 } }));
});
test('运行文件与随包来源全部有固定摘要', async () => {
  const meta = JSON.parse(await readFile('public/vendor/qalculate/UPSTREAM.json', 'utf8'));
  for (const f of meta.files)
    assert.equal(
      createHash('sha256')
        .update(await readFile(f.path))
        .digest('hex'),
      f.sha256,
      f.path,
    );
});

test('单位学科覆盖全部 452 项，类别唯一归属，学科实例交给真实内核', async () => {
  const definitions = JSON.parse(await readFile('public/qalculate/unit-definitions.json')),
    zh = JSON.parse(await readFile('public/vendor/qalculate/zh-CN.json'));
  const groups = unitGroups(q.catalog(), definitions, zh);
  assert.equal(groups.flatMap((g) => g.units).filter((u) => !u.derivedFrom).length, 452);
  for (const group of groups)
    assert.ok(
      UNIT_DISCIPLINES.some((d) => d.id === unitDiscipline(group.id)),
      group.id,
    );
  assert.equal(unitDiscipline('Mass/Atomic Mass'), 'chemistry');
  assert.equal(unitDiscipline('Volume'), 'everyday');
  assert.equal(unitDiscipline('Volume/Volumetric Flow Rate'), 'mechanics');
  for (const [expression, expected] of [
    ['1 km to m', /^1000 m/],
    ['72 km/h to m/s', /^20 m/],
    ['20 celsius to fahrenheit', /^68/],
    ['1 V to mV', /^1000/],
    ['1 lx to ph', /ph/],
    ['1 mol/L to mol/m^3', /^1000/],
    ['1 KiB to byte', /^1024/],
    ['100 eurocent to EUR', /^€1$/],
  ]) {
    const r = q.calculate(expression);
    if (expression.includes('eurocent'))
      assert.ok(r.messages.every((m) => m.type === 1 && /exchange rates/.test(m.text)));
    else assert.deepEqual(r.messages, [], expression);
    assert.match(r.output, expected);
  }
});
