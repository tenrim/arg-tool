import {
  Box,
  Button,
  Card,
  ToolHeader,
  ToolPanel,
  Toolbar,
  Input,
  FilePicker,
  Field,
  FormGrid,
  Select,
  Option,
  Status,
  updateStatus,
  onDisconnect,
  EmptyState,
  Disclosure,
  Link,
} from '../ui/index.js';
import { FILE_TASKS, BATCH_OPERATIONS } from './catalog.js';
import { validateFiles, ZIP_NAME_ENCODINGS } from './model.js';
import { fileJob } from './client.js';
import { resultRecording } from '../result-recording.js';

import { pdfCompare } from '../material-tools/pdf.js';
import { folderTools } from './folder.js';
import { inspectCell } from '../material-tools/sheet-selection.js';
import { contactSheet } from '../material-tools/sheets.js';
import {
  section,
  input as materialInput,
  field as materialField,
  action,
  download as saveBlob,
} from '../material-tools/panel.js';
function download(bytes, name, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  Link({ attrs: { href: url, download: name } }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function selectedFiles(input) {
  return [...input.files].map((file) => ({
    file,
    path: file.webkitRelativePath
      ? file.webkitRelativePath.split('/').slice(1).join('/')
      : file.name,
    size: file.size,
  }));
}
function selectionLabel(files) {
  if (!files.length) return '尚未选择文件';
  const first = files.slice(0, 3).map((entry) => entry.path);
  return `${files.length} 个文件 · ${first.join('、')}${files.length > 3 ? '…' : ''}`;
}
function pickers(fileLabel, folderLabel, changed) {
  const inputs = [];
  const children = [fileLabel, folderLabel].map((label, index) => {
    const folder = index === 1;
    const input = Input({
      type: 'file',
      attrs: { multiple: true, 'aria-label': label, ...(folder ? { webkitdirectory: '' } : {}) },
      on: {
        // The controller owns the last confirmed selection. A fresh chooser
        // can confirm the same path again, while Cancel leaves that list intact.
        click: () => {
          input.value = '';
        },
        change: () => {
          if (!input.files.length) return;
          for (const peer of inputs) if (peer !== input) peer.value = '';
          changed(selectedFiles(input), folder);
        },
      },
    });
    inputs.push(input);
    return FilePicker({ input, triggerLabel: label, showFilename: false });
  });
  return Toolbar({ children });
}
function workspace(host, meta) {
  const status = Status({ id: meta.id + '-status' });
  const controls = Card({ className: 'ui-conversion-controls' });
  const result = Box();
  const resultCard = Card({ title: '结果', children: [result] });
  const panel = ToolPanel({
    id: 'panel-' + meta.id,
    className: 'panel',
    hidden: true,
    header: ToolHeader({ className: 'page-heading', title: meta.title }),
    body: Box({ children: [controls, status, resultCard] }),
  });
  host.append(panel);
  const job = fileJob();
  let revision = 0,
    busy = false;
  const run = Button({
    id: meta.id + '-run',
    text: meta.id === 'file-versions' ? '比较版本' : '开始处理',
    variant: 'primary',
  });
  const stop = Button({
    text: '停止',
    disabled: true,
    on: {
      click: () => {
        invalidate(false);
        updateStatus(status, '已停止；已完成的批量结果仍可下载。');
      },
    },
  });
  const state = (value) => {
    busy = value;
    run.disabled = value;
    stop.disabled = !value;
    controls.setAttribute('aria-busy', String(value));
  };
  const recording = resultRecording({
    id: meta.id + '-record',
    panel,
    anchor: resultCard,
    onLeave: () => {
      if (busy) updateStatus(status, '已停止。');
      invalidate(false);
    },
  });
  function invalidate(clear = true) {
    revision++;
    job.cancel();
    state(false);
    if (clear) {
      result.replaceChildren();
      recording.clear();
      updateStatus(status, '');
    }
  }
  async function execute(data, item) {
    const rev = ++revision;
    state(true);
    try {
      return await job
        .run(
          data,
          (text) => {
            if (rev === revision) updateStatus(status, text);
          },
          (value) => {
            if (rev === revision) item?.(value);
          },
        )
        .then((value) => (rev === revision ? value : undefined));
    } catch (error) {
      if (rev === revision) updateStatus(status, error.message, 'error');
    } finally {
      if (rev === revision) state(false);
    }
  }
  onDisconnect(panel, () => invalidate());
  return {
    panel,
    controls,
    result,
    resultCard,
    status,
    run,
    stop,
    recording,
    invalidate,
    execute,
    get busy() {
      return busy;
    },
  };
}
export function mountFileWorkbench(host) {
  mountComparison(host);
  mountBatch(host);
}
function mountComparison(host) {
  const ui = workspace(host, FILE_TASKS[0]);
  const visual = pdfCompare(() => sides.map((s) => s.files));
  const sides = ['旧版本', '新版本'].map((label, index) => {
    const item = { files: [] };
    const count = Status({ text: '尚未选择文件' });
    const mode = Select({
      id: 'file-versions-mode-' + index,
      children: [Option('直接比较所选文件', 'files'), Option('展开一个 ZIP 的全部文件', 'zip')],
    });
    const change = (files, folder) => {
      ui.invalidate();
      item.files = files;
      item.folder = folder;
      visual.clear();
      syncComparison();
      updateStatus(count, selectionLabel(files));
    };
    const encoding = Select({
      id: 'file-versions-encoding-' + index,
      children: ZIP_NAME_ENCODINGS.map(([id, title]) => Option(title, id)),
      on: { change: () => ui.invalidate() },
    });
    const encodingField = Field({ label: '无 Unicode 标记时的 ZIP 文件名编码', control: encoding });
    encodingField.hidden = true;
    mode.onchange = () => {
      encodingField.hidden = mode.value !== 'zip';
      ui.invalidate();
      visual.clear();
      syncComparison();
    };
    item.mode = mode;
    item.encoding = encoding;
    item.card = Card({
      title: label,
      children: [
        pickers('选择' + label + '文件或 ZIP', '选择' + label + '文件夹', change),
        count,
        Field({ label: '比较方式', control: mode }),
        encodingField,
      ],
    });
    return item;
  });
  const matching = Select({
    id: 'file-versions-matching',
    children: [
      Option('直接比较文件内容，忽略文件名差异', 'contents'),
      Option('按文件名匹配，识别增删和疑似改名', 'paths'),
    ],
  });
  const matchingField = Field({ label: '单文件匹配方式', control: matching });
  let compareSingle = false;
  matching.onchange = () => {
    ui.invalidate();
    syncComparison();
  };
  function syncComparison() {
    const single = sides.every(
      (s) => s.mode.value === 'files' && !s.folder && s.files.length === 1,
    );
    const differentNames = single && sides[0].files[0].path !== sides[1].files[0].path;
    matchingField.hidden = !differentNames;
    compareSingle = single && (!differentNames || matching.value === 'contents');
    const pdfPair = sides.every(
      (s) =>
        s.mode.value === 'files' &&
        s.files.length === 1 &&
        (s.files[0].file.type === 'application/pdf' || /\.pdf$/i.test(s.files[0].path)),
    );
    visual.root.hidden = !pdfPair;
    if (pdfPair) visual.root.open = true;
    ui.run.textContent = compareSingle ? '比较文件字节' : '比较版本';
  }
  syncComparison();
  ui.controls.append(
    FormGrid({ children: sides.map((s) => s.card) }),
    visual.root,
    matchingField,
    Toolbar({ children: [ui.run, ui.stop] }),
  );
  ui.result.append(
    EmptyState({ text: '选择两侧文件、文件夹或 ZIP 后比较。两侧各选一个 PDF 即可逐页比较画面。' }),
  );
  ui.run.onclick = async () => {
    ui.invalidate();
    const comparison = await ui.execute({
      action: 'compare',
      compareSingle,
      before: sides[0].files,
      after: sides[1].files,
      beforeZip: sides[0].mode.value === 'zip',
      afterZip: sides[1].mode.value === 'zip',
      beforeEncoding: sides[0].encoding.value,
      afterEncoding: sides[1].encoding.value,
    });
    if (!comparison) return;
    const { rows, nameEncodings } = comparison;
    const encodings = nameEncodings
      .map((value, i) => (value ? `${i === 0 ? '旧版本' : '新版本'} ${value.toUpperCase()}` : ''))
      .filter(Boolean);
    const json = JSON.stringify(
      { format: 'mist-file-comparison-v1', rows, ...(encodings.length ? { nameEncodings } : {}) },
      null,
      2,
    );
    const filter = Select({
      attrs: { 'aria-label': '差异筛选' },
      children: ['全部', '修改', '新增', '删除', '疑似改名', '相同'].map((x) => Option(x, x)),
    });
    const list = Box();
    const draw = () =>
      list.replaceChildren(
        ...rows
          .filter((r) => filter.value === '全部' || r.kind === filter.value)
          .map((r) => {
            const details = Disclosure({
              children: [
                Box({
                  tag: 'summary',
                  text: `${r.kind} · ${r.before || r.after}${r.before && r.after && r.before !== r.after ? ' → ' + r.after : ''}`,
                }),
              ],
            });
            details.append(
              Box({
                tag: 'p',
                text: `${r.oldSize} → ${r.newSize} 字节${r.kind === '修改' ? `；相同偏移比较共 ${r.differences} 字节不同，首次偏移 ${r.firstOffset}` : ''}`,
              }),
            );
            for (const [label, value] of [
              ['旧版本', r.oldPreview],
              ['新版本', r.newPreview],
            ])
              if (value)
                details.append(
                  Box({
                    tag: 'p',
                    text: `${label} · ${value.format}${value.truncated ? '（仅预览片段）' : ''}`,
                  }),
                  Box({ tag: 'pre', attrs: { 'data-record-raw': '' }, text: value.text }),
                );
            if (r.sameContentCandidates?.length)
              details.append(
                Box({ tag: 'p', text: '相同内容候选：' + r.sameContentCandidates.join('、') }),
              );
            return details;
          }),
      );
    filter.onchange = draw;
    ui.result.replaceChildren(
      Toolbar({
        children: [
          filter,
          Button({
            text: '下载完整比较报告',
            on: { click: () => download(json, '文件版本比较.json', 'application/json') },
          }),
        ],
      }),
      list,
    );
    draw();
    ui.recording.publish({ text: json, name: '文件版本比较.json' });
    updateStatus(
      ui.status,
      `比较完成，共 ${rows.length} 项。` +
        (compareSingle
          ? '已直接比较两份文件的全部字节。'
          : '按相对路径匹配，疑似改名仅表示内容完全相同的唯一候选。') +
        (encodings.length
          ? `部分文件名无 Unicode 标记（${encodings.join('、')}）。请先核对文件名编码，旧中文 ZIP 可改选 GB18030 / GBK 后再比较。`
          : ''),
      'success',
    );
  };
}
function mountBatch(host) {
  const ui = workspace(host, FILE_TASKS[1]);
  let files = [],
    rows = [];
  const count = Status({ id: 'file-batch-selection', text: selectionLabel(files) });
  const folder = folderTools(() => files);
  const columns = materialInput('number', 4, { min: 1, max: 12 });
  const contact = section('图片联系表', '生成带文件名的联系表', async (ctx) => {
    const {
      sheet,
      blob,
      columns: actualColumns,
    } = await contactSheet(
      files.map((e) => e.file),
      files.map((e) => e.path),
      Number(columns.value),
      ctx.check,
    );
    ctx.check();
    const view = inspectCell(
      sheet,
      actualColumns,
      files.map((e) => e.path),
      (i, detail) => {
        const url = URL.createObjectURL(files[i].file);
        const img = Box({ tag: 'img', attrs: { src: url, alt: files[i].path } });
        onDisconnect(img, () => URL.revokeObjectURL(url));
        img.style.maxWidth = '100%';
        detail.replaceChildren(
          img,
          action('下载原图', () => saveBlob(files[i].file, files[i].file.name)),
        );
      },
    );
    ctx.out.append(
      sheet,
      view,
      action('下载联系表 PNG', () => saveBlob(blob, '图片联系表.png')),
    );
  });
  contact.controls.append(materialField('列数', columns));
  const operation = Select({
    id: 'file-batch-operation',
    attrs: { 'data-direction-label': '批量操作' },
    children: BATCH_OPERATIONS.map(([v, t]) => Option(t, v)),
  });
  const maxEdge = Input({
    id: 'file-batch-max-edge',
    type: 'number',
    value: 4096,
    attrs: { min: 1, max: 8192 },
  });
  const quality = Input({
    id: 'file-batch-quality',
    type: 'number',
    value: 0.9,
    attrs: { min: 0.1, max: 1, step: 0.05 },
  });
  const qualityField = Field({ label: 'JPEG / WebP 质量', control: quality });
  const imageOptions = FormGrid({
    hidden: true,
    children: [Field({ label: '最长边（不放大）', control: maxEdge }), qualityField],
  });
  const list = Box();
  const retry = Button({
    text: '重试失败或未完成项',
    disabled: true,
    on: { click: () => run(true) },
  });
  const pack = Button({
    text: '打包下载成功结果',
    disabled: true,
    on: {
      click: async () => {
        const value = await ui.execute({ action: 'zip', files: rows.filter((r) => r.bytes) });
        if (value) {
          download(value, '批量处理结果.zip', 'application/zip');
          updateStatus(ui.status, '成功结果已打包下载。', 'success');
        }
        draw();
      },
    },
  });
  const draw = () => {
    list.replaceChildren(
      ...rows.map((r, i) =>
        Toolbar({
          children: [
            Box({
              text: `${files[i].path} · ${r.bytes ? '完成 · ' + r.bytes.length + ' 字节' : r.error || '等待处理'}`,
            }),
            ...(r.bytes
              ? [
                  Button({
                    text: '下载',
                    on: { click: () => download(r.bytes, r.name.split('/').pop()) },
                  }),
                ]
              : []),
          ],
        }),
      ),
    );
    retry.disabled = ui.busy || !rows.some((r) => !r.bytes);
    pack.disabled = ui.busy || !rows.some((r) => r.bytes);
  };
  const reset = () => {
    ui.invalidate();
    folder.clear();
    contact.clear();
    folder.root.hidden = operation.value !== 'folder';
    contact.root.hidden = operation.value !== 'contact';
    const grouped = !folder.root.hidden || !contact.root.hidden;
    batchActions.hidden = ui.resultCard.hidden = grouped;
    if (grouped) (operation.value === 'folder' ? folder : contact).root.open = true;
    rows = files.map(() => ({}));
    ui.result.append(Toolbar({ children: [retry, pack] }), list);
    imageOptions.hidden = !operation.value.startsWith('image-');
    qualityField.hidden = operation.value === 'image-png';
    draw();
  };
  const choose = (values) => {
    try {
      validateFiles(values);
      files = values;
      reset();
    } catch (error) {
      files = [];
      reset();
      updateStatus(ui.status, error.message, 'error');
    }
    updateStatus(count, selectionLabel(files));
  };
  const batchActions = Toolbar({ children: [ui.run, ui.stop] });
  ui.controls.append(
    pickers('选择多个文件', '选择文件夹', choose),
    count,
    Field({ label: '批量操作', control: operation }),
    folder.root,
    contact.root,
    imageOptions,
    batchActions,
  );
  operation.onchange =
    maxEdge.oninput =
    quality.oninput =
      ({ detail }) => {
        if (detail?.uiSource === 'navigation' && detail.unchanged) return;
        reset();
      };
  ui.stop.addEventListener('click', draw);
  async function run(failedOnly = false) {
    if (!files.length) {
      updateStatus(ui.status, '请先选择文件。', 'error');
      return;
    }
    if (!failedOnly) reset();
    else ui.recording.clear();
    const selected = files
      .map((f, index) => ({ ...f, index }))
      .filter((f) => !failedOnly || !rows[f.index].bytes);
    const work = ui.execute(
      {
        action: 'batch',
        files: selected,
        operation: operation.value,
        options: { maxEdge: maxEdge.value, quality: quality.value },
        existingSize: rows.reduce((s, r) => s + (r.bytes?.length || 0), 0),
      },
      (item) => {
        rows[item.index] = item;
        draw();
      },
    );
    draw();
    const done = await work;
    draw();
    if (done) {
      const successful = rows.filter((r) => r.bytes);
      const count = successful.length;
      if (count)
        ui.recording.publish(() => ({
          files: successful.map(({ name, bytes }) => new File([bytes], name)),
        }));
      updateStatus(
        ui.status,
        `处理结束：成功 ${count} / ${rows.length} 项。${count ? '可从成功项中选择文件加入笔记、白板或脑图。' : ''}${count < rows.length ? '失败项可单独重试。' : ''}`,
        count === rows.length ? 'success' : 'error',
      );
    }
  }
  ui.run.onclick = () => run();
  reset();
}
