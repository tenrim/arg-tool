import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import {
  formula,
  splitElements,
  sequence,
  astronomy,
  calendar,
  dateParts,
} from '../public/science/core.js';
const root = new URL('../public/vendor/science/', import.meta.url),
  data = JSON.parse(readFileSync(new URL('elements.json', root))),
  c = { Date };
c.self = c;
vm.createContext(c);
for (const f of ['astronomy', 'lunar', 'sequence'])
  vm.runInContext(readFileSync(new URL(f + '.js', root), 'utf8'), c);
const row = (r, k) => r.rows.find((a) => a[0] === k)?.[1];
test('science: element coverage, ambiguous decomposition and impossible text', () => {
  assert.equal(data.length, 118);
  assert.equal(new Set(data.map((e) => e.number)).size, 118);
  assert.ok(data.every((e) => e.zh));
  const r = splitElements('BaCoN', data);
  assert.ok(r.rows.some((a) => a[1].includes('Ba · Co · N → 56 27 7')));
  assert.equal(splitElements('qqq', data).rows.length, 0);
  assert.ok(splitElements('sn'.repeat(30), data).rows.length <= 100);
  assert.throws(() => splitElements('<script>', data));
});
test('science: nested formula, hydrate mass, invalid symbols and bounded counts', () => {
  assert.ok(Math.abs(Number(row(formula('H2O', data), '相对分子质量（约）')) - 18.015) < 0.01);
  assert.ok(
    formula('Ca(OH)2', data).rows.some((r) => r[0].startsWith('H ·') && r[1].startsWith('2 个')),
  );
  assert.ok(
    Math.abs(Number(row(formula('CuSO4·5H2O', data), '相对分子质量（约）')) - 249.68) < 0.1,
  );
  for (const s of [
    'Xx2',
    'H0',
    '(OH',
    'OH)',
    '()',
    'H2O·',
    'Na+',
    'H9999999',
    'K4(ON(SO3)2)999999',
  ])
    assert.throws(() => formula(s, data), s);
});
test('science: explicit sequence types, complements, six frames and protein codes', () => {
  const r = sequence({ type: 'dna', input: '>test\nATGGCTGGT' }, c.SeqOps);
  assert.equal(row(r, '阅读框 +1'), 'MAG');
  assert.equal(row(r, '反向互补链（5′→3′）'), 'ACCAGCCAT');
  assert.equal(r.rows.filter((r) => r[0].startsWith('阅读框')).length, 6);
  assert.equal(row(sequence({ type: 'rna', input: 'AUGGCUUGA' }, c.SeqOps), '阅读框 +1'), 'MA*');
  assert.equal(row(sequence({ type: 'aa3', input: 'Met Ala Gly' }, c.SeqOps), '标准化序列'), 'MAG');
  assert.equal(row(sequence({ type: 'aa', input: 'MAG' }, c.SeqOps), '三字母代码'), 'Met Ala Gly');
  assert.equal(row(sequence({ type: 'dna', input: 'ATGNNNTA' }, c.SeqOps), '阅读框 +1'), 'M?');
  for (const input of ['ATG1', 'AUG', '>a\nATG\n>b\nATG', 'A'.repeat(100001)])
    assert.throws(() => sequence({ type: 'dna', input }, c.SeqOps));
});
test('science: lunar new year, leap-month validation and all 24 solar terms', () => {
  const r = calendar({ mode: 'solar', date: '2024-02-10' }, c);
  assert.equal(row(r, '农历'), '2024年 正月初一');
  assert.equal(row(r, '年干支（春节换年）'), '甲辰');
  assert.equal(r.rows.length, 34);
  assert.equal(
    row(calendar({ mode: 'lunar', year: 2023, month: 2, day: 1, leap: true }, c), '公历'),
    '2023-03-22',
  );
  assert.throws(() => calendar({ mode: 'lunar', year: 2024, month: 2, day: 1, leap: true }, c));
  assert.throws(() => calendar({ mode: 'lunar', year: 2024, month: 1, day: 30, leap: false }, c));
  assert.equal(calendar({ mode: 'solar', date: '2024-01-01' }, c).rows.length, 34);
});
test('science: local eclipse contacts survive new moon and distinguish ongoing events', () => {
  const local = (date, lat, lon, offset = 0) =>
    astronomy({ date, lat, lon, offset, event: 'local-eclipse' }, c.Astronomy);
  for (const [day, lat, lon, early, late, first] of [
    ['2023-10-14', -8, -35, '17:00', '18:05', '18:31:44'],
    ['2024-04-08', 47, -52, '18:00', '18:30', '18:40:22'],
    ['2024-10-02', -25, -55, '18:30', '19:00', '19:44:23'],
  ]) {
    const a = local(day + 'T' + early, lat, lon),
      b = local(day + 'T' + late, lat, lon);
    for (const label of ['初亏', '食甚', '复圆']) assert.equal(row(a, label), row(b, label));
    assert.equal(row(b, '初亏').slice(0, 19), day + ' ' + first);
  }
  assert.match(row(local('2024-04-09T02:30', 47, -52, 8), '初亏'), /^2024-04-09 02:40:22/);
  const during = local('2024-04-08T19:50', 47, -52);
  assert.equal(row(during, '正在发生的日食'), '偏食');
  assert.match(row(during, '本次食甚'), /^2024-04-08 19:46:38/);
  assert.match(row(during, '初亏'), /^2025-03-29 /);
  const after = local('2024-04-08T20:49', 47, -52);
  assert.equal(row(after, '正在发生的日食'), undefined);
  assert.equal(row(after, '初亏'), row(during, '初亏'));
});
test('science: a next eclipse always has a future maximum', () => {
  for (const [date, key, day] of [
    ['2024-04-08T18:20', '下一次全球日食', '2024-10-02'],
    ['2023-05-05T17:30', '下一次月食', '2023-10-28'],
    ['2023-10-28T20:20', '下一次月食', '2024-03-25'],
  ]) {
    const r = astronomy({ date, lat: 0, lon: 0, offset: 0, body: 'Sun' }, c.Astronomy);
    assert.equal(row(r, key).slice(0, 10), day);
  }
});
test('science: real April 2024 new moon and explicit timezone equivalence', () => {
  const p = { date: '2024-04-08T18:00', offset: 0, lat: 0, lon: 0, body: 'Sun' };
  const r = astronomy(p, c.Astronomy);
  assert.ok(row(r, '下一次新月').startsWith('2024-04-08 18:2'));
  assert.equal(row(r, '月面照亮比例'), '0.00%');
  assert.match(row(r, '下一次全球日食'), /2024-04-08.*全食/);
  assert.match(row(r, '下一次月食'), /2024-09-18.*偏食/);
  assert.ok(r.visual.azimuth >= 0 && r.visual.azimuth < 360);
  assert.equal(
    row(astronomy({ ...p, date: '2024-04-09T02:00', offset: 8 }, c.Astronomy), '查询时刻（UTC）'),
    row(r, '查询时刻（UTC）'),
  );
  assert.throws(() => astronomy({ ...p, lat: 91 }, c.Astronomy));
  for (const s of ['2024-02-30', '2023-02-29', '2024-13-01', '1899-01-01'])
    assert.throws(() => dateParts(s));
});
