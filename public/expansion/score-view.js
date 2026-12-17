import {
  Box,
  Button,
  Toolbar,
  Field,
  ConversionWorkbench,
  element,
  onDisconnect,
  setTextareaValue,
  updateStatus,
} from '../ui/index.js';
import { parseScore, staffPitch } from './score-core.js';
import { panel, parameter } from './view-common.js';
import { taskSession, startWorkerJob, saveFile } from './session.js';
let renderer;
function abcRenderer() {
  return (renderer ??= new Promise((resolve, reject) => {
    const s = element('script');
    s.src = new URL(
      '../vendor/notebook/vditor/dist/js/abcjs/abcjs_basic.min.js',
      import.meta.url,
    ).href;
    const fail = () => {
      renderer = null;
      s.remove();
      reject(Error('本地乐谱渲染器载入失败，请重试。'));
    };
    s.onload = () => {
      if (typeof window.ABCJS?.renderAbc !== 'function') {
        fail();
        return;
      }
      resolve(window.ABCJS);
    };
    s.onerror = fail;
    document.head.append(s);
  }));
}
export function mountScore(host) {
  const id = 'score',
    bpm = parameter(id + '-bpm', '速度 BPM', 100, 'number'),
    meter = parameter(
      id + '-meter',
      '拍号',
      '4/4',
      'select',
      ['2/4', '3/4', '4/4', '6/8', '9/8', '12/8'].map((x) => [x, x]),
    ),
    key = parameter(id + '-key', '调号', 'C'),
    clef = parameter(id + '-clef', '谱号', 'treble', 'select', [
      ['treble', '高音谱号'],
      ['bass', '低音谱号'],
      ['alto', '中音谱号'],
      ['tenor', '次中音谱号'],
    ]);
  const view = ConversionWorkbench({
    id,
    settings: [bpm.field, meter.field, key.field, clef.field],
    inputLabel: '音符与拍数（C4:1、D#4:0.5、R:1）',
    resultLabel: '音符时间表',
  });
  view.run.textContent = '生成乐谱';
  view.use.hidden = true;
  const notation = Box({
      className: 'expansion-score-notation',
      attrs: { 'aria-label': '五线谱结果' },
    }),
    canvas = element('canvas', {
      id: 'score-staff',
      attrs: {
        width: 960,
        height: 240,
        tabindex: 0,
        role: 'application',
        'aria-label': '五线谱录入。上下键选择音高，回车添加；也可点击谱面。',
      },
    }),
    duration = parameter(
      'score-duration',
      '新音符拍数',
      1,
      'select',
      [
        ['.25', '十六分音符 · 0.25拍'],
        ['.5', '八分音符 · 0.5拍'],
        ['1', '四分音符 · 1拍'],
        ['2', '二分音符 · 2拍'],
        ['4', '全音符 · 4拍'],
        ['1.5', '附点四分 · 1.5拍'],
        ['.75', '附点八分 · 0.75拍'],
        ['.333333', '三连音（请使用ABC导出后处理）'],
      ].filter((x) => x[0] !== '.333333'),
    ),
    accidental = parameter('score-accidental', '升降', '', 'select', [
      ['', '自然音'],
      ['#', '升半音'],
      ['b', '降半音'],
    ]);
  const rest = Button({ text: '添加休止符' }),
    undo = Button({ text: '删除末项' }),
    audio = element('audio', { className: 'expansion-player', attrs: { controls: true } }),
    play = Button({ text: '生成试听', disabled: true }),
    wav = Button({ text: '下载 WAV', disabled: true }),
    midi = Button({ text: '下载 MIDI', disabled: true }),
    abc = Button({ text: '下载 ABC', disabled: true }),
    svg = Button({ text: '下载 SVG', disabled: true });
  view.root.prepend(
    Box({
      children: [Toolbar({ children: [duration.field, accidental.field, rest, undo] }), canvas],
    }),
  );
  view.details.after(notation, Toolbar({ children: [play, wav, midi, abc, svg] }), audio);
  let url = null,
    current = null,
    signal = null,
    cursor = 4,
    audioRevision = 0,
    audioBlob = null;
  const release = () => {
    audioRevision++;
    signal?.abort();
    signal = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    if (url) URL.revokeObjectURL(url);
    url = null;
    audioBlob = null;
    wav.disabled = true;
  };
  const append = (note) => {
    setTextareaValue(
      view.input,
      (view.input.value.trim() + ' ' + note + ':' + Number(duration.node.value)).trim(),
    );
    view.input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const draw = () => {
    const c = canvas.getContext('2d'),
      color =
        getComputedStyle(document.documentElement).getPropertyValue('--text').trim() || '#e5e7eb';
    c.clearRect(0, 0, 960, 240);
    c.strokeStyle = color;
    c.fillStyle = color;
    c.lineWidth = 1;
    for (let i = 0; i < 5; i++) {
      c.beginPath();
      c.moveTo(32, 80 + i * 20);
      c.lineTo(928, 80 + i * 20);
      c.stroke();
    }
    c.font = '26px sans-serif';
    c.fillText(
      { bass: '𝄢', alto: '𝄡', tenor: '𝄡', treble: '𝄞' }[clef.node.value],
      46,
      clef.node.value === 'tenor' ? 125 : 145,
    );
    const y = 160 - cursor * 10;
    c.beginPath();
    c.ellipse(150, y, 12, 8, -0.3, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.moveTo(161, y);
    c.lineTo(161, y - 55);
    c.stroke();
    canvas.setAttribute(
      'aria-valuetext',
      staffPitch(cursor, { clef: clef.node.value, accidental: accidental.node.value }),
    );
  };
  canvas.addEventListener('click', (event) => {
    const rect = canvas.getBoundingClientRect();
    cursor = Math.max(
      -5,
      Math.min(15, Math.round((160 - ((event.clientY - rect.top) * 240) / rect.height) / 10)),
    );
    draw();
    append(staffPitch(cursor, { clef: clef.node.value, accidental: accidental.node.value }));
  });
  canvas.addEventListener('keydown', (event) => {
    if (['ArrowUp', 'ArrowDown', 'Enter', ' '].includes(event.key)) {
      event.preventDefault();
      if (event.key === 'ArrowUp') cursor = Math.min(15, cursor + 1);
      else if (event.key === 'ArrowDown') cursor = Math.max(-5, cursor - 1);
      else append(staffPitch(cursor, { clef: clef.node.value, accidental: accidental.node.value }));
      draw();
    }
  });
  rest.onclick = () => append('R');
  undo.onclick = () => {
    setTextareaValue(view.input, view.input.value.trim().split(/\s+/u).slice(0, -1).join(' '));
    view.input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  clef.node.addEventListener('change', draw);
  accidental.node.addEventListener('change', draw);
  const session = taskSession(view, {
    id,
    options: () => ({
      bpm: +bpm.node.value,
      meter: meter.node.value,
      key: key.node.value,
      clef: clef.node.value,
    }),
    onInvalidate: () => {
      current = null;
      notation.replaceChildren();
      release();
      play.disabled = midi.disabled = abc.disabled = svg.disabled = true;
    },
    execute: async (input, options, { signal: taskSignal }) => {
      const result = parseScore(input, options);
      if (!result.events.length) throw Error('请先录入音符或休止符。');
      const library = await abcRenderer();
      if (taskSignal.aborted) throw Object.assign(Error('已停止'), { name: 'AbortError' });
      return {
        ...result,
        library,
        output: result.csv,
        value: { text: result.csv },
        status: `${result.events.length} 个事件 · ${result.beats} 拍 · ${result.duration.toFixed(2)} 秒`,
      };
    },
    render: (result) => {
      try {
        result.library.renderAbc(notation, result.abc, { responsive: 'resize', add_classes: true });
        current = result;
        play.disabled = midi.disabled = abc.disabled = svg.disabled = false;
      } catch (error) {
        current = null;
        notation.replaceChildren();
        release();
        play.disabled = midi.disabled = abc.disabled = svg.disabled = true;
        throw error;
      }
    },
    save: (result) =>
      saveFile('\uFEFF' + result.csv, '迷雾工具箱_乐谱.csv', 'text/csv;charset=utf-8'),
  });
  play.onclick = async () => {
    if (!current) return;
    release();
    const result = current,
      version = audioRevision,
      controller = new AbortController();
    signal = controller;
    play.disabled = true;
    try {
      const data = await startWorkerJob(
        { action: 'score-audio', score: { events: result.events, duration: result.duration } },
        { audio: true, signal: controller.signal },
      );
      if (current !== result || version !== audioRevision) return;
      audioBlob = new Blob([data.wav], { type: 'audio/wav' });
      url = URL.createObjectURL(audioBlob);
      audio.src = url;
      wav.disabled = false;
      await audio.play();
    } catch (e) {
      if (current === result && version === audioRevision)
        updateStatus(view.status, e.message, 'error');
    } finally {
      if (version === audioRevision) {
        signal = null;
        play.disabled = !current;
      }
    }
  };
  const saveCurrent = async (action) => {
    const result = current;
    if (!result) return;
    try {
      await action(result);
    } catch (error) {
      if (current === result) updateStatus(view.status, error.message || String(error), 'error');
    }
  };
  wav.onclick = () =>
    void saveCurrent(() => {
      if (audioBlob) return saveFile(audioBlob, '迷雾工具箱_乐谱.wav', 'audio/wav');
    });
  abc.onclick = () => void saveCurrent((result) => saveFile(result.abc, '迷雾工具箱_乐谱.abc'));
  svg.onclick = () =>
    void saveCurrent(() => {
      const image = notation.querySelector('svg');
      if (image)
        return saveFile(
          new XMLSerializer().serializeToString(image),
          '迷雾工具箱_乐谱.svg',
          'image/svg+xml',
        );
    });
  midi.onclick = () =>
    void saveCurrent(async (result) => {
      const version = audioRevision;
      const { Midi } = await import('../vendor/round2/midi.js');
      if (current !== result || version !== audioRevision) return;
      const file = new Midi();
      file.header.setTempo(result.bpm);
      const track = file.addTrack();
      for (const e of result.events)
        if (e.midi !== null)
          track.addNote({ midi: e.midi, time: e.start, duration: e.duration, velocity: 0.75 });
      await saveFile(file.toArray(), '迷雾工具箱_乐谱.mid', 'audio/midi');
    });
  const p = panel(host, id, '五线谱与节奏录入', view.root);
  const leave = ({ detail }) => {
    if (detail?.name === id) {
      play.disabled = !current;
      draw();
    } else release();
  };
  document.addEventListener('arg:panelchange', leave);
  onDisconnect(p, () => {
    release();
    document.removeEventListener('arg:panelchange', leave);
  });
  return { panels: [p], sessions: { [id]: session } };
}
