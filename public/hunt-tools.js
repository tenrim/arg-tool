import { lookupWorker, releaseLookup } from './idle-worker.js';
import { extractAnswer } from './hunt-extract.js';
import { sendTo } from './round1/common.js';
import {
  element as uiElement,
  insert as uiInsert,
  render as uiRender,
  Field,
  Select,
  Option,
  Textarea,
  Input,
  CheckGroup,
  FormGrid,
  Button,
  Toolbar,
} from './ui/index.js';
import { ENGLISH_DATASETS, validateWordLimits, wordGrid } from './expansion/hunt-data.js';
import { notebookActions } from './handoff/button.js';
import { resultRecording } from './result-recording.js';
const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function download(data, name, type = 'text/plain;charset=utf-8') {
  const u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const a = uiElement('a');
  a.href = u;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
export function script(url) {
  return new Promise((resolve, reject) => {
    const s = uiElement('script');
    s.src = url;
    s.onload = resolve;
    s.onerror = () => {
      s.remove();
      reject(Error('组件载入失败，请重试。'));
    };
    document.head.append(s);
  });
}
const footer = (items) =>
  `<footer class="tool-provenance">${items.map(([name, url, role]) => `<p><a href="${url}" target="_blank" rel="noopener noreferrer">${name}</a> · ${role}</p>`).join('')}</footer>`;
const source = {
  cipher: [
    '焖肉面',
    'https://github.com/philippica/cipher_machine',
    '查词与网格搜词算法 · BSD-3-Clause',
  ],
  chinese: [
    'ChinesePuzzleTool',
    'https://github.com/philippica/ChinesePuzzleTool',
    '汉字条件查询与随附词库 · BSD-2-Clause',
  ],
};
function section(id, title, index, content, sources) {
  return `<section class="panel" id="panel-${id}" hidden><div class="page-heading" data-index="${index}"><div><p class="eyebrow">// PUZZLEHUNT · 本地运算</p><h1>${title}</h1></div><span class="page-tag">输入线索 · 分析 · 提取</span></div>${content}${footer(sources)}</section>`;
}
const field = (label, html) => `<label class="hunt-field"><span>${label}</span>${html}</label>`;
const area = (id, placeholder, rows = 6) =>
  `<textarea id="${id}" rows="${rows}" spellcheck="false" placeholder="${placeholder}"></textarea>`;
const button = (id, title) => `<button id="${id}" class="primary-button">${title}</button>`;
const status = (id) => `<p id="${id}" class="status" role="status" aria-live="polite"></p>`;
let worker, queryTimer;
function stopQuery() {
  clearTimeout(queryTimer);
  worker?.terminate();
  worker = null;
}
function queryWorker(payload, statusId, result) {
  stopQuery();
  worker = lookupWorker(new URL('./hunt-worker.js', import.meta.url), { type: 'module' });
  const w = worker;
  $(statusId).textContent = '正在加载完整词库并检索…';
  queryTimer = setTimeout(() => {
    w.terminate();
    if (worker === w) {
      worker = null;
      $(statusId).textContent = '查询超过30秒，已停止；请缩小条件。';
    }
  }, 30000);
  w.onmessage = ({ data }) => {
    if (worker !== w) return;
    clearTimeout(queryTimer);
    if (data.error || payload.custom?.trim() || payload.mode === 'code') w.terminate();
    else releaseLookup(w);
    worker = null;
    if (data.error) {
      $(statusId).textContent = data.error;
      return;
    }
    $(statusId).textContent = data.total
      ? `找到 ${data.total} 项；文字与下载保留全部结果。`
      : '找到 0 项。';
    result(data.rows);
  };
  w.onerror = () => {
    if (worker !== w) return;
    clearTimeout(queryTimer);
    w.terminate();
    worker = null;
    $(statusId).textContent = '检索失败，请检查输入后重试。';
  };
  w.onmessageerror = w.onerror;
  w.postMessage(payload);
}
function action(id, statusId, fn) {
  $(id).addEventListener('click', async () => {
    try {
      await fn();
    } catch (e) {
      $(statusId).textContent = e.message || String(e);
    }
  });
}
export function initHuntTools() {
  uiInsert(
    $('main'),
    'beforeend',
    section(
      'words',
      '查词与搜词',
      '07',
      `
 <div class="hunt-tabs" role="group" aria-label="查词方式"><button data-word-tab="english" class="selected">英文查词</button><button data-word-tab="chinese">中文查词</button><button data-word-tab="grid">网格搜词</button></div>
 <div class="hunt-workspace"><div class="hunt-inputs">
 <div id="word-english">${field('查询方式', `<select id="word-mode"><option value="wildcard">通配符与重复字型</option><option value="anagram">字母重排 Anagram</option><option value="letters">使用给定字母组词</option><option value="regex">正则表达式</option><option value="fuzzy">相似词</option></select>`)}${field('单词或模式', `<input id="word-query" placeholder="例如：#a##le、A##A 或 silent" maxlength="180">`)}${field('允许的编辑距离', `<input id="word-distance" type="number" min="1" max="3" value="1">`)}</div>
 <div id="word-chinese" hidden>${field('汉字条件', `<input id="chinese-query" placeholder="例如：{h4}{h5}{h10}{h14}" maxlength="180">`)}<details><summary>中文查询语法</summary><p># 代表一个汉字，* 代表一个或多个汉字。{h4} 查 4 笔，{b木} 查木部件，{tA}{tA}{tB}{tB} 查 AABB，{z黑#} 查能与“黑”组词的字。用 &amp; 组合条件。</p><p>{pshan3} 精确匹配拼音 shan3，声调用 0–4 表示。也可用正则表达式，例如 {p.+an1} 查以 an 结尾的一声读音。</p></details></div>
 <div id="word-grid" hidden>${field('字母网格（每行等长）', area('word-grid-input', '粘贴网格，每行一排；空格会忽略。'))}${field('搜索路径', `<select id="word-grid-mode"><option value="straight">八方向直线 Word Search</option><option value="boggle">相邻格转弯 Boggle</option></select>`)}${field('最少字数', `<input id="word-min" type="number" min="2" max="30" value="3">`)}</div>
 <div id="word-custom-wrap">${field('自定义词表（可选）', area('word-custom', '留空使用随站词库。重排时每行一个词或短语。其他模式还可用空格、逗号或分号分隔。', 4))}</div><div class="button-row wrap">${button('word-run', '开始查找')}<button id="word-stop" class="secondary-button">停止</button></div>${status('word-status')}</div>
 <div class="hunt-results"><h2>匹配结果</h2><div id="word-grid-view" class="hunt-letter-grid" hidden></div><div id="word-hits" class="hunt-hits"></div>${area('word-output', '查询结果会显示在这里。', 15)}<div class="button-row wrap"><button id="word-download" class="quiet-button">下载结果</button><button id="word-extract" class="quiet-button">送到答案提取</button></div></div></div>`,
      [source.cipher, source.chinese],
    ),
  );
  let tab = 'english';
  document.querySelectorAll('[data-word-tab]').forEach(
    (b) =>
      (b.onclick = () => {
        tab = b.dataset.wordTab;
        for (const t of ['english', 'chinese', 'grid']) $('word-' + t).hidden = t !== tab;
        document
          .querySelectorAll('[data-word-tab]')
          .forEach((x) => x.classList.toggle('selected', x === b));
        $('word-custom-wrap').hidden = tab === 'chinese';
        clearWords();
      }),
  );
  $('word-mode').append(
    Option('包含字母／字母子集并集', 'contains'),
    Option('自定义代码谓词（本地 QuickJS）', 'code'),
  );
  const chineseDictionary = Select({
    id: 'chinese-dictionary',
    children: [
      Option('完整词语库 · 117,552 条', 'words'),
      Option('完整成语库 · 28,240 条', 'idioms'),
    ],
  });
  $('word-chinese').prepend(Field({ label: '中文词库', control: chineseDictionary }));
  $('word-chinese').querySelector('details').setAttribute('data-tool-help', '');
  const dictionary = Select({
      id: 'word-dictionary',
      children: ENGLISH_DATASETS.map((x) => Option(x.title, x.id)),
    }),
    filter = Select({
      id: 'word-filter',
      children: [
        ['31', '全部词类与低频词'],
        ['1', '名词'],
        ['2', '动词'],
        ['4', '形容词'],
        ['8', '副词'],
        ['16', '上游未分类／低频词'],
      ].map(([v, t]) => Option(t, v)),
    }),
    more = Input({ id: 'word-two', type: 'checkbox' }),
    code = Textarea({
      id: 'word-code',
      autoSize: true,
      minRows: 3,
      maxRows: 8,
      attrs: { maxlength: 65536, spellcheck: false },
      placeholder: 'word => word.length === 5 && word',
    }),
    codeField = Field({ label: '谓词函数 (word, tools) => 返回值', control: code }),
    twoField = CheckGroup({
      label: '组合查询',
      children: [Field({ label: '两词拼接匹配通配模式', control: more })],
    });
  $('word-custom-wrap').prepend(
    FormGrid({
      children: [
        Field({ label: '完整英文词库', control: dictionary }),
        Field({ label: '词类（上游默认词库有标记）', control: filter }),
      ],
    }),
  );
  $('word-english').append(twoField, codeField);
  let resultLease = null;
  const recording = notebookActions({ id: 'word-result', snapshot: () => resultLease });
  $('word-download').before(...recording.buttons);
  const distanceField = $('word-distance').closest('label'),
    queryField = $('word-query').closest('label');
  const syncWordMode = () => {
    const m = $('word-mode').value;
    distanceField.hidden = m !== 'fuzzy';
    codeField.hidden = m !== 'code';
    queryField.hidden = m === 'code';
    twoField.hidden = m !== 'wildcard';
  };
  $('word-mode').addEventListener('change', syncWordMode);
  syncWordMode();
  function setWords(text) {
    resultLease = text.trim() ? { value: { text } } : null;
    $('word-output').value = text;
    $('word-download').disabled = $('word-extract').disabled = !resultLease;
    recording.setEnabled(!!resultLease);
  }
  function clearWords() {
    stopQuery();
    setWords('');
    $('word-hits').replaceChildren();
    $('word-grid-view').hidden = true;
    $('word-status').textContent = '';
  }
  clearWords();
  document.addEventListener('arg:panelchange', ({ detail }) => {
    if (detail.name !== 'words') clearWords();
  });
  document.addEventListener('arg:nativetaskchange', ({ detail }) => {
    if (detail.panel === 'words') clearWords();
  });
  document
    .querySelectorAll(
      '#panel-words input,#panel-words textarea:not(#word-output),#panel-words select',
    )
    .forEach((e) => {
      e.addEventListener('input', clearWords);
      if (e.matches('select')) e.addEventListener('change', clearWords);
    });
  $('word-output').readOnly = true;
  action('word-run', 'word-status', () => {
    clearWords();
    const payload =
      tab === 'chinese'
        ? {
            task: 'chinese',
            query: $('chinese-query').value,
            chineseDataset: chineseDictionary.value,
          }
        : {
            task: tab === 'grid' ? 'wordsearch' : 'english',
            query: $('word-mode').value === 'code' ? code.value : $('word-query').value,
            mode: tab === 'grid' ? $('word-grid-mode').value : $('word-mode').value,
            grid: $('word-grid-input').value,
            custom: $('word-custom').value,
            dataset: dictionary.value,
            filter: +filter.value,
            moreWord: more.checked,
            distance: +$('word-distance').value,
            min: +$('word-min').value,
          };
    validateWordLimits(payload);
    queryWorker(payload, 'word-status', (rows) => {
      if (tab !== 'grid') {
        setWords(rows.join('\n'));
        return;
      }
      const matrix = wordGrid(payload.grid);
      const view = $('word-grid-view');
      view.hidden = false;
      view.style.gridTemplateColumns = `repeat(${matrix[0].length},2rem)`;
      uiRender(
        view,
        matrix
          .flat()
          .map((c) => `<span>${esc(c)}</span>`)
          .join(''),
      );
      setWords(
        rows
          .map(({ word, pos }) => {
            const path = payload.mode === 'boggle' ? pos : [pos[0], pos.at(-1)];
            return (
              word +
              '\t' +
              path
                .map(
                  (i) => Math.floor(i / matrix[0].length) + 1 + ',' + ((i % matrix[0].length) + 1),
                )
                .join(' → ')
            );
          })
          .join('\n'),
      );
      let hitPage = 0;
      const drawHits = () => {
        const host = $('word-hits');
        host.replaceChildren();
        const previous = Button({ text: '上一页匹配', disabled: hitPage === 0 }),
          next = Button({ text: '下一页匹配', disabled: (hitPage + 1) * 100 >= rows.length });
        previous.onclick = () => {
          hitPage--;
          drawHits();
        };
        next.onclick = () => {
          hitPage++;
          drawHits();
        };
        host.append(
          Toolbar({
            children: [
              previous,
              String(hitPage + 1) + ' / ' + Math.max(1, Math.ceil(rows.length / 100)),
              next,
            ],
          }),
        );
        rows.slice(hitPage * 100, (hitPage + 1) * 100).forEach((hit) => {
          const b = Button({ text: hit.word });
          b.onclick = () => {
            view.querySelectorAll('span').forEach((x) => x.classList.remove('selected'));
            hit.pos.forEach((i) => view.children[i]?.classList.add('selected'));
          };
          host.append(b);
        });
      };
      drawHits();
    });
  });
  $('word-stop').onclick = () => {
    clearWords();
    $('word-status').textContent = '已停止查询。';
  };
  $('word-download').onclick = () => {
    if (resultLease) download(resultLease.value.text, '查词结果.txt');
  };
  $('word-extract').onclick = () => {
    if (resultLease) sendTo('extract-input', resultLease.value.text, 'extract');
  };
  uiInsert(
    $('main'),
    'beforeend',
    section(
      'extract',
      '答案提取',
      '',
      ` <div class="hunt-extraction"><h2>答案提取</h2><div class="hunt-workspace">${field('答案 / 文本（每行一项）', area('extract-input', '输入各题答案或粘贴查词结果。'))}<div>${field('提取方式', `<select id="extract-mode"><option value="first">每行首字</option><option value="last">每行末字</option><option value="index">每行第 N 个字</option><option value="indices">按每行索引提取</option><option value="transpose">行列转置</option></select>`)}${field('索引（从 1 开始；多个索引用空格分开）', `<input id="extract-indices" value="1">`)}${button('extract-run', '提取')}${status('extract-status')}${area('extract-output', '提取结果', 4)}<button id="extract-download">下载提取结果</button></div></div></div>`,
      [
        [
          '浏览器 JavaScript',
          'https://developer.mozilla.org/zh-CN/docs/Web/JavaScript',
          '文本索引与行列转置',
        ],
      ],
    ),
  );
  let answer = '';
  const extractRecording = resultRecording({
    id: 'extract-result',
    anchor: $('extract-download'),
    onLeave: clearAnswer,
  });
  function clearAnswer() {
    answer = '';
    extractRecording.clear();
    $('extract-output').value = '';
    $('extract-status').textContent = '';
    $('extract-download').disabled = true;
  }
  clearAnswer();
  for (const id of ['extract-input', 'extract-mode', 'extract-indices'])
    $(id).addEventListener('input', clearAnswer);
  $('extract-mode').addEventListener('change', clearAnswer);
  action('extract-run', 'extract-status', () => {
    clearAnswer();
    answer = extractAnswer(
      $('extract-input').value,
      $('extract-mode').value,
      $('extract-indices').value,
    );
    $('extract-output').value = answer;
    $('extract-download').disabled = false;
    extractRecording.publish({ text: answer, name: '提取结果.txt' });
    $('extract-status').textContent = '提取完成。';
  });
  $('extract-output').readOnly = true;
  $('extract-download').onclick = () => {
    if (answer) download(answer, '提取结果.txt');
  };
  return { footer, section, field, area, button, status, action };
}
