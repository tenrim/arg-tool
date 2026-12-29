import { connectTonePlayback } from '../playback-preferences.js';
import { Button } from '../ui/index.js';
import {
  $,
  field,
  area,
  button,
  status,
  action,
  mount,
  setStatus,
  script,
  download,
} from './common.js';
const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export function parseMelody(text) {
  const tokens = text
    .trim()
    .split(/[\s,，]+/)
    .filter(Boolean);
  if (tokens.length > 256) throw Error('旋律最多 256 个音符。');
  return tokens.map((t) => {
    const m = t.match(/^(?:([A-G])([#b]?)(-1|[0-9])|R)(?::(\d+(?:\.\d+)?))?$/i);
    if (!m) throw Error('音符格式如 C4:1 D#4:0.5 R:1，其中 R 为休止。');
    const beats = Number(m[4] || 1);
    if (beats < 0.125 || beats > 16) throw Error('每个音符长度需在 0.125–16 拍之间。');
    if (!m[1]) return { note: 'R', beats };
    const letter = m[1].toUpperCase(),
      accidental = m[2].toLowerCase(),
      midi =
        (Number(m[3]) + 1) * 12 +
        names.indexOf(letter) +
        (accidental === '#' ? 1 : accidental === 'b' ? -1 : 0);
    if (midi < 0 || midi > 127) throw Error(`音符 ${t} 超出 MIDI 音高范围 C-1–G9。`);
    return { note: letter + accidental + m[3], beats };
  });
}
export function adoptMelody(text) {
  if (!parseMelody(text).length) throw Error('没有可录入的旋律。');
  const sequence = $('music-sequence');
  sequence.value = text;
  sequence.dispatchEvent(new Event('input', { bubbles: true }));
}
import { resultRecording } from '../result-recording.js';
export function initInstruments() {
  mount(
    'instruments',
    '乐器模拟',
    `<div class="surface r1-instrument"><div class="r1-controls">${field('合成音色', `<select id="music-sound"><option value="piano">键盘琴</option><option value="marimba">木琴</option><option value="bass">贝斯</option><option value="organ">风琴</option><option value="drum">鼓</option></select>`)}${field('起始八度', `<select id="music-octave">${[2, 3, 4, 5].map((n) => `<option ${n === 4 ? 'selected' : ''}>${n}</option>`).join('')}</select>`)}${field('音量', `<input id="music-volume" type="range" min="-36" max="-6" value="-15">`)}<label class="r1-check"><input id="music-record" type="checkbox">将弹奏音符追加到旋律</label></div><div class="r1-piano-scroll"><div id="music-keyboard" class="r1-piano" role="group" aria-label="可弹奏琴键"></div></div><div id="music-readout" class="r1-note" aria-live="polite">点击琴键开始</div>${status('music-status')}</div><div class="surface r1-gap"><h2>旋律录入与回放</h2>${field('音符与拍数', area('music-sequence', '例如 C4:1 D4:1 E4:2 R:1；冒号后的数字为拍数，R 为休止。', 5))}<div class="r1-controls">${field('速度 / BPM', `<input id="music-bpm" type="number" min="30" max="240" value="100">`)}${button('music-play', '播放旋律', true)}${button('music-stop', '停止')}${button('music-clear', '清空旋律')}${button('music-save', '导出旋律')}</div></div>`,
    [
      [
        'Tone.js',
        'https://github.com/Tonejs/Tone.js',
        '本地 Web Audio 合成音色、复音与定时发声 · MIT',
      ],
    ],
  );
  let synth,
    mode = '',
    timers = [],
    generation = 0,
    initPromise,
    voices = new Map();
  const recording = resultRecording({
    id: 'music-melody',
    anchor: $('music-save').parentElement,
    source: 'audio',
  });
  const recordMelody = () => {
    const text = $('music-sequence').value.trim(),
      bpm = +$('music-bpm').value;
    recording.publish(
      text && bpm >= 30 && bpm <= 240
        ? {
            text: JSON.stringify(
              {
                notes: parseMelody(text),
                bpm,
                sound: $('music-sound').value,
              },
              null,
              2,
            ),
            name: '旋律.json',
          }
        : null,
    );
  };
  for (const id of ['music-sequence', 'music-bpm', 'music-sound'])
    $(id).addEventListener('input', () => {
      stop();
      setStatus('music-status', '');
      try {
        recordMelody();
      } catch {
        recording.clear();
      }
    });
  async function ready() {
    if (!initPromise)
      initPromise = script('./vendor/round1/tone/Tone.js').catch((e) => {
        initPromise = null;
        throw e;
      });
    await initPromise;
    await window.Tone.start();
    connectTonePlayback(window.Tone);
    if (!synth || mode !== $('music-sound').value) {
      synth?.dispose();
      mode = $('music-sound').value;
      const T = window.Tone;
      synth =
        mode === 'drum'
          ? new T.MembraneSynth().toDestination()
          : new T.PolySynth(mode === 'marimba' ? T.FMSynth : T.Synth, {
              oscillator: {
                type: mode === 'bass' ? 'sawtooth' : mode === 'organ' ? 'sine' : 'triangle',
              },
              envelope: {
                attack: 0.01,
                decay: mode === 'organ' ? 0.05 : 0.4,
                sustain: mode === 'organ' ? 0.8 : 0.15,
                release: 0.6,
              },
              ...(mode === 'marimba' ? { harmonicity: 3, modulationIndex: 12 } : {}),
            }).toDestination();
    }
    synth.volume.value = +$('music-volume').value;
    return synth;
  }
  function stop() {
    recording.clear();
    generation++;
    for (const t of timers) clearTimeout(t);
    timers = [];
    synth?.dispose();
    synth = null;
    voices.clear();
    for (const b of $('music-keyboard').children) b.classList.remove('is-playing');
  }
  const noteOf = (midi) => names[midi % 12].replace('♯', '#') + (Math.floor(midi / 12) - 1);
  async function press(midi, id) {
    const gen = generation;
    voices.set(id, midi);
    try {
      const s = await ready();
      if (gen !== generation || !voices.has(id) || voices.get(id) !== midi) return;
      const note = noteOf(midi);
      if (mode === 'drum') s.triggerAttackRelease(note, 0.2);
      else s.triggerAttack(note);
      $('music-readout').textContent =
        `${note} · MIDI ${midi} · ${(440 * 2 ** ((midi - 69) / 12)).toFixed(2)} Hz`;
      $('music-keyboard').querySelector(`[data-midi="${midi}"]`)?.classList.add('is-playing');
      if ($('music-record').checked)
        $('music-sequence').value += ($('music-sequence').value.trim() ? ' ' : '') + note + ':1';
      recordMelody();
    } catch (e) {
      setStatus('music-status', e.message, true);
    }
  }
  function release(id) {
    const midi = voices.get(id);
    voices.delete(id);
    if (midi === undefined) return;
    if (mode !== 'drum') synth?.triggerRelease(noteOf(midi));
    $('music-keyboard').querySelector(`[data-midi="${midi}"]`)?.classList.remove('is-playing');
  }
  function keys() {
    stop();
    $('music-keyboard').replaceChildren();
    const start = (+$('music-octave').value + 1) * 12;
    let white = 0;
    for (let i = 0; i < 25; i++) {
      const midi = start + i,
        black = [1, 3, 6, 8, 10].includes(i % 12);
      const b = Button({
        variant: 'piano-key',
        appearance: 'custom',
        className: 'r1-key ' + (black ? 'black' : 'white'),
        attrs: { 'data-key-tone': black ? 'black' : 'white' },
      });
      b.dataset.midi = midi;
      b.setAttribute('aria-label', noteOf(midi));
      b.textContent = noteOf(midi);
      if (black) b.style.left = white * 42 - 14 + 'px';
      else white++;
      b.onpointerdown = (e) => {
        e.preventDefault();
        b.setPointerCapture(e.pointerId);
        press(midi, 'p' + e.pointerId);
      };
      b.onpointerup = (e) => release('p' + e.pointerId);
      b.onpointercancel = (e) => release('p' + e.pointerId);
      b.onlostpointercapture = (e) => release('p' + e.pointerId);
      b.onkeydown = (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
          e.preventDefault();
          press(midi, 'focus');
        }
      };
      b.onkeyup = (e) => {
        if (e.key === 'Enter' || e.key === ' ') release('focus');
      };
      $('music-keyboard').append(b);
    }
    $('music-keyboard').style.width = white * 42 + 'px';
  }
  document.addEventListener('arg:subpanelchange', () => {
    if ($('panel-audio')?.hidden || $('audio-play-pane')?.hidden) stop();
  });
  const mapping = 'awsedftgyhujk';
  document.addEventListener('keydown', (e) => {
    if (
      $('panel-audio')?.hidden ||
      $('audio-play-pane')?.hidden ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.target.closest('input,textarea,select,[contenteditable]')
    )
      return;
    const i = mapping.indexOf(e.key.toLowerCase());
    if (i >= 0 && !e.repeat) {
      e.preventDefault();
      press((+$('music-octave').value + 1) * 12 + i, 'k' + e.key.toLowerCase());
    }
  });
  document.addEventListener('keyup', (e) => release('k' + e.key.toLowerCase()));
  $('music-octave').onchange = keys;
  $('music-volume').oninput = () => {
    if (synth) synth.volume.value = +$('music-volume').value;
  };
  action('music-play', 'music-status', async () => {
    stop();
    const melody = parseMelody($('music-sequence').value),
      bpm = +$('music-bpm').value;
    if (!melody.length) throw Error('请先输入旋律。');
    if (!Number.isFinite(bpm) || bpm < 30 || bpm > 240) throw Error('速度需在 30–240 BPM。');
    const gen = generation;
    await ready();
    if (gen !== generation) return;
    let elapsed = 0;
    for (const n of melody) {
      const duration = (n.beats * 60) / bpm;
      timers.push(
        setTimeout(() => {
          if (gen !== generation) return;
          if (n.note !== 'R') synth.triggerAttackRelease(n.note, duration * 0.85);
          $('music-readout').textContent = n.note === 'R' ? '休止' : n.note;
        }, elapsed * 1000),
      );
      elapsed += duration;
    }
    timers.push(
      setTimeout(() => {
        if (gen === generation) setStatus('music-status', '播放完成。');
      }, elapsed * 1000),
    );
    recordMelody();
    setStatus('music-status', `正在播放 ${melody.length} 项，共 ${elapsed.toFixed(1)} 秒。`);
  });
  $('music-stop').onclick = () => {
    stop();
    setStatus('music-status', '已停止。');
  };
  $('music-clear').onclick = () => {
    $('music-sequence').value = '';
    $('music-sequence').dispatchEvent(new Event('input', { bubbles: true }));
  };
  $('music-save').onclick = () =>
    download(
      `音色：${$('music-sound').selectedOptions[0].text}\nBPM：${$('music-bpm').value}\n${$('music-sequence').value}`,
      '旋律.txt',
    );
  window.addEventListener('blur', stop);
  window.addEventListener('pagehide', stop);
  document.addEventListener('arg:panelchange', () => {
    if ($('panel-audio')?.hidden || $('audio-play-pane')?.hidden) stop();
    else if (!initPromise)
      initPromise = script('./vendor/round1/tone/Tone.js').catch((e) => {
        initPromise = null;
        setStatus('music-status', '音色组件载入失败，请重试。', true);
      });
  });
  keys();
}
