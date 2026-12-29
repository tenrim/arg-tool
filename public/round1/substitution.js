import { takeWorker } from '../prepared-worker.js';
import { element as uiElement, setState } from '../ui/index.js';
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
  download,
  copy,
  sendTo,
  webSource,
} from './common.js';
import { alphabet, partialDecode, validateMap, wordPattern, letters } from './analysis-engine.js';
import { resultRecording } from '../result-recording.js';
export function initSubstitution() {
  mount(
    'substitution',
    '单表替换',
    `<div class="r1-columns"><div class="surface">${field('英文密文', area('sub-input', '粘贴单表替换密文，保留空格和标点。', 10))}<div class="button-row wrap">${field('尝试组数', `<select id="sub-attempts"><option value="1">1 组 · 快速</option><option value="3" selected>3 组 · 推荐</option><option value="6">6 组 · 较慢</option></select>`)}${button('sub-solve', '自动求解', true)}${button('sub-stop', '停止')}</div>${status('sub-status')}<div id="sub-candidates" class="r1-candidates"></div></div><div class="surface"><h2>实时明文</h2>${area('sub-output', '未填写的映射显示为 ·。', 12)}<div class="button-row wrap">${button('sub-copy', '复制明文')}${button('sub-download', '导出替换表')}${button('sub-extract', '送到答案提取')}</div><h3>单词模式</h3><div id="sub-patterns" class="r1-patterns"></div></div></div><div class="surface r1-gap"><h2>替换表</h2><div id="sub-map" class="r1-map">${[...alphabet].map((c, i) => `<div><label>${c}<input id="sub-letter-${i}" data-index="${i}" maxlength="1" aria-label="密文 ${c} 对应的明文字母" autocomplete="off"></label><label class="r1-check"><input id="sub-lock-${i}" type="checkbox" aria-label="锁定 ${c} 的映射">锁定</label></div>`).join('')}</div><div class="button-row wrap">${button('sub-undo', '撤销映射')}${button('sub-clear', '清空映射')}${button('sub-identity', '按字母原样填充')}</div>${field('已知映射（密文=明文，可填单词）', `<input id="sub-crib" placeholder="例如 G=R QVW=THE" maxlength="300">`)}${button('sub-apply', '应用并锁定')}</div>`,
    [
      [
        'substitution-cipher-solver',
        'https://github.com/cateyelow/substitution-cipher-solver',
        '三元组评分与模拟退火求解 · MIT；本站增加锁定映射',
      ],
      webSource,
    ],
  );
  const recording = resultRecording({
    id: 'substitution-result',
    anchor: $('sub-copy').parentElement,
    onLeave: () => cancel(),
  });
  let key = Array(26).fill(''),
    locked = Array(26).fill(false),
    history = [],
    worker = null,
    generation = 0;
  const cancel = () => {
    recording.clear();
    generation++;
    worker?.terminate();
    worker = null;
    $('sub-solve').disabled = false;
    setState($('sub-solve'), { busy: false });
  };
  const save = () => {
    history.push({ key: [...key], locked: [...locked] });
    if (history.length > 80) history.shift();
  };
  function render() {
    for (let i = 0; i < 26; i++) {
      $('sub-letter-' + i).value = key[i];
      $('sub-lock-' + i).checked = locked[i];
    }
    $('sub-output').value = partialDecode($('sub-input').value, key);
    $('sub-undo').disabled = !history.length;
    const words = [
      ...new Set(
        $('sub-input')
          .value.toUpperCase()
          .match(/[A-Z]{2,}/g) || [],
      ),
    ].slice(0, 40);
    $('sub-patterns').textContent = words.map((w) => `${w} → ${wordPattern(w)}`).join('　');
    if ($('sub-input').value)
      recording.publish({
        text: JSON.stringify(
          {
            ciphertext: $('sub-input').value,
            plaintext: partialDecode($('sub-input').value, key),
            mapping: Object.fromEntries([...alphabet].map((c, i) => [c, key[i]])),
            locked: [...alphabet].filter((c, i) => locked[i]),
          },
          null,
          2,
        ),
        name: '单表替换.json',
      });
    else recording.clear();
  }
  const invalidate = () => {
    cancel();
    $('sub-candidates').replaceChildren();
  };
  $('sub-output').readOnly = true;
  $('sub-input').addEventListener('input', () => {
    invalidate();
    render();
    setStatus('sub-status', '');
  });
  for (let i = 0; i < 26; i++) {
    $('sub-letter-' + i).addEventListener('input', () => {
      const next = [...key];
      next[i] = $('sub-letter-' + i).value.toUpperCase();
      try {
        validateMap(next);
        save();
        key = next;
        if (!key[i]) locked[i] = false;
        invalidate();
        render();
        setStatus('sub-status', '');
      } catch (e) {
        render();
        setStatus('sub-status', e.message, true);
      }
    });
    $('sub-lock-' + i).onchange = () => {
      if (!key[i]) {
        $('sub-lock-' + i).checked = false;
        setStatus('sub-status', '先填写对应字母，再锁定。', true);
        return;
      }
      save();
      locked[i] = $('sub-lock-' + i).checked;
      invalidate();
      render();
    };
  }
  action('sub-apply', 'sub-status', () => {
    const terms = $('sub-crib')
        .value.toUpperCase()
        .trim()
        .split(/[\s,，;；]+/),
      next = [...key],
      locks = [...locked];
    for (const t of terms) {
      const m = t.match(/^([A-Z]+)=([A-Z]+)$/);
      if (!m || m[1].length !== m[2].length)
        throw Error('请使用等长的“密文=明文”格式，例如 QVW=THE。');
      for (let j = 0; j < m[1].length; j++) {
        const i = alphabet.indexOf(m[1][j]);
        if (locks[i] && next[i] !== m[2][j])
          throw Error('已知条件与锁定映射冲突，请先取消相应锁定。');
        next[i] = m[2][j];
        locks[i] = true;
      }
    }
    validateMap(next);
    save();
    key = next;
    locked = locks;
    invalidate();
    render();
    setStatus('sub-status', '已知映射已应用并锁定。');
  });
  $('sub-undo').onclick = () => {
    if (!history.length) return;
    invalidate();
    ({ key, locked } = history.pop());
    render();
  };
  $('sub-clear').onclick = () => {
    save();
    invalidate();
    key.fill('');
    locked.fill(false);
    render();
  };
  $('sub-identity').onclick = () => {
    save();
    invalidate();
    key = [...alphabet];
    locked.fill(false);
    render();
  };
  action('sub-solve', 'sub-status', () => {
    validateMap(key);
    const text = $('sub-input').value,
      n = letters(text).length;
    if (n < 20) throw Error('自动求解至少需要 20 个英文字母；更短的题请使用手动替换。');
    if (text.length > 20000) throw Error('最多输入 20,000 个字符。');
    cancel();
    const gen = generation;
    worker = takeWorker(new URL('./substitution-worker.js', import.meta.url), { type: 'module' });
    const w = worker;
    $('sub-solve').disabled = true;
    setState($('sub-solve'), { busy: true });
    $('sub-candidates').replaceChildren();
    setStatus('sub-status', '正在搜索替换表，可随时停止…');
    const timer = setTimeout(() => {
      if (worker === w) {
        cancel();
        setStatus('sub-status', '已达到 90 秒上限，保留已找到的候选。');
      }
    }, 90000);
    w.onmessage = ({ data }) => {
      if (gen !== generation) return;
      if (data.error) {
        clearTimeout(timer);
        cancel();
        setStatus('sub-status', data.error, true);
        return;
      }
      $('sub-candidates').replaceChildren();
      for (const [i, r] of data.results.entries()) {
        const b = uiElement('button');
        b.className = 'secondary-button';
        b.textContent = `候选 ${i + 1} · 评分 ${r.score.toFixed(1)} · ${r.plaintext.slice(0, 110)}`;
        b.onclick = () => {
          save();
          key = [...r.key];
          render();
          setStatus('sub-status', '已应用候选，可继续手动修正。');
        };
        $('sub-candidates').append(b);
      }
      setStatus(
        'sub-status',
        `已完成 ${data.progress} 组。点击候选应用；评分是英文相似程度，不是正确概率。`,
      );
      if (data.done) {
        clearTimeout(timer);
        w.terminate();
        worker = null;
        $('sub-solve').disabled = false;
        setState($('sub-solve'), { busy: false });
      }
    };
    w.onerror = () => {
      clearTimeout(timer);
      cancel();
      setStatus('sub-status', '求解组件出错，请重试。', true);
    };
    w.postMessage({
      text,
      attempts: +$('sub-attempts').value,
      runs: 3,
      locked: Object.fromEntries(key.map((c, i) => [i, c]).filter(([i, c]) => locked[i] && c)),
    });
  });
  $('sub-stop').onclick = () => {
    cancel();
    setStatus('sub-status', '已停止，已找到的候选仍可使用。');
  };
  action('sub-copy', 'sub-status', async () => {
    const version = generation,
      text = $('sub-output').value;
    const current = () =>
      version === generation && text === $('sub-output').value && recording.visible();
    if ((await copy(text, current)) && current()) setStatus('sub-status', '明文已复制。');
  });
  $('sub-download').onclick = () =>
    download(
      JSON.stringify(
        {
          ciphertext: $('sub-input').value,
          plaintext: $('sub-output').value,
          mapping: Object.fromEntries([...alphabet].map((c, i) => [c, key[i]])),
          locked: [...alphabet].filter((c, i) => locked[i]),
        },
        null,
        2,
      ),
      '单表替换.json',
      'application/json',
    );
  $('sub-extract').onclick = () => sendTo('extract-input', $('sub-output').value, 'extract');
  window.addEventListener('pagehide', cancel);
  render();
}
