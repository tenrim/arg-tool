import { render as uiRender, element as uiElement, setFilePickerFiles } from '../ui/index.js';
import { Chess } from '../vendor/round4/chess.js';
import { $, box, row, field, area, button, select, setStatus, download } from './common.js';
import { resultRecording } from '../result-recording.js';
// chess.js checks FEN syntax, but its move generator assumes a consistent
// position. PGN setup tags go through the same load() before the first move.
class ImportedGame extends Chess {
  load(fen, options) {
    super.load(fen, options);
    const turn = this.turn(),
      opponent = turn === 'w' ? 'b' : 'w',
      [king] = this.findPiece({ type: 'k', color: opponent });
    if (this.isAttacked(king, turn))
      throw Error('未行棋一方的王已被将军，请检查双方王的位置和行棋方。');
    const has = (square, color, type) => {
      const piece = this.get(square);
      return piece?.color === color && piece.type === type;
    };
    for (const [color, rank] of [
      ['w', '1'],
      ['b', '8'],
    ]) {
      const rights = this.getCastlingRights(color);
      if (
        ((rights.k || rights.q) && !has('e' + rank, color, 'k')) ||
        (rights.k && !has('h' + rank, color, 'r')) ||
        (rights.q && !has('a' + rank, color, 'r'))
      )
        throw Error('易位权与王、车的位置不符。');
    }
    const target = this.fen({ forceEnpassantSquare: true }).split(' ')[3];
    if (target !== '-') {
      const file = target[0],
        [origin, destination] = opponent === 'b' ? ['7', '5'] : ['2', '4'];
      if (this.get(target) || this.get(file + origin) || !has(file + destination, opponent, 'p'))
        throw Error('过路兵目标与刚前进两格的兵不符。');
    }
  }
}
export function init(root) {
  uiRender(
    root,
    box(
      field(
        '国际象棋 PGN 棋谱或 FEN 局面',
        area('chess-input', '粘贴 PGN，例如 1. e4 e5 2. Nf3 Nc6；也可粘贴 FEN', 4),
      ) +
        row(
          select('chess-format', [
            ['pgn', 'PGN 棋谱'],
            ['fen', 'FEN 局面'],
          ]) +
            button('chess-load', '载入棋谱', true) +
            button('chess-resume', '返回上次棋局') +
            field('打开本地棋谱', '<input id="chess-file" type="file" accept=".pgn,.fen,.txt">'),
        ),
    ) +
      `<div class="r4-grid">${box(
        '<div id="chess-board" class="r4-chess" role="group" aria-label="国际象棋棋盘"></div>' +
          row(
            button('chess-first', '回到起点') +
              button('chess-prev', '上一步') +
              button('chess-next', '下一步') +
              button('chess-last', '到最后'),
          ) +
          row(
            button('chess-flip', '翻转棋盘') +
              select('chess-promotion', [
                ['q', '升变为后'],
                ['r', '升变为车'],
                ['b', '升变为象'],
                ['n', '升变为马'],
              ]),
          ),
      )}${box('<p id="chess-turn"></p><div id="chess-moves" class="r4-moves"></div>' + field('当前 FEN（可选中复制）', '<textarea id="chess-fen" readonly rows="3"></textarea>') + row(button('chess-save', '下载当前 FEN') + button('chess-pgn', '下载棋谱') + button('chess-original', '下载原始棋谱')) + '<p id="chess-export-note"></p>')}</div>`,
  );
  const file = $('chess-file');
  const recording = resultRecording({
    id: 'chess-result',
    anchor: $('chess-save').parentElement,
    onLeave: () => {
      fileToken++;
      if (file.files.length) syncFile();
    },
  });
  let start = new Chess().fen(),
    replayStart = start,
    positionFen = start,
    moves = [],
    pos = 0,
    game = new Chess(),
    flipped = false,
    selected = null,
    source = { text: '', format: 'pgn', name: '' },
    inputName = '',
    edited = false,
    pending = false,
    fileToken = 0;
  const original = () => (source.format === 'pgn' ? source.text : '');
  // A draft and the last playable game can have different source files.
  function syncFile(name = inputName) {
    inputName = name;
    setFilePickerFiles(file, null, { sourceName: name });
  }
  function gameText() {
    // The replay engine reads only the main line. Serializing that model
    // cannot reproduce PGN variations, comments, tournament data or result.
    if (!edited && original()) return original();
    const all = new Chess(replayStart);
    if (start !== replayStart) all.setHeader('FEN', start);
    for (const move of moves) all.move(move);
    return all.pgn();
  }
  function markPending() {
    fileToken++;
    pending = true;
    recording.clear();
    $('chess-resume').hidden = false;
    $('chess-save').disabled = $('chess-pgn').disabled = $('chess-original').disabled = true;
    $('chess-board').inert = $('chess-moves').inert = true;
    for (const id of ['first', 'prev', 'next', 'last', 'flip']) $('chess-' + id).disabled = true;
    $('chess-export-note').textContent = '当前显示上次棋局。请载入新输入或返回上次棋局。';
    setStatus('chess-status', '');
  }
  const glyph = { p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚' },
    names = { p: '兵', n: '马', b: '象', r: '车', q: '后', k: '王' };
  function draw() {
    game = new Chess(replayStart);
    let last;
    for (let i = 0; i < pos; i++) last = game.move(moves[i]);
    // FEN §16.1.3.4 records every double pawn advance. chess.js 1.4.0
    // drops the target during play when there is no adjacent enemy pawn.
    positionFen = last ? game.fen() : start;
    if (last?.isBigPawn()) {
      const fields = positionFen.split(' ');
      fields[3] = last.to[0] + (last.color === 'w' ? '3' : '6');
      positionFen = fields.join(' ');
    }
    $('chess-board').replaceChildren();
    const files = flipped ? 'hgfedcba' : 'abcdefgh',
      ranks = flipped ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1];
    for (const r of ranks)
      for (const f of files) {
        const sq = f + r,
          p = game.get(sq),
          b = uiElement('button');
        b.textContent = p
          ? (p.color === 'w'
              ? { p: '♙', n: '♘', b: '♗', r: '♖', q: '♕', k: '♔' }[p.type]
              : glyph[p.type]) + '\uFE0E'
          : '';
        b.dataset.square = sq;
        b.dataset.color = p?.color || '';
        b.classList.toggle('selected', selected === sq);
        b.setAttribute(
          'aria-label',
          sq + (p ? ' ' + (p.color === 'w' ? '白' : '黑') + names[p.type] : ' 空格'),
        );
        const label = uiElement('small');
        label.textContent = sq;
        b.append(label);
        b.onclick = () => move(sq);
        $('chess-board').append(b);
      }
    $('chess-fen').value = positionFen;
    $('chess-resume').hidden = true;
    $('chess-save').disabled = $('chess-pgn').disabled = $('chess-original').disabled = false;
    $('chess-board').inert = $('chess-moves').inert = false;
    $('chess-flip').disabled = false;
    $('chess-original').hidden = !edited || !original();
    $('chess-pgn').textContent = edited ? '下载当前主线' : '下载棋谱';
    $('chess-export-note').textContent =
      edited && original()
        ? '当前主线仅含改动后的着法。原始棋谱保留赛事、注释、变化线和原赛果。'
        : '';
    recording.publish({
      text: JSON.stringify(
        {
          start,
          moves: [...moves],
          position: pos,
          fen: positionFen,
          pgn: gameText(),
          originalPgn: edited && original() ? original() : undefined,
        },
        null,
        2,
      ),
      name: '棋谱复盘.json',
    });
    $('chess-turn').textContent =
      `第 ${pos} / ${moves.length} 半回合 · ${game.turn() === 'w' ? '白' : '黑'}方行棋` +
      (game.isCheckmate()
        ? ' · 将死'
        : game.isDraw()
          ? ' · 和棋'
          : game.isCheck()
            ? ' · 将军'
            : '');
    $('chess-moves').replaceChildren();
    moves.forEach((m, i) => {
      const b = uiElement('button');
      b.className = 'secondary-button';
      b.textContent = `${i + 1}. ${m}`;
      b.setAttribute('aria-current', String(i === pos - 1));
      b.onclick = () => {
        pos = i + 1;
        selected = null;
        draw();
      };
      $('chess-moves').append(b);
    });
    $('chess-prev').disabled = $('chess-first').disabled = pos === 0;
    $('chess-next').disabled = $('chess-last').disabled = pos === moves.length;
  }
  function move(sq) {
    if (pending) return;
    if (game.get(sq)?.color === game.turn()) {
      selected = sq;
      draw();
      return;
    }
    if (!selected) return;
    try {
      const m = game.move({
        from: selected,
        to: sq,
        promotion: $('chess-promotion').value,
      });
      moves = moves.slice(0, pos);
      moves.push(m.san);
      edited = true;
      pos++;
      selected = null;
      draw();
      setStatus('chess-status', '已走棋。');
    } catch {
      selected = null;
      draw();
      setStatus('chess-status', '这一步不符合国际象棋规则，请重新选择。', true);
    }
  }
  function load(text) {
    markPending();
    if (file.files.length) syncFile();
    try {
      const input = text.trim();
      if (!input) throw Error('请粘贴棋谱或局面。');
      if (input.length > 100000) throw Error('棋谱过长，最多 100 KB。');
      const next = new ImportedGame();
      let newMoves;
      if ($('chess-format').value === 'fen') {
        next.load(input);
        newMoves = [];
      } else {
        next.loadPgn(input, { strict: false });
        newMoves = next.history();
        if (newMoves.length > 2000) throw Error('最多 2000 半回合。');
        while (next.undo());
      }
      // Keep the imported setup for export, but use the engine's legal
      // en passant state for position equality and repetition detection.
      start = next.fen({ forceEnpassantSquare: true });
      replayStart = next.fen();
      moves = newMoves;
      pos = 0;
      selected = null;
      source = { text, format: $('chess-format').value, name: inputName };
      pending = edited = false;
      draw();
      setStatus('chess-status', `已载入 ${moves.length} 半回合。`);
    } catch (e) {
      setStatus('chess-status', '棋谱无效，请检查格式。' + e.message, true);
    }
  }
  $('chess-load').onclick = () => {
    const text = $('chess-input').value;
    load(text === source.text.replace(/\r\n?/g, '\n') ? source.text : text);
  };
  $('chess-resume').onclick = () => {
    fileToken++;
    $('chess-input').value = source.text;
    $('chess-format').value = source.format;
    syncFile(source.name);
    pending = false;
    draw();
    setStatus('chess-status', '已返回上次棋局。');
  };
  $('chess-input').oninput = () => {
    if (inputName || file.files.length) syncFile('');
    markPending();
  };
  $('chess-format').onchange = () => {
    if (file.files.length) syncFile();
    markPending();
  };
  file.onchange = async () => {
    const f = file.files[0];
    if (!f) return syncFile();
    markPending();
    const token = fileToken;
    try {
      if (f.size > 0.1 * 1024 * 1024) throw Error('棋谱文件过大，请选择 0.1 MB 以内的文件。');
      const bytes = await f.arrayBuffer();
      // Read without dropping the BOM or normalizing the file's line endings.
      const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
      if (token !== fileToken) return;
      $('chess-input').value = text;
      $('chess-format').value = /\.fen$/i.test(f.name) ? 'fen' : 'pgn';
      syncFile(f.name);
      load(text);
    } catch (e) {
      if (token === fileToken) {
        syncFile();
        setStatus(
          'chess-status',
          e instanceof TypeError ? '请使用 UTF-8 编码的棋谱。' : e.message,
          true,
        );
      }
    }
  };
  for (const [id, value] of [
    ['first', () => 0],
    ['prev', () => Math.max(0, pos - 1)],
    ['next', () => Math.min(moves.length, pos + 1)],
    ['last', () => moves.length],
  ])
    $('chess-' + id).onclick = () => {
      pos = value();
      selected = null;
      draw();
    };
  $('chess-flip').onclick = () => {
    flipped = !flipped;
    draw();
  };
  $('chess-save').onclick = () => download(positionFen, '局面.fen');
  $('chess-pgn').onclick = () => download(gameText(), edited ? '当前主线.pgn' : '棋谱.pgn');
  $('chess-original').onclick = () => download(original(), '原始棋谱.pgn');
  draw();
  setStatus('chess-status', '可载入棋谱，或直接在初始棋盘走棋。');
}
