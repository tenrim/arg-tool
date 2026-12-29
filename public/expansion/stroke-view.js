import {
  ConversionWorkbench,
  Box,
  Button,
  Toolbar,
  element,
  setTextareaValue,
  Table,
} from '../ui/index.js';
import { panel } from './view-common.js';
import { taskSession, startWorkerJob, saveFile } from './session.js';
export function mountStrokes(host) {
  const id = 'stroke-endpoints',
    view = ConversionWorkbench({
      id,
      inputLimit: { codeUnits: 16384 },
      inputLabel: '笔画端点坐标（JSON，每个笔画依次起点、终点）',
      resultLabel: '汉字与匹配距离',
    }),
    canvas = element('canvas', {
      attrs: {
        width: 600,
        height: 600,
        tabindex: 0,
        role: 'application',
        'aria-label': '笔画端点画布。依次点选每笔起点与终点；方向键移动，回车记录端点。',
      },
      className: 'expansion-stroke-canvas',
    }),
    undo = Button({ text: '撤销端点' }),
    clear = Button({ text: '清空端点' }),
    count = Box({ tag: 'span', attrs: { role: 'status' }, text: '0 笔' });
  view.run.textContent = '匹配汉字';
  view.use.hidden = true;
  view.root.prepend(Box({ children: [canvas, Toolbar({ children: [undo, clear, count] })] }));
  let points = [],
    cursor = [300, 300],
    writing = false;
  function draw() {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 600, 600);
    ctx.strokeStyle = '#59718a';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 150, 0);
      ctx.lineTo(i * 150, 600);
      ctx.moveTo(0, i * 150);
      ctx.lineTo(600, i * 150);
      ctx.stroke();
    }
    ctx.lineWidth = 5;
    points.forEach((p, i) => {
      ctx.fillStyle = i % 2 ? '#00b8d4' : '#ffb600';
      ctx.beginPath();
      ctx.arc(p[0], p[1], 6, 0, Math.PI * 2);
      ctx.fill();
      if (i % 2) {
        ctx.strokeStyle = '#e8edf3';
        ctx.beginPath();
        ctx.moveTo(...points[i - 1]);
        ctx.lineTo(...p);
        ctx.stroke();
      }
    });
    count.textContent = `${Math.floor(points.length / 2)} 笔${points.length % 2 ? ' · 请选择当前笔画终点' : ''}`;
  }
  function sync() {
    writing = true;
    setTextareaValue(view.input, JSON.stringify(points));
    view.input.dispatchEvent(new Event('input', { bubbles: true }));
    writing = false;
    draw();
  }
  canvas.onclick = (event) => {
    if (points.length >= 96) return;
    const r = canvas.getBoundingClientRect();
    points.push([
      ((event.clientX - r.left) * 600) / r.width,
      ((event.clientY - r.top) * 600) / r.height,
    ]);
    sync();
  };
  canvas.onkeydown = (event) => {
    const delta = {
      ArrowLeft: [-10, 0],
      ArrowRight: [10, 0],
      ArrowUp: [0, -10],
      ArrowDown: [0, 10],
    }[event.key];
    if (delta) {
      event.preventDefault();
      cursor = cursor.map((v, i) => Math.max(0, Math.min(600, v + delta[i])));
      canvas.setAttribute('aria-valuetext', cursor.join(', '));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (points.length < 96) {
        points.push([...cursor]);
        sync();
      }
    }
  };
  undo.onclick = () => {
    points.pop();
    sync();
  };
  clear.onclick = () => {
    points = [];
    sync();
  };
  view.input.addEventListener('input', () => {
    if (writing) return;
    try {
      const parsed = JSON.parse(view.input.value || '[]');
      if (
        Array.isArray(parsed) &&
        parsed.length <= 96 &&
        parsed.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))
      ) {
        points = parsed;
        draw();
      }
    } catch {
      /* Text remains editable; execution reports the actual parse error. */
    }
  });
  const session = taskSession(view, {
    id,
    execute: async (input, options, hooks) => {
      let pts;
      try {
        pts = JSON.parse(input);
      } catch {
        throw Error('坐标应为 [[起点x,起点y],[终点x,终点y],…]。');
      }
      if (!Array.isArray(pts) || pts.some((p) => !Array.isArray(p) || p.length !== 2))
        throw Error('每个端点需为[x,y]。');
      const r = await startWorkerJob(
        { task: 'stroke', points: pts.map(([x, y]) => ({ x, y })), options: { limit: 10000 } },
        hooks,
      );
      const output = r.rows.map((x) => `${x.char}\t${x.score}`).join('\n');
      return {
        ...r,
        output,
        value: { text: output },
        status: `已比较完整数据中的 ${r.total} 个同笔数候选；得分越高越接近。`,
      };
    },
    render: (r) =>
      view.details.append(
        Table({
          columns: ['汉字', '匹配得分（越高越接近）'],
          rows: r.rows.slice(0, 100).map((x) => [x.char, x.score]),
        }),
      ),
    save: (r) => saveFile(r.output, '笔画端点匹配.txt'),
  });
  const p = panel(host, id, '汉字笔画端点匹配', view.root);
  draw();
  return { panels: [p], sessions: { [id]: session } };
}
