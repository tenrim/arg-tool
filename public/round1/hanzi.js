import { mountHanziFull } from './hanzi-full.js';
import { onDisconnect } from '../ui/index.js';
import { componentMatches, hanziProperties, lookupPinyin } from './hanzi-components.js';
import { contextualPinyin, pinyinColumn, hanziColumn } from './hanzi-resources.js';
import {
  $,
  esc,
  field,
  area,
  button,
  status,
  action,
  mount,
  setStatus,
  script,
  download,
  sendTo,
} from './common.js';
let loading;
async function load() {
  if (!loading)
    loading = (async () => {
      await script('./vendor/hanzi-full/cnchar-all.js');
      window.cnchar.setResourceBase(new URL('../vendor/hanzi-full/data/', import.meta.url).href);
      const [pinyin, opencc, cn, tw, raw] = await Promise.all([
        import('../vendor/round1/pinyin-pro/dist/index.mjs'),
        import('../vendor/round1/opencc-js/full.js'),
        fetch('./vendor/round1/telegraph/data/cn.json').then((r) => {
          if (!r.ok) throw Error('电码数据未载入');
          return r.json();
        }),
        fetch('./vendor/round1/telegraph/data/tw.json').then((r) => r.json()),
        fetch('./vendor/round1/makemeahanzi/dictionary.txt').then((r) => {
          if (!r.ok) throw Error('部件数据未载入');
          return r.text();
        }),
      ]);
      return {
        cc: window.cnchar,
        pinyin: pinyin.pinyin,
        opencc,
        cn,
        tw,
        dict: new Map(
          raw
            .trim()
            .split('\n')
            .map((l) => {
              const d = JSON.parse(l);
              return [d.character, d];
            }),
        ),
      };
    })().catch((e) => {
      loading = null;
      throw e;
    });
  return loading;
}
import { resultRecording } from '../result-recording.js';
export function initHanzi() {
  mount(
    'hanzi',
    '汉字工具',
    `<div class="r1-columns"><div class="surface">${field('汉字、词语或编码', area('hanzi-input', '输入汉字批量查看属性；反查时输入读音、笔画数、部件或编码。', 7))}${field('处理方式', `<select id="hanzi-mode"><option value="info">逐字属性与笔顺</option><option value="pinyin">拼音 / 声母 / 韵母 / 声调</option><option value="simplified">转简体</option><option value="traditional">转繁体</option><option value="sound">按拼音反查汉字</option><option value="stroke">按笔画数反查汉字</option><option value="component">按部件反查汉字</option><option value="idiom">成语查询（? 代表一个字）</option><option value="xhy">歇后语查询</option><option value="four">四角号码 → 汉字</option><option value="cangjie">仓颉码 → 汉字</option><option value="wubi">五笔码 → 汉字</option><option value="tele-encode">汉字 → 电报码</option><option value="tele-decode">电报码 → 汉字</option></select>`)}${field('电码表', `<select id="hanzi-table"><option value="cn">大陆表</option><option value="tw">台湾表</option></select>`)}<div class="button-row wrap">${button('hanzi-run', '开始查询', true)}${button('hanzi-download', '下载结果')}${button('hanzi-extract', '送到答案提取')}</div>${status('hanzi-status')}</div><div class="surface"><h2>查询结果</h2>${area('hanzi-output', '结果在这里显示。', 14)}${field('从逐字属性提取', `<select id="hanzi-property"><option value="character">汉字</option><option value="stroke">笔画数</option><option value="pinyin">拼音</option><option value="initial">拼音首字母</option><option value="tone">声调</option><option value="radical">部首</option><option value="sijiao">四角号码</option><option value="fiveStroke">五笔编码</option></select>`)}${button('hanzi-project', '提取此列')}</div></div><div id="hanzi-detail" class="surface r1-gap" hidden></div>`,
    [
      [
        'cnchar-data',
        'https://github.com/cn-char/cnchar-data',
        '完整本地资源；MIT 与文鼎 APL 分别保留',
      ],
      [
        'cnchar',
        'https://github.com/theajack/cnchar',
        '笔画、笔顺、部首、成语、歇后语和汉字编码 · MIT',
      ],
      ['pinyin-pro', 'https://github.com/zh-lx/pinyin-pro', '语境拼音与音调分析 · MIT'],
      ['OpenCC-JS', 'https://github.com/nk2028/opencc-js', '简繁转换 · MIT / Apache-2.0 数据'],
      [
        'Make Me a Hanzi',
        'https://github.com/skishore/makemeahanzi',
        '汉字结构分解数据 · 见随附 COPYING',
      ],
      [
        'chinese-telegraph-code',
        'https://github.com/kirklin/chinese-telegraph-code',
        '电码表 · MIT / Unicode 数据许可',
      ],
    ],
  );
  mountHanziFull($('panel-hanzi'), load);
  const prepareLibrary = ({ detail }) => {
    if (detail?.name === 'hanzi' && !navigator.connection?.saveData)
      script('./vendor/hanzi-full/cnchar-all.js').catch(() => {});
  };
  document.addEventListener('arg:panelchange', prepareLibrary);
  onDisconnect($('panel-hanzi'), () =>
    document.removeEventListener('arg:panelchange', prepareLibrary),
  );
  const recording = resultRecording({
    id: 'hanzi-result',
    anchor: $('hanzi-output').parentElement,
    onLeave: clearQuery,
  });
  let rows = [],
    result = '',
    projected = '',
    generation = 0;
  $('hanzi-output').readOnly = true;
  function showResult(text, column = '') {
    result = text;
    projected = column;
    $('hanzi-output').value = text;
    $('hanzi-download').disabled = $('hanzi-extract').disabled = !text;
    $('hanzi-project').disabled = !rows.length;
    if (text) recording.publish({ text, name: column ? '汉字属性提取.txt' : '汉字查询.txt' });
    else recording.clear();
  }
  function clearQuery() {
    generation++;
    rows = [];
    showResult('');
    $('hanzi-detail').hidden = true;
    setStatus('hanzi-status', '');
  }
  clearQuery();
  for (const id of ['hanzi-input', 'hanzi-mode', 'hanzi-table']) {
    $(id).addEventListener('input', clearQuery);
    if ($(id).matches('select')) $(id).addEventListener('change', clearQuery);
  }
  function clearProjection() {
    if (projected && projected !== $('hanzi-property').value) {
      showResult('');
      setStatus('hanzi-status', '');
    }
  }
  $('hanzi-property').addEventListener('input', clearProjection);
  $('hanzi-property').addEventListener('change', clearProjection);
  action('hanzi-run', 'hanzi-status', async () => {
    clearQuery();
    const gen = generation,
      raw = $('hanzi-input').value,
      text = raw.trim(),
      mode = $('hanzi-mode').value;
    if (!text) throw Error('请先输入查询内容。');
    if (raw.length > 4000 || [...raw].length > 2000) throw Error('单次最多输入 2,000 个字符。');
    setStatus('hanzi-status', '正在载入本地字库…');
    const library = await load().catch((error) => {
      if (gen === generation) throw error;
    });
    if (gen !== generation) return;
    const { cc, pinyin, opencc, cn, tw, dict } = library;
    let out = '';
    const table = $('hanzi-table').value === 'cn' ? cn : tw;
    if (mode === 'info') {
      rows = hanziProperties(text, library);
      out = rows
        .map(
          (r) =>
            `${r.character}　${r.pinyin || '拼音未收录'}　${r.stroke ? r.stroke + ' 笔' : '笔画未收录'}　部首 ${r.radical || '未收录'}\n结构：${r.decomposition}\n笔顺：${r.order || '未收录'}\n四角：${r.sijiao || '未收录'}　五笔：${r.fiveStroke || '未收录'}　仓颉：${r.cangjie || '未收录'}　${r.unicode}`,
        )
        .join('\n\n');
    } else if (mode === 'pinyin') {
      const marked = contextualPinyin(text, pinyin);
      const numbered = contextualPinyin(text, pinyin, 'num');
      out = [
        '拼音：' + pinyinColumn(marked),
        '数字声调：' + pinyinColumn(numbered),
        '声母：' + pinyinColumn(marked, 'initial'),
        '韵母：' + pinyinColumn(marked, 'final'),
        '首字母：' + pinyinColumn(numbered, 'first'),
      ].join('\n');
    } else if (mode === 'simplified' || mode === 'traditional')
      out = opencc.Converter({
        from: mode === 'simplified' ? 't' : 'cn',
        to: mode === 'simplified' ? 'cn' : 't',
      })(raw);
    else if (mode === 'sound') out = lookupPinyin(cc, text);
    else if (mode === 'stroke') {
      const n = Number(text);
      if (!Number.isInteger(n) || n < 1 || n > 64) throw Error('请输入 1–64 的整数笔画数。');
      out = [...new Set([...cc.strokeToWord(n), ...cc.strokeToWord(n, 'trad')])].join(' ');
    } else if (mode === 'component') {
      out = componentMatches(dict, text).join(' ');
    } else if (mode === 'idiom') {
      const pattern = [...text],
        matches = /[?？]/.test(text)
          ? cc
              .idiom(
                pattern.map((c) => (/[?？]/.test(c) ? '' : c)),
                'char',
              )
              .filter((word) => [...word].length === pattern.length)
          : cc.idiom(text);
      out = matches.join('\n');
    } else if (mode === 'xhy') out = cc.xhy(text, 'fuzzy').join('\n');
    else if (mode === 'four' || mode === 'cangjie') {
      const entries = Object.entries({ ...cc.code.dict.code, ...cc.trad.dict.code });
      out = text
        .split(/\s+/)
        .map((t) => {
          const q = t.toUpperCase();
          if (mode === 'four' && !/^\d{4,5}$/.test(q)) throw Error('四角号码应为四位或五位数字。');
          if (mode === 'cangjie' && !/^[A-Z]{1,5}$/.test(q))
            throw Error('仓颉码应为 1–5 个英文字母。');
          const matches = entries
            .filter(([, v]) => {
              const code = v.split(' ')[mode === 'four' ? 0 : 1];
              return mode === 'four' && q.length === 4 ? code.startsWith(q) : code === q;
            })
            .map(([ch]) => ch);
          return q + ' → ' + (matches.join(' ') || '未收录');
        })
        .join('\n');
    } else if (mode === 'wubi') {
      const entries = Object.entries({ ...cc.input.dict.wubi, ...cc.trad.dict.wubi });
      out = text
        .split(/\s+/)
        .map((t) => {
          const q = t.toUpperCase();
          if (!/^[A-Y]{1,4}$/.test(q))
            throw Error('五笔码应为 1–4 个 A–Y 字母；不足四位时按前缀查询。');
          const matches = entries
            .filter(([, v]) => v.split(' ').some((code) => code.startsWith(q)))
            .map(([ch, v]) => ch + ' ' + v.replace(' ', ' / '));
          return q + ' → ' + (matches.join('，') || '未收录');
        })
        .join('\n');
    } else if (mode === 'tele-encode')
      out = [...text]
        .map((ch) => {
          const found = table.filter((r) => r.character === ch);
          return ch + ' → ' + (found.map((r) => r.code).join('/') || '未收录');
        })
        .join('\n');
    else if (mode === 'tele-decode')
      out = text
        .split(/[\s,，]+/)
        .map((code) => {
          if (!/^\d{4}$/.test(code)) throw Error('电报码应为四位数字，用空格分隔。');
          return (
            code +
            ' → ' +
            (table
              .filter((r) => r.code === code)
              .map((r) => r.character)
              .join('/') || '未收录')
          );
        })
        .join('\n');
    if (gen !== generation) return;
    showResult(out);
    if (!out) {
      $('hanzi-output').value = '未找到匹配结果。';
      setStatus('hanzi-status', '未找到匹配结果。');
      return;
    }
    setStatus(
      'hanzi-status',
      rows.length ? `已查询 ${rows.length} 个汉字（属性查询最多 300 字）。` : '查询完成。',
    );
  });
  action('hanzi-project', 'hanzi-status', () => {
    if (!rows.length) throw Error('请先执行“逐字属性与笔顺”。');
    const column = $('hanzi-property').value;
    showResult(hanziColumn(rows, column), column);
    setStatus('hanzi-status', `已提取 ${rows.length} 个汉字的属性。`);
  });
  $('hanzi-download').onclick = () => {
    if (result) download(result, '汉字查询.txt');
  };
  $('hanzi-extract').onclick = () => sendTo('extract-input', result, 'extract');
}
