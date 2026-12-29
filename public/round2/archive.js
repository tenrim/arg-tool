import { resultRecording } from '../result-recording.js';
import { Option as uiOption, Select, Field } from '../ui/index.js';
import { ZIP_NAME_ENCODINGS } from './archive-engine.js';
import { $, field, area, button, status, action, setStatus, download } from '../round1/common.js';
import { hexDump } from '../media.js';
import { surface, source, workerJob } from './common.js';
function textPreview(bytes) {
  // Only an artificial boundary may leave a trailing UTF-8 sequence pending.
  const part = bytes.subarray(0, 8192);
  return new TextDecoder().decode(part, { stream: part.length < bytes.length });
}
export function initArchive(panel, getFile) {
  const node = surface(
    `<h2>压缩包与内容检查</h2><div class="r1-controls">${button('archive-list', '读取压缩包目录', true)}${field('文件条目', `<select id="archive-entry"><option value="">尚未读取目录</option></select>`)}${button('archive-extract', '解开所选条目')}${button('archive-stop', '停止')}</div>${status('archive-status')}<p id="archive-summary" class="r2-summary"></p>${field('条目预览（最多 8 KB，文本按 UTF-8 解码）', area('archive-output', '', 10))}<div class="r1-controls">${button('archive-text', '文本预览')}${button('archive-hex', '十六进制预览')}${button('archive-download', '下载解压文件')}</div><div class="rule"></div><h2>创建 ZIP</h2>${field('选择文件（1–200 个，合计最多 32 MB）', `<input id="archive-create-files" type="file" multiple>`)}<div class="r1-controls">${button('archive-create', '打包并下载 ZIP', true)}</div>`,
  );
  node.classList.add('r1-panel');
  panel.querySelector('.tool-provenance').before(node);
  const encoding = Select({
    id: 'archive-name-encoding',
    children: ZIP_NAME_ENCODINGS.map(([id, title]) => uiOption(title, id)),
  });
  node
    .querySelector('.r1-controls')
    .prepend(Field({ label: '无 Unicode 标记时的文件名编码', control: encoding }));
  let revision = 0,
    catalog = null,
    extracted = null,
    fileRevision = null;
  const job = workerJob(new URL('./archive-worker.js', import.meta.url), 'archive-status');
  $('archive-output').readOnly = true;
  const recording = resultRecording({
    id: 'archive-result',
    anchor: $('archive-download'),
    source: 'archive',
  });
  function cancel() {
    revision++;
    job.cancel();
  }
  function clearResult() {
    extracted = null;
    recording.clear();
    $('archive-output').value = '';
    $('archive-summary').textContent = '';
  }
  function reset() {
    cancel();
    catalog = null;
    clearResult();
    $('archive-entry').replaceChildren(uiOption('尚未读取目录', ''));
    setStatus('archive-status', '');
  }
  document.addEventListener('arg:filechange', reset);
  encoding.onchange = reset;
  document.addEventListener('arg:nativetaskchange', ({ detail }) => {
    if (detail.panel === 'file') reset();
  });
  $('archive-entry').onchange = () => {
    cancel();
    clearResult();
  };
  $('archive-create-files').onchange = () => {
    cancel();
    setStatus('archive-status', `已选择 ${$('archive-create-files').files.length} 个待打包文件。`);
  };
  action('archive-list', 'archive-status', async () => {
    reset();
    const gen = revision,
      file = getFile();
    if (!file) throw Error('请先在上方选择 ZIP 或 GZIP 文件。');
    setStatus('archive-status', '正在读取目录…');
    try {
      const result = await job.run({ op: 'list', bytes: file.bytes, encoding: encoding.value });
      if (gen !== revision) return;
      catalog = result;
      fileRevision = file.generation;
      $('archive-entry').replaceChildren();
      for (const e of result.entries)
        $('archive-entry').add(
          uiOption(
            `#${e.index + 1} · ${e.name} · ${e.size === null ? '大小待读取' : e.size + ' 字节'}${e.encrypted ? ' · 已加密' : ''}${e.directory ? ' · 目录' : ''}`,
            e.index,
          ),
        );
      setStatus(
        'archive-status',
        `已读取 ${result.type.toUpperCase()} · ${result.entries.length} 项。请选择文件解开。` +
          (result.entries.some((e) => e.legacy)
            ? `部分文件名无 Unicode 标记，按 ${encoding.value.toUpperCase()} 读取。若中文乱码，可选 GB18030 / GBK 后重新读取。`
            : ''),
      );
    } catch (e) {
      if (gen === revision) throw e;
    }
  });
  action('archive-extract', 'archive-status', async () => {
    cancel();
    clearResult();
    const gen = revision,
      file = getFile();
    if (!catalog || !file || fileRevision !== file.generation)
      throw Error('请先读取当前压缩包目录。');
    setStatus('archive-status', '正在解压并校验…');
    try {
      const result = await job.run({
        op: 'extract',
        bytes: file.bytes,
        index: +$('archive-entry').value,
        encoding: encoding.value,
      });
      if (gen !== revision) return;
      extracted = result;
      recording.publish(result);
      $('archive-summary').textContent =
        `#${Number($('archive-entry').value) + 1} · ${result.name} · ${result.bytes.length} 字节 · 校验通过`;
      $('archive-output').value = textPreview(result.bytes);
      setStatus('archive-status', '解压完成，文件仅保留在浏览器中。');
    } catch (e) {
      if (gen === revision) throw e;
    }
  });
  $('archive-stop').onclick = () => {
    cancel();
    clearResult();
    setStatus('archive-status', '已停止。');
  };
  for (const kind of ['text', 'hex', 'download'])
    action('archive-' + kind, 'archive-status', () => {
      if (!extracted) throw Error('请先解开条目。');
      if (kind === 'download')
        download(extracted.bytes, extracted.name, 'application/octet-stream');
      else
        $('archive-output').value =
          kind === 'hex' ? hexDump(extracted.bytes, 8192) : textPreview(extracted.bytes);
    });
  action('archive-create', 'archive-status', async () => {
    cancel();
    const gen = revision,
      files = [...$('archive-create-files').files];
    if (
      !files.length ||
      files.length > 200 ||
      files.reduce((n, f) => n + f.size, 0) > 32 * 1024 * 1024
    )
      throw Error('请选择 1–200 个文件，合计最多 32 MB。');
    setStatus('archive-status', '正在打包…');
    try {
      const entries = [];
      for (const f of files) {
        entries.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
        if (gen !== revision) return;
      }
      const result = await job.run({ op: 'create', files: entries });
      if (gen !== revision) return;
      download(result, '线索打包.zip', 'application/zip');
      setStatus('archive-status', `已打包 ${files.length} 个文件，共 ${result.length} 字节。`);
    } catch (e) {
      if (gen === revision) throw e;
    }
  });
  source(
    panel,
    'fflate 0.8.3',
    'https://github.com/101arrowz/fflate',
    'ZIP / GZIP 本地压缩与流式解压 · MIT',
  );
}
