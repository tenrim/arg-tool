import {
  parsePortCoordinate,
  geologicalName,
  geologicalSearchNames,
  colorValues,
  normalizeColorHex,
} from './visual-core.js';
import { tarotCardArt, tarotDeck } from './tarot-art.js';
import { UNICODE_BLOCK_LABELS } from './unicode-labels.js';
import { derivedNumeric } from './unicode-numeric.js';
import {
  unicodeAnnotation,
  unicodeAnnotatedSequences,
  unicodeScriptLabels,
} from '../reference-locale/unicode.js';
import { normalizeChineseSearch as fold } from './chinese-search.js';
// Keep exact codes ahead of names, then keep source order within each set.
// Rank before pagination so the details pane and page export use the same hit.
function preferExact(items, byName, byCode) {
  const preferred = byCode && items.some(byCode) ? byCode : byName;
  const exact = [],
    partial = [];
  for (const item of items) (preferred(item) ? exact : partial).push(item);
  return exact.concat(partial);
}
const field = (...v) =>
  v
    .filter(([k, x]) => x !== '' && x !== undefined && x !== null)
    .map(([k, x]) => [k, Array.isArray(x) ? x.join('、') : String(x)]);
const row = (id, title, fields, extra = {}) => ({ id, title, fields, ...extra });
const countryLabel = (code, countries) => countries.find((c) => c.id === code)?.name || code;
const romanRanks = [
  '',
  'i',
  'ii',
  'iii',
  'iv',
  'v',
  'vi',
  'vii',
  'viii',
  'ix',
  'x',
  'xi',
  'xii',
  'xiii',
  'xiv',
  'xv',
  'xvi',
  'xvii',
  'xviii',
  'xix',
  'xx',
  'xxi',
];
const types = {
  large_airport: '大型机场',
  medium_airport: '中型机场',
  small_airport: '小型机场',
  heliport: '直升机场',
  seaplane_base: '水上机场',
  closed: '已关闭',
  balloonport: '气球场',
};
const unicodeIndexes = new WeakMap();
const unicodeRangeIndexes = new WeakMap();
function unicodeRange(ranges, cp) {
  if (!unicodeRangeIndexes.has(ranges))
    unicodeRangeIndexes.set(
      ranges,
      [...ranges].sort((a, b) => a[0] - b[0]),
    );
  const sorted = unicodeRangeIndexes.get(ranges);
  let lo = 0,
    hi = sorted.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1,
      range = sorted[mid];
    if (cp < range[0]) hi = mid - 1;
    else if (cp > range[1]) lo = mid + 1;
    else return range;
  }
}
const category = {
  Lu: '大写字母',
  Ll: '小写字母',
  Lt: '标题字母',
  Lm: '修饰字母',
  Lo: '其他字母',
  Mn: '非间距标记',
  Mc: '间距标记',
  Me: '包围标记',
  Nd: '十进制数字',
  Nl: '字母数字',
  No: '其他数字',
  Pc: '连接标点',
  Pd: '破折号',
  Ps: '起始标点',
  Pe: '结束标点',
  Pi: '起始引号',
  Pf: '结束引号',
  Po: '其他标点',
  Sm: '数学符号',
  Sc: '货币符号',
  Sk: '修饰符号',
  So: '其他符号',
  Zs: '空格分隔符',
  Zl: '行分隔符',
  Zp: '段分隔符',
  Cc: '控制字符',
  Cf: '格式字符',
  Cs: '代理码位',
  Co: '私用字符',
  Cn: '未指派',
};
function unicodeRecord(cp, data) {
  if (!unicodeIndexes.has(data)) unicodeIndexes.set(data, new Map(data.rows.map((r) => [r[0], r])));
  const explicit = unicodeIndexes.get(data).get(cp);
  let r = explicit;
  if (!r) {
    const range = data.ranges.find((r) => cp >= r[0] && cp <= r[1]);
    r = [cp, range ? range[2] : '未指派', range?.[3] || 'Cn', range?.[4] || '', '', '', '', ''];
    if (range?.[2].startsWith('CJK Ideograph'))
      r[1] = 'CJK UNIFIED IDEOGRAPH-' + cp.toString(16).toUpperCase();
    if (range?.[2].startsWith('Tangut Ideograph'))
      r[1] = 'TANGUT IDEOGRAPH-' + cp.toString(16).toUpperCase();
    if (cp >= 0xac00 && cp <= 0xd7a3) {
      const l = [
          'G',
          'GG',
          'N',
          'D',
          'DD',
          'R',
          'M',
          'B',
          'BB',
          'S',
          'SS',
          '',
          'J',
          'JJ',
          'C',
          'K',
          'T',
          'P',
          'H',
        ],
        v = [
          'A',
          'AE',
          'YA',
          'YAE',
          'EO',
          'E',
          'YEO',
          'YE',
          'O',
          'WA',
          'WAE',
          'OE',
          'YO',
          'U',
          'WEO',
          'WE',
          'WI',
          'YU',
          'EU',
          'YI',
          'I',
        ],
        t = [
          '',
          'G',
          'GG',
          'GS',
          'N',
          'NJ',
          'NH',
          'D',
          'L',
          'LG',
          'LM',
          'LB',
          'LS',
          'LT',
          'LP',
          'LH',
          'M',
          'B',
          'BS',
          'S',
          'SS',
          'NG',
          'J',
          'C',
          'K',
          'T',
          'P',
          'H',
        ],
        n = cp - 0xac00;
      r[1] =
        'HANGUL SYLLABLE ' + l[Math.floor(n / 588)] + v[Math.floor((n % 588) / 28)] + t[n % 28];
    }
  }
  return r;
}
function unicodeRows(data) {
  const records = [...data.rows];
  // UCD First/Last ranges carry real characters, not representative samples.
  // Resolve their names through the same owner used by direct code-point lookup.
  for (const [start, end] of data.ranges)
    for (let cp = start; cp <= end; cp++) records.push(unicodeRecord(cp, data));
  return records.sort((a, b) => a[0] - b[0]);
}
export function unicodePoint(cp, data) {
  const r = unicodeRecord(cp, data);
  const hex = cp.toString(16).toUpperCase().padStart(4, '0'),
    safe = !['Cc', 'Cf', 'Cs', 'Cn'].includes(r[2]),
    character = safe ? String.fromCodePoint(cp) : '（不可见或未指派）';
  const rangeName = (list) => unicodeRange(list, cp)?.[2] || '未指定';
  const annotation = unicodeAnnotation(String.fromCodePoint(cp)),
    script = rangeName(data.scripts),
    block = rangeName(data.blocks),
    scriptChinese = unicodeScriptLabels(script);
  return row(
    hex,
    'U+' + hex + ' · ' + character + (annotation?.names[0] ? ' · ' + annotation.names[0] : ''),
    field(
      ['中文注释（CLDR）', annotation?.names.join('、')],
      ['中文关键词（CLDR）', annotation?.keywords.join('、')],
      ['名称（Unicode 原文）', r[1]],
      ['类别', (category[r[2]] || r[2]) + ' · ' + r[2]],
      ['文字系统', scriptChinese.length ? scriptChinese[0] + ' · ' + script : script],
      ['区块', UNICODE_BLOCK_LABELS[block] ? UNICODE_BLOCK_LABELS[block] + ' · ' + block : block],
      ['别名', (data.aliases[String(cp)] || []).join('、')],
      ['十进制码位', cp],
      [
        'UTF-8',
        r[2] === 'Cs'
          ? '代理码位不能单独编码'
          : Array.from(new TextEncoder().encode(String.fromCodePoint(cp)), (n) =>
              n.toString(16).padStart(2, '0'),
            ).join(' '),
      ],
      ['分解映射', r[4]],
      ['数值', r[5] || derivedNumeric(cp, data.version)],
      ['大写映射', r[6] && 'U+' + r[6]],
      ['小写映射', r[7] && 'U+' + r[7]],
    ),
  );
}
function unicodeSequence(character, annotation) {
  const points = Array.from(
    character,
    (c) => 'U+' + c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0'),
  );
  return row(
    'seq:' + points.join('-'),
    character + ' · ' + annotation.names[0],
    field(
      ['中文注释（CLDR）', annotation.names.join('、')],
      ['中文关键词（CLDR）', annotation.keywords.join('、')],
      ['序列码位', points.join(' ')],
      [
        'UTF-8',
        Array.from(new TextEncoder().encode(character), (n) =>
          n.toString(16).padStart(2, '0'),
        ).join(' '),
      ],
      ['说明', '这是一个 CLDR 已注释的字符序列，不是单个 Unicode 码位。'],
    ),
  );
}
export function colorLab(hex) {
  const rgb = hex
    .replace('#', '')
    .match(/../g)
    .map((x) => parseInt(x, 16) / 255)
    .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  const [r, g, b] = rgb;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047),
    y = f(r * 0.2126729 + g * 0.7151522 + b * 0.072175),
    z = f((r * 0.0193339 + g * 0.119192 + b * 0.9503041) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export const REFERENCE_DATASETS = Object.freeze([
  'countries',
  'airports',
  'ports',
  'unicode',
  'iching',
  'tarot',
  'colors',
  'geology',
]);
export function queryRecords(kind, p, data, countries = [], chineseNames = {}) {
  const localized = (_kind, id) => chineseNames[id];
  if (!REFERENCE_DATASETS.includes(kind)) throw Error('未知资料库。');
  const q = fold(String(p.query || '').trim());
  if (q.length > 10000) throw Error('查询内容过长。');
  const terms = q.split(/\s+/);
  const matches = (values) => {
    if (!q) return true;
    const text = fold(values.join(' '));
    return terms.every((term) => text.includes(term));
  };
  const named = (...names) => names.some((name) => name && fold(name) === q);
  let records = [];
  if (p.recordId && Array.isArray(data) && !['unicode', 'colors', 'geology'].includes(kind))
    data = data.filter(
      (r) =>
        String(kind === 'airports' ? r[0] : kind === 'ports' ? r[0] + r[1] : r.id) ===
        String(p.recordId),
    );
  const page = Math.max(0, Math.floor(Number(p.page) || 0)),
    size = 24;
  const paginate = (items, convert = (x) => x, byName, byCode) => {
    if (q && byName) items = preferExact(items, byName, byCode);
    return {
      total: items.length,
      page,
      items: items.slice(page * size, (page + 1) * size).map(convert),
      note: items.length ? '' : '本地收录范围内没有匹配项，请调整条件。',
    };
  };
  if (kind === 'countries')
    return paginate(
      data.filter(
        (r) =>
          (!p.region || r.continent === p.region) &&
          matches([
            r.id,
            r.name,
            r.english,
            r.native,
            r.capital,
            ...(localized('capitals', r.id)?.names || []),
            ...r.currency,
            ...r.phone,
            ...r.phone.map((phone) => '+' + phone),
          ]),
      ),
      (r) =>
        row(
          r.id,
          r.name,
          field(
            ['代码', r.id],
            ['英文名', r.english],
            ['当地名称', r.native],
            ['所属洲', r.continent],
            ['首都中文名称', localized('capitals', r.id)?.name],
            ['首都（来源原文）', r.capital || '未列出'],
            ['首都中文来源', localized('capitals', r.id)?.source],
            ['国际电话区号', r.phone.map((x) => '+' + x)],
            ['货币代码', r.currency],
            ['语言代码', r.languages],
          ),
          { flag: r.flag ? r.id.toLowerCase() : null, currencyCodes: r.currency },
        ),
      (r) =>
        named(
          r.name,
          r.english,
          r.native,
          r.capital,
          ...(localized('capitals', r.id)?.names || []),
        ),
      (r) =>
        r.id.toLowerCase() === q ||
        r.phone.some((phone) => String(phone) === q || '+' + phone === q),
    );
  else if (kind === 'airports')
    return paginate(
      data.filter(
        (r) =>
          (!p.region || r[4] === p.region.toUpperCase()) &&
          (!p.filter || r[5] === p.filter) &&
          matches([
            r[0],
            r[1],
            r[2],
            r[3],
            r[4],
            countryLabel(r[4], countries),
            ...(localized('airports', r[0])?.names || []),
          ]),
      ),
      (r) =>
        row(
          r[0],
          r[1]
            ? r[1] + ' · ' + (localized('airports', r[0])?.name || r[2])
            : r[0] + ' · ' + (localized('airports', r[0])?.name || r[2]),
          field(
            ['机场名称（原文）', r[2]],
            ['中文名称／别名', localized('airports', r[0])?.names],
            ['中文名称来源', localized('airports', r[0])?.source],
            ['ICAO／本地标识', r[0]],
            ['IATA', r[1] || '未分配'],
            ['城市（原文）', r[3]],
            ['国家／地区', countryLabel(r[4], countries) + ' · ' + r[4]],
            ['类型', types[r[5]] || r[5]],
            ['纬度 / 经度', r[6] + ' / ' + r[7]],
            ['海拔（英尺）', r[8]],
            ['定期航班', r[9] === 'yes' ? '有' : '无或未标注'],
          ),
          {
            country: r[4],
            point: r[6] !== '' && r[7] !== '' ? [Number(r[7]), Number(r[6])] : null,
          },
        ),
      (r) => named(r[2], r[3], ...(localized('airports', r[0])?.names || [])),
      (r) => fold(r[0]) === q || fold(r[1]) === q,
    );
  else if (kind === 'ports') {
    const code = q.toUpperCase();
    const exact = (r) => r[0] + r[1] === code;
    const ports = data.filter(
      (r) =>
        (!p.region || r[0] === p.region.toUpperCase()) &&
        (!p.filter || r[5].includes(p.filter)) &&
        matches([
          r[0] + r[1],
          r[2],
          r[3],
          r[0],
          countryLabel(r[0], countries),
          ...(localized('ports', r[0] + r[1])?.names || []),
        ]),
    );
    const byName = (r) => named(r[2], r[3], ...(localized('ports', r[0] + r[1])?.names || []));
    return paginate(
      ports,
      (r) =>
        row(
          r[0] + r[1],
          r[0] + r[1] + ' · ' + (localized('ports', r[0] + r[1])?.name || r[2]),
          field(
            ['地点名称（原文）', r[2]],
            ['中文名称／别名', localized('ports', r[0] + r[1])?.names],
            ['中文名称来源', localized('ports', r[0] + r[1])?.source],
            ['国家／地区', countryLabel(r[0], countries) + ' · ' + r[0]],
            ['行政区代码', r[4]],
            [
              '地点功能',
              r[5]
                .split('')
                .map(
                  (c) =>
                    ({
                      1: '港口',
                      2: '铁路',
                      3: '公路',
                      4: '机场',
                      5: '邮政交换',
                      6: '多式联运',
                      7: '固定运输设施',
                      B: '边境口岸',
                    })[c],
                )
                .filter(Boolean)
                .join('、') || '未明确',
            ],
            ['状态代码', r[6]],
            ['坐标（原记录）', r[7] || '未提供'],
            ['IATA', r[8]],
            ['记录年月（YYMM）', r[9]],
            ['变更标记', r[10]],
            ['原始备注', r[11]],
          ),
          { country: r[0], point: parsePortCoordinate(r[7]) },
        ),
      byName,
      exact,
    );
  } else if (kind === 'unicode') {
    if (p.mode === 'name') {
      if (!q) throw Error('请输入中文注释、原文名称、文字系统、区块或类别代码。');
      const cps = unicodeRows(data)
        .filter((r) => {
          const annotation = unicodeAnnotation(String.fromCodePoint(r[0])),
            block = unicodeRange(data.blocks, r[0])?.[2],
            script = unicodeRange(data.scripts, r[0])?.[2];
          return matches([
            r[1],
            r[2],
            category[r[2]],
            block,
            UNICODE_BLOCK_LABELS[block],
            script,
            ...unicodeScriptLabels(script),
            ...(data.aliases[String(r[0])] || []),
            ...(annotation?.names || []),
            ...(annotation?.keywords || []),
          ]);
        })
        .map((r) => ({ cp: r[0], name: r[1] }));
      const sequences = unicodeAnnotatedSequences()
        .filter(([character, annotation]) =>
          matches([character, ...annotation.names, ...annotation.keywords]),
        )
        .map(([character, annotation]) => ({ character, annotation }));
      return paginate(
        [...cps, ...sequences],
        (entry) =>
          entry.cp === undefined
            ? unicodeSequence(entry.character, entry.annotation)
            : unicodePoint(entry.cp, data),
        (entry) =>
          entry.cp === undefined
            ? named(entry.character, ...entry.annotation.names)
            : named(
                entry.name,
                ...(data.aliases[entry.cp] || []),
                ...(unicodeAnnotation(String.fromCodePoint(entry.cp))?.names || []),
              ),
      );
    } else {
      const input = String(p.query || '');
      if (!input) throw Error('请输入字符或 U+XXXX 码位。');
      const codeInput = input.trim();
      let cps;
      if (/^(?:U\+|0x)/i.test(codeInput)) {
        // Split at the next prefix before consuming hexadecimal digits. With
        // separate validation and extraction, 0x410x42 lost its second token.
        cps = codeInput
          .replace(/U\+|0x/gi, ' $&')
          .trim()
          .split(/[\s,，]+/)
          .map((token) => {
            if (!/^(?:U\+|0x)[0-9a-f]+$/i.test(token))
              throw Error('码位格式无效，请使用 U+0041 等十六进制写法。');
            return parseInt(token.slice(2), 16);
          });
      } else {
        cps = Array.from(input, (c) => c.codePointAt(0));
      }
      if (cps.length > 100) throw Error('一次最多查询 100 个码位。');
      if (cps.some((c) => c < 0 || c > 0x10ffff))
        throw Error('Unicode 码位范围为 U+0000–U+10FFFF。');
      return paginate(cps, (cp) => unicodePoint(cp, data));
    }
  } else if (kind === 'iching') {
    const items = p.mode === 'trigram' ? data.trigrams : data.hexagrams;
    records = items
      .filter((r) => {
        if (p.recordId && String(r.number) !== String(p.recordId)) return false;
        const binary = r.lines.join('');
        return p.bits
          ? binary === p.bits
          : matches([r.number, r.chineseName, r.character, r.pinyinName, ...r.names, binary]);
      })
      .sort((a, b) => Number(String(b.number) === q) - Number(String(a.number) === q))
      .map((r) =>
        row(
          String(r.number),
          r.character + ' ' + r.chineseName,
          field(
            ['编号', r.number],
            ['读音', r.pinyinName],
            ['阴阳爻（自下而上，阳1阴0）', r.lines.join('')],
            [
              '上卦',
              r.topTrigram ? data.trigrams.find((t) => t.number === r.topTrigram)?.chineseName : '',
            ],
            [
              '下卦',
              r.bottomTrigram
                ? data.trigrams.find((t) => t.number === r.bottomTrigram)?.chineseName
                : '',
            ],
            ['象', r.chineseImage],
          ),
          { lines: r.lines },
        ),
      );
  } else if (kind === 'tarot') {
    const deck = tarotDeck(p.deck),
      number = (r) => tarotCardArt(r, deck.id).number;
    const roman = romanRanks.indexOf(q);
    const rank = roman > 0 ? roman : /^\d+$/.test(q) ? Number(q) : null;
    const cards = data
      .filter(
        (r) =>
          (!p.filter || r.suit === p.filter) &&
          (rank !== null
            ? String(number(r)) === String(rank)
            : matches([r.name, r.english, number(r), r.suit, r.gloss, r.element])),
      )
      .sort((a, b) => (a.suit === '大阿尔卡那' && b.suit === a.suit ? number(a) - number(b) : 0));
    return paginate(cards, (r) => {
      const art = tarotCardArt(r, deck.id);
      return row(
        r.id,
        r.name,
        field(
          ['英文牌名', r.english],
          ['牌组／花色', r.suit],
          ['牌面编号', art.number],
          ['罗马序号', romanRanks[art.number]?.toUpperCase()],
          ['牌面版本', deck.label],
          ['元素对应', r.element],
          ['关键词（本站简述）', r.gloss],
        ),
        { tarot: true, tarotImage: art.file, tarotDeck: deck.id },
      );
    });
  } else if (kind === 'colors') {
    const input = String(p.query || '').trim();
    const basicColors = {
      __proto__: null,
      红: '#ff0000',
      蓝: '#0000ff',
      绿: '#008000',
      黑: '#000000',
      白: '#ffffff',
      黄: '#ffff00',
      紫: '#800080',
      橙: '#ffa500',
    };
    // Unprefixed names can themselves be valid short codes (e.g. Bee).
    const ambiguous = /^[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(input)
      ? data.find(([name]) => name.toLowerCase() === q)
      : null;
    const hex = ambiguous?.[1] ?? basicColors[q.replace(/色$/u, '')] ?? input;
    if (/^#?[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(hex)) {
      const colorHex = normalizeColorHex(hex);
      const lab = colorLab(colorHex);
      const nearest = data
        .map((r) => ({ r, d: Math.hypot(...colorLab(r[1]).map((n, i) => n - lab[i])) }))
        .sort((a, b) => a.d - b.d || Number(b.r === ambiguous) - Number(a.r === ambiguous))
        .slice(0, 48);
      return {
        colorHex,
        ...paginate(nearest, ({ r, d }) =>
          row(
            r[0],
            r[0],
            field(
              ['HEX', r[1]],
              [
                'RGB',
                r[1]
                  .slice(1)
                  .match(/../g)
                  .map((n) => parseInt(n, 16))
                  .join(', '),
              ],
              ['HSL', colorValues(r[1]).hsl],
              ['与输入色的 ΔE76', d.toFixed(3)],
            ),
            { swatch: r[1] },
          ),
        ),
      };
    } else {
      if (hex.startsWith('#')) throw Error('色值须为 #RGB 或 #RRGGBB。');
      const hits = data.filter(matches);
      const exact = hits.find(([name]) => name.toLowerCase() === input.toLowerCase());
      const result = paginate(
        hits,
        (r) =>
          row(
            r[0],
            r[0],
            field(
              ['HEX', r[1]],
              [
                'RGB',
                r[1]
                  .slice(1)
                  .match(/../g)
                  .map((n) => parseInt(n, 16))
                  .join(', '),
              ],
              ['HSL', colorValues(r[1]).hsl],
            ),
            { swatch: r[1] },
          ),
        exact && ((r) => r === exact),
      );
      if (exact) result.colorHex = normalizeColorHex(exact[1]);
      return result;
    }
  } else if (kind === 'geology') {
    let age = null;
    if (p.mode === 'age') {
      if (!q || !/^\d+(?:\.\d+)?$/.test(q) || Number(q) > 5000)
        throw Error('请输入 0–5000 的百万年数值（Ma）。');
      age = Number(q);
    }
    const era = geologicalName;
    return paginate(
      data.filter(
        (r) =>
          (!p.recordId || r.id === p.recordId) &&
          (!p.filter || r.rank === p.filter) &&
          (age === null
            ? matches([r.id, r.name, era(r), ...geologicalSearchNames(r), r.english, r.rank])
            : age >= r.end && age <= r.start),
      ),
      (r) =>
        row(
          r.id,
          era(r) + ' · ' + r.english,
          field(
            ['原地层名称', r.name],
            ['层级', r.rank === 'Super-Eon' ? '超宙' : r.rank],
            ['开始（百万年前）', r.start],
            ['结束（百万年前）', r.end],
            ['跨度（百万年）', +(r.start - r.end).toFixed(6)],
            ['上级', data.find((x) => x.id === r.parent)?.name || '无'],
          ),
          { swatch: r.color },
        ),
    );
  } else throw Error('未知查询工具。');
  return paginate(records);
}
