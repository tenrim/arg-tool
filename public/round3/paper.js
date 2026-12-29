import { element as uiElement } from '../ui/index.js';
import {
  $,
  field,
  area,
  button,
  status,
  action,
  mount,
  setStatus,
  download,
} from '../round1/common.js';
import { workerJob } from '../round2/common.js';
import { TYPES, blankBoard, validateBoard, parseText, textOf, resultText } from './board-model.js';
const STORAGE = 'arg-paper-drafts-v1';
import { resultRecording } from '../result-recording.js';
export function initPaper(openCapability) {
  mount(
    'paper',
    '纸笔解题',
    `<div class="surface paper-intro"><div class="r1-controls">${field(
      '题型',
      `<select id="paper-type">${Object.entries(TYPES)
        .map(([k, v]) => `<option value="${k}">${v.name}</option>`)
        .join('')}</select>`,
    )}${field('行数', `<input id="paper-rows" type="number" min="2" max="15" value="9">`)}${field('列数', `<input id="paper-cols" type="number" min="2" max="15" value="9">`)}${button('paper-new', '新建空白题面')}</div><p data-tool-help id="paper-rule" class="help"></p></div>
 <div class="paper-layout"><div class="surface paper-board-surface"><div class="paper-toolbar"><h2>录入题面</h2><div>${button('paper-fit', '适应宽度')}${button('paper-larger', '放大格子')}</div></div><p data-tool-help id="paper-entry" class="help"></p><div id="paper-board-scroll" class="paper-board-scroll" aria-label="棋盘，可横向滚动"><div id="paper-board" class="paper-board" role="grid" aria-label="纸笔题面"></div></div><p id="paper-selected" class="help" aria-live="polite"></p><div id="paper-keypad" class="paper-keypad" aria-label="填写当前格子"></div><div class="r1-controls" id="paper-value-wrap">${field('当前格子的岛屿面积', `<input id="paper-value" type="number" min="1" max="225" inputmode="numeric">`)}${button('paper-set', '填写数字')}</div><div class="paper-toolbar">${button('paper-undo', '撤销')}${button('paper-redo', '重做')}${button('paper-erase', '擦除当前格')}</div></div>
 <div class="surface paper-side"><h2>求解当前题面</h2><div class="paper-actions">${button('paper-solve', '求解', true)}${button('paper-stop', '停止')}</div>${status('paper-status')}<div class="paper-actions">${button('paper-original', '查看题面')}${button('paper-result', '查看求解结果')}</div><p id="paper-result-note" class="help"></p><label class="r1-check" id="paper-crosses-wrap"><input type="checkbox" id="paper-crosses">显示确定不连线的 × 标记</label><div class="rule"></div><h2>结果与提取</h2>${field('求解结果文本', area('paper-output', '完成后在这里查看结果；未知项以 ? 表示。', 7))}<div class="paper-actions">${button('paper-copy-result', '复制结果')}${button('paper-save-result', '导出结果')}${button('paper-extract', '送到答案提取')}${button('paper-svg', '导出当前棋盘 SVG')}</div></div></div>
 <details class="surface paper-io"><summary>文本录题与文件保存</summary>${field('题面文本', area('paper-text', '在此粘贴条件，不接受网站题目链接。', 7))}<div class="paper-actions">${button('paper-import-text', '将文本应用到棋盘')}${button('paper-to-text', '读取当前题面文本')}${button('paper-export', '保存题面 JSON')}<label class="paper-file secondary-button">打开题面 JSON<input id="paper-file" type="file" accept=".json,application/json"></label></div>${status('paper-io-status')}</details>`,
    [
      [
        'cspuz_core / cspuz_rs_puzzles',
        'https://github.com/semiexp/cspuz_core',
        '固定提交 d88f99c · 数独、数回、数墙、照明的规则求解，本地 WebAssembly；MIT 主项目及随包依赖许可',
      ],
      [
        'Glucose SAT solver',
        'https://github.com/semiexp/glucose',
        'cspuz_core 使用的约束求解底层；许可原文随引擎保留',
      ],
      [
        '浏览器 Web API',
        'https://developer.mozilla.org/zh-CN/docs/Web/API',
        '本站中文棋盘、直接题面接口、触屏/键盘、撤销、草稿、SVG 与文件导入导出',
      ],
    ],
  );
  const recording = resultRecording({
    id: 'paper-result',
    anchor: $('paper-copy-result').parentElement,
    onLeave: (reason) => {
      // A panel departure cancels any import. A task switch invalidates the
      // current board revision, but may itself be part of a validated import.
      if (reason === 'panel-leave') fileRevision++;
      if (reason === 'task-change' || !$('paper-stop').disabled) invalidate();
    },
  });
  let drafts = {},
    history = {},
    future = {},
    board = blankBoard(),
    selected = [0, 0],
    result = null,
    showResult = false,
    revision = 0,
    fileRevision = 0,
    fit = true,
    cellSize = 40;
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE) || '{}');
    for (const key of Object.keys(TYPES)) if (saved[key]) drafts[key] = validateBoard(saved[key]);
  } catch {
    /* Ignore obsolete or damaged local drafts. */
  }
  board = drafts.sudoku || board;
  const job = workerJob(new URL('./solver-worker.js', import.meta.url), 'paper-status');
  $('paper-output').readOnly = true;
  function persist() {
    drafts[board.type] = structuredClone(board);
    try {
      localStorage.setItem(STORAGE, JSON.stringify(drafts));
    } catch {
      setStatus('paper-io-status', '浏览器无法保存草稿，请用 JSON 导出题面。', true);
    }
  }
  function invalidate(message = '') {
    recording.clear();
    revision++;
    job.cancel();
    result = null;
    showResult = false;
    $('paper-output').value = '';
    $('paper-result-note').textContent = '';
    $('paper-result').disabled = true;
    setStatus('paper-status', message);
    $('paper-solve').disabled = false;
    $('paper-stop').disabled = true;
  }
  function push() {
    (history[board.type] ||= []).push(structuredClone(board));
    if (history[board.type].length > 100) history[board.type].shift();
    future[board.type] = [];
  }
  function replace(next, save = true) {
    if (save) push();
    board = validateBoard(next);
    selected = [Math.min(selected[0], board.rows - 1), Math.min(selected[1], board.cols - 1)];
    invalidate();
    persist();
    sync();
  }
  function sync() {
    $('paper-type').value = board.type;
    $('paper-rows').value = board.rows;
    $('paper-cols').value = board.cols;
    $('paper-rule').textContent = TYPES[board.type].rule;
    $('paper-entry').textContent = TYPES[board.type].entry;
    $('paper-value-wrap').hidden = board.type !== 'nurikabe';
    $('paper-crosses-wrap').hidden = board.type !== 'slitherlink';
    $('paper-text').value = textOf(board);
    keypad();
    render();
  }
  function keypad() {
    const pad = $('paper-keypad');
    pad.replaceChildren();
    const values =
      board.type === 'sudoku'
        ? Array.from({ length: board.rows }, (_, i) => i + 1)
        : board.type === 'slitherlink'
          ? [0, 1, 2, 3]
          : board.type === 'akari'
            ? [-1, 0, 1, 2, 3, 4]
            : [1, 2, 3, 4, 5, 6, 7, 8, 9];
    for (const v of values) {
      const b = uiElement('button');
      b.type = 'button';
      b.className = 'secondary-button';
      b.textContent = v === -1 ? '黑格' : v;
      b.setAttribute('aria-label', v === -1 ? '填写无数字黑格' : `填写 ${v}`);
      b.onclick = () => setCell(v);
      pad.append(b);
    }
  }
  function setCell(value) {
    try {
      const next = structuredClone(board);
      next.cells[selected[0]][selected[1]] = value;
      validateBoard(next);
      if (board.cells[selected[0]][selected[1]] === value) return;
      replace(next);
    } catch (e) {
      setStatus('paper-status', e.message, true);
    }
  }
  function size() {
    if (fit)
      cellSize = Math.max(
        28,
        Math.min(48, Math.floor(($('paper-board-scroll').clientWidth - 12) / board.cols)),
      );
    const el = $('paper-board');
    el.style.setProperty('--paper-cell', cellSize + 'px');
    el.style.setProperty('--paper-cols', board.cols);
    el.style.width = cellSize * board.cols + 'px';
    el.style.height = cellSize * board.rows + 'px';
  }
  function render() {
    const el = $('paper-board'),
      hadFocus = el.contains(document.activeElement);
    el.replaceChildren();
    el.setAttribute('aria-rowcount', board.rows);
    el.setAttribute('aria-colcount', board.cols);
    for (let y = 0; y < board.rows; y++)
      for (let x = 0; x < board.cols; x++) {
        const clue = board.cells[y][x],
          b = uiElement('button');
        b.type = 'button';
        b.className = 'paper-cell';
        b.dataset.row = y;
        b.dataset.col = x;
        b.setAttribute('role', 'gridcell');
        b.setAttribute('aria-rowindex', y + 1);
        b.setAttribute('aria-colindex', x + 1);
        b.tabIndex = y === selected[0] && x === selected[1] ? 0 : -1;
        b.setAttribute('aria-selected', String(b.tabIndex === 0));
        let text = clue === null ? '' : clue === -1 ? '' : String(clue),
          label = clue === null ? '空格' : clue === -1 ? '黑格' : '条件 ' + clue;
        if (board.type === 'akari' && clue !== null) b.classList.add('paper-block');
        if (clue !== null) b.classList.add('paper-given');
        if (showResult && result?.cells) {
          const v = result.cells[y][x];
          if (board.type === 'sudoku' && clue === null) {
            text = v === null ? '?' : String(v);
            b.classList.add('paper-answer');
          }
          if (board.type === 'nurikabe') {
            if (v === true) b.classList.add('paper-sea');
            else if (v === null && clue === null) text = '?';
            else if (clue === null) text = '·';
          }
          if (board.type === 'akari' && clue === null) {
            text = v === null ? '?' : v ? '●' : '·';
            if (v === true) b.classList.add('paper-lamp');
          }
          label += '，结果 ' + (text || '空');
        }
        if (board.type === 'sudoku') {
          const h = board.rows === 6 ? 2 : Math.sqrt(board.rows),
            w = board.rows === 6 ? 3 : h;
          if (x > 0 && x % w === 0) b.classList.add('paper-box-left');
          if (y > 0 && y % h === 0) b.classList.add('paper-box-top');
        }
        b.textContent = text;
        b.setAttribute('aria-label', `第 ${y + 1} 行第 ${x + 1} 列，${label}`);
        b.onclick = () => {
          selected = [y, x];
          selection();
        };
        b.onkeydown = (e) => {
          const delta = {
            ArrowLeft: [0, -1],
            ArrowRight: [0, 1],
            ArrowUp: [-1, 0],
            ArrowDown: [1, 0],
          }[e.key];
          if (delta) {
            e.preventDefault();
            selected = [
              Math.max(0, Math.min(board.rows - 1, y + delta[0])),
              Math.max(0, Math.min(board.cols - 1, x + delta[1])),
            ];
            selection(true);
          } else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '.') {
            e.preventDefault();
            setCell(null);
          } else if (/^[0-9]$/.test(e.key)) {
            e.preventDefault();
            setCell(+e.key);
          } else if (e.key === '#' && board.type === 'akari') {
            e.preventDefault();
            setCell(-1);
          }
        };
        el.append(b);
      }
    if (showResult && result?.horizontal) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', `0 0 ${board.cols} ${board.rows}`);
      svg.setAttribute('aria-hidden', 'true');
      svg.classList.add('paper-lines');
      for (const [key, rows] of [
        ['horizontal', result.horizontal],
        ['vertical', result.vertical],
      ])
        for (let y = 0; y < rows.length; y++)
          for (let x = 0; x < rows[y].length; x++) {
            const v = rows[y][x];
            if (v === true) {
              const line = document.createElementNS(svg.namespaceURI, 'line');
              line.setAttribute('x1', x);
              line.setAttribute('y1', y);
              line.setAttribute('x2', x + (key === 'horizontal' ? 1 : 0));
              line.setAttribute('y2', y + (key === 'vertical' ? 1 : 0));
              line.setAttribute('stroke', '#007b8c');
              line.setAttribute('stroke-width', '.085');
              line.setAttribute('stroke-linecap', 'round');
              svg.append(line);
            } else if (v === false && $('paper-crosses').checked) {
              const text = document.createElementNS(svg.namespaceURI, 'text');
              text.setAttribute('x', x + (key === 'horizontal' ? 0.5 : 0));
              text.setAttribute('y', y + (key === 'vertical' ? 0.5 : 0));
              text.setAttribute('font-size', '.32');
              text.setAttribute('fill', '#6a7380');
              text.setAttribute('text-anchor', 'middle');
              text.setAttribute('dominant-baseline', 'central');
              text.textContent = '×';
              svg.append(text);
            }
          }
      el.append(svg);
    }
    size();
    selection(hadFocus);
    $('paper-undo').disabled = !history[board.type]?.length;
    $('paper-redo').disabled = !future[board.type]?.length;
    $('paper-original').setAttribute('aria-pressed', String(!showResult));
    $('paper-result').setAttribute('aria-pressed', String(showResult));
  }
  function selection(focus = false) {
    for (const b of $('paper-board').querySelectorAll('button')) {
      const active = +b.dataset.row === selected[0] && +b.dataset.col === selected[1];
      b.tabIndex = active ? 0 : -1;
      b.setAttribute('aria-selected', String(active));
      if (active && focus) {
        b.focus({ preventScroll: true });
        b.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      }
    }
    $('paper-selected').textContent =
      `当前：第 ${selected[0] + 1} 行，第 ${selected[1] + 1} 列${showResult ? ' · 修改条件将清除当前结果' : ''}`;
    $('paper-value').value = board.cells[selected[0]][selected[1]] ?? '';
  }
  $('paper-type').onchange = () => {
    if ($('paper-type').value === board.type) return;
    persist();
    invalidate('');
    setStatus('paper-io-status', '');
    board = drafts[$('paper-type').value] || blankBoard($('paper-type').value);
    selected = [0, 0];
    sync();
  };
  action('paper-new', 'paper-status', () =>
    replace(blankBoard(board.type, +$('paper-rows').value, +$('paper-cols').value)),
  );
  $('paper-erase').onclick = () => setCell(null);
  $('paper-set').onclick = () => setCell(+$('paper-value').value);
  $('paper-value').onkeydown = (e) => {
    if (e.key === 'Enter') setCell(+$('paper-value').value);
  };
  for (const [id, from, to] of [
    ['undo', history, future],
    ['redo', future, history],
  ])
    $('paper-' + id).onclick = () => {
      const list = from[board.type];
      if (!list?.length) return;
      (to[board.type] ||= []).push(structuredClone(board));
      replace(list.pop(), false);
    };
  $('paper-fit').onclick = () => {
    fit = true;
    size();
  };
  $('paper-larger').onclick = () => {
    fit = false;
    cellSize = Math.min(72, cellSize + 8);
    size();
  };
  new ResizeObserver(() => {
    if (fit) size();
  }).observe($('paper-board-scroll'));
  document.addEventListener('arg:panelchange', (e) => {
    if (e.detail.name === 'paper') requestAnimationFrame(size);
  });
  action('paper-solve', 'paper-status', async () => {
    invalidate('正在准备求解…');
    const gen = revision,
      snapshot = validateBoard(board);
    $('paper-solve').disabled = true;
    $('paper-stop').disabled = false;
    try {
      const answer = await job.run({ board: snapshot });
      if (gen !== revision) return;
      result = answer;
      recording.publish({
        text:
          (answer.status === 'unsatisfiable' ? '当前条件无解' : resultText(board, result)) +
          '\n\n' +
          JSON.stringify({ board, result }, null, 2),
        name: TYPES[board.type].name + '求解记录.txt',
      });
      if (answer.status === 'unsatisfiable') {
        setStatus('paper-status', '无解：当前条件互相冲突，请核对数字、尺寸或黑格。', true);
        $('paper-result-note').textContent = '题面保留，可直接修改。';
      } else {
        showResult = true;
        $('paper-result').disabled = false;
        $('paper-output').value = resultText(board, result);
        setStatus(
          'paper-status',
          answer.status === 'complete'
            ? '已找到唯一完整解。'
            : '题面有多个解；当前只显示共同确定的部分。',
        );
        $('paper-result-note').textContent =
          answer.status === 'complete'
            ? '结果显示在同一棋盘中；可随时查看原题面。'
            : '? 表示仍有多种可能。数回只画确定的线；勾选 × 可查看确定不连的边。';
      }
      render();
    } catch (e) {
      if (gen === revision) {
        setStatus('paper-status', e.message, true);
        render();
      }
    } finally {
      if (gen === revision) {
        $('paper-solve').disabled = false;
        $('paper-stop').disabled = true;
      }
    }
  });
  $('paper-stop').onclick = () => {
    invalidate('已停止求解。');
    render();
  };
  $('paper-original').onclick = () => {
    showResult = false;
    render();
  };
  $('paper-result').onclick = () => {
    if (result && result.status !== 'unsatisfiable') {
      showResult = true;
      render();
    }
  };
  $('paper-crosses').onchange = render;
  action('paper-import-text', 'paper-io-status', () => {
    replace(parseText($('paper-text').value, board));
    setStatus('paper-io-status', '题面已应用到棋盘。');
  });
  $('paper-to-text').onclick = () => {
    $('paper-text').value = textOf(board);
    setStatus('paper-io-status', '已读取当前条件，求解结果不写入题面。');
  };
  $('paper-export').onclick = () =>
    download(
      JSON.stringify(board, null, 2),
      TYPES[board.type].name + '题面.json',
      'application/json',
    );
  $('paper-file').onchange = async () => {
    const gen = ++fileRevision,
      captured = revision;
    try {
      const f = $('paper-file').files[0];
      if (!f) return;
      $('paper-file').value = '';
      if (f.size > 32768) throw Error('题面 JSON 最多 32 KB。');
      let next;
      try {
        next = validateBoard(JSON.parse(await f.text()));
      } catch (e) {
        if (captured !== revision) return;
        throw Error('无法读取题面 JSON：' + (e.message || '格式不正确'));
      }
      if (gen !== fileRevision || captured !== revision) return;
      if (next.type !== board.type) {
        // Route first so the native controller persists the outgoing draft
        // and restores the destination's real undo stack before replacing it.
        const id = next.type === 'sudoku' ? 'native:paper' : 'native:paper-' + next.type;
        await openCapability({ id });
        if (gen !== fileRevision) return;
        if (board.type !== next.type) throw Error('未能切换到题面对应的题型，请重试。');
      }
      replace(next);
      setStatus('paper-io-status', '题面已打开；可撤销此次导入。');
    } catch (e) {
      if (gen === fileRevision) setStatus('paper-io-status', e.message, true);
    }
  };
  action('paper-copy-result', 'paper-status', async () => {
    const text = resultText(board, result);
    try {
      await navigator.clipboard.writeText(text);
      setStatus('paper-status', '结果已复制。');
    } catch {
      setStatus('paper-status', '请选中结果文本后手动复制。');
    }
  });
  action('paper-save-result', 'paper-status', () =>
    download(resultText(board, result), TYPES[board.type].name + '结果.txt'),
  );
  action('paper-extract', 'paper-status', () => {
    $('extract-input').value = resultText(board, result);
    $('extract-input').dispatchEvent(new Event('input', { bubbles: true }));
    location.hash = 'extract';
  });
  action('paper-svg', 'paper-status', () => {
    const escape = (s) =>
      String(s).replace(
        /[<>&"']/g,
        (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c],
      );
    let body = '';
    for (const b of $('paper-board').querySelectorAll('button')) {
      const x = +b.dataset.col * 40,
        y = +b.dataset.row * 40,
        c = getComputedStyle(b);
      body += `<rect x="${x}" y="${y}" width="40" height="40" fill="${c.backgroundColor}" stroke="#657080" stroke-width=".6"/><text x="${x + 20}" y="${y + 22}" dominant-baseline="middle" text-anchor="middle" fill="${c.color}" font-family="sans-serif" font-size="21">${escape(b.textContent)}</text>`;
    }
    if (board.type === 'sudoku') {
      const bh = board.rows === 6 ? 2 : Math.sqrt(board.rows),
        bw = board.rows === 6 ? 3 : bh;
      for (let i = bw; i < board.cols; i += bw)
        body += `<path d="M${i * 40} 0V${board.rows * 40}" stroke="#14212c" stroke-width="2"/>`;
      for (let i = bh; i < board.rows; i += bh)
        body += `<path d="M0 ${i * 40}H${board.cols * 40}" stroke="#14212c" stroke-width="2"/>`;
    }
    const lines = $('paper-board').querySelector('svg');
    if (lines) body += `<g transform="scale(40)">${lines.innerHTML}</g>`;
    download(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 ${board.cols * 40 + 8} ${board.rows * 40 + 8}" width="${board.cols * 40 + 8}" height="${board.rows * 40 + 8}"><title>${TYPES[board.type].name}${showResult ? '求解结果' : '题面'}</title>${body}</svg>`,
      TYPES[board.type].name + (showResult ? '结果' : '题面') + '.svg',
      'image/svg+xml',
    );
  });
  invalidate('请选择题型，在棋盘上录入条件后求解。');
  sync();
}
