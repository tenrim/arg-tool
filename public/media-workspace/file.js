import {
  render as uiRender,
  Card,
  SplitView,
  ImageInputPreview,
  Box,
  TabList,
  Button,
  copyText,
  tabsController,
} from '../ui/index.js';
import { bytesToHex } from '../engine.js';
import { byteReport, fileAnalysis, printableReport } from '../media.js';
import { mountHexEditor } from '../hex/editor.js';
import { resultRecording } from '../result-recording.js';
import { $, MAX_FILE, escape, setStatus, createActions, download, bindDrop } from './io.js';

// Owns the original upload and analysis; hex edits are adopted only through
// an explicit navigation lease supplied by the router.
export function mountFileWorkspace({ navigate, routeState }) {
  const state = { file: null, fileSource: null, fileGeneration: 0 };
  const action = createActions(() => state.fileGeneration);
  let hexEditor;
  // One upload and one original analysis model serve both file tasks. Changing a
  // route moves no input nodes and never promotes an edited buffer implicitly.
  const filePanel = $('panel-file'),
    fileAnalysisSurface = filePanel.querySelector(':scope>.surface');
  fileAnalysisSurface.dataset.nativeSection = 'file-analysis';
  const sharedFile = Card({
    className: 'surface',
    attrs: { 'data-native-section': 'file-upload' },
  });
  const preview = ImageInputPreview();
  sharedFile.append(
    SplitView({
      minPaneWidth: '260px',
      children: [
        fileAnalysisSurface.querySelector('.upload-zone'),
        Box({ children: [$('file-stats'), $('file-status'), preview.node] }),
      ],
    }),
  );
  const fileActions = fileAnalysisSurface.querySelector('.button-row');
  const save = Button({
    id: 'file-save-text',
    text: '下载完整结果',
    variant: 'quiet',
    disabled: true,
  });
  const fileResult = Box({
    children: [
      fileAnalysisSurface.querySelector('.field-label'),
      $('file-output'),
      $('file-copy'),
      save,
    ],
  });
  fileAnalysisSurface.replaceChildren(
    SplitView({ minPaneWidth: '340px', children: [fileActions, fileResult] }),
  );
  fileAnalysisSurface.before(sharedFile);
  hexEditor = mountHexEditor(filePanel, {
    onUseBytes: async (bytes, { name, isCurrent }) => {
      if (!isCurrent()) return false;
      const sourceRoute = routeState().revision,
        sourceGeneration = state.fileGeneration;
      // Enter the destination first: leaving the old task must clear its output
      // before a new analysis can commit. The destination lease owns the handoff.
      await navigate('file?task=native:file');
      const destinationCurrent = () =>
        routeState().revision === sourceRoute + 1 && routeState().panel === 'file';
      if (!destinationCurrent() || state.fileGeneration !== sourceGeneration) return false;
      return loadFile(new File([bytes], name, { type: 'application/octet-stream' }), {
        bytes,
        preserveEditor: true,
        isCurrent: destinationCurrent,
      });
    },
  });
  const fileModes = TabList({ id: 'file-modes', attrs: { 'aria-label': '文件操作' } });
  sharedFile.before(fileModes);
  let fileModeSync = true;
  const fileModeTabs = tabsController(
    fileModes,
    [
      [
        'analysis',
        '文件分析',
        fileAnalysisSurface,
        Button({ id: 'file-mode-analysis', text: '文件分析' }),
      ],
      [
        'hex',
        '十六进制编辑',
        hexEditor.root,
        Button({ id: 'file-mode-hex', text: '十六进制编辑' }),
      ],
    ],
    {
      initial: 'analysis',
      visibility: false,
      onSelect: (id) => {
        if (!fileModeSync)
          navigate(id === 'hex' ? 'file?task=native:hex-editor' : 'file?task=native:file');
      },
    },
  );
  fileModeSync = false;
  function syncFileMode(editing) {
    fileModeSync = true;
    fileModeTabs.select(editing ? 'hex' : 'analysis');
    fileModeSync = false;
    hexEditor.setActive(editing);
  }
  const fileResultRecording = resultRecording({ id: 'file-analysis', anchor: $('file-copy') });
  let fileAnalysisRevision = 0,
    readReport;
  const publishFileAnalysis = (report) => {
    const revision = ++fileAnalysisRevision;
    const text = typeof report === 'string' ? report : report.preview;
    $('file-output').value =
      text + (report.truncated ? '\n… 仅预览部分内容。复制、下载和加入笔记均使用完整结果。' : '');
    save.disabled = $('file-copy').disabled = !text;
    readReport = async () => {
      const chunks = [];
      let tick = performance.now();
      for (const part of report.truncated ? report.parts() : [text]) {
        chunks.push(new Blob([part]));
        if (performance.now() - tick >= 20) {
          await new Promise((resolve) => setTimeout(resolve, 0));
          if (revision !== fileAnalysisRevision) return null;
          tick = performance.now();
        }
      }
      return new File(chunks, '文件分析.txt', { type: 'text/plain;charset=utf-8' });
    };
    if (text && !report.truncated) fileResultRecording.publish({ text, name: '文件分析.txt' });
    else if (text) {
      const read = readReport;
      fileResultRecording.publish(async () => {
        const file = await read();
        if (!file) throw Error('文件分析结果已失效。');
        return { files: [file] };
      });
    } else fileResultRecording.clear();
  };
  const clearFileAnalysis = () => {
    publishFileAnalysis('');
    setStatus('file-status', '');
  };
  const fileButtons = ['file-hash', 'file-strings', 'file-hex'];
  async function loadFile(
    file,
    { preserveEditor = false, bytes: providedBytes, isCurrent = () => true } = {},
  ) {
    if (!isCurrent()) return false;
    if (!preserveEditor) hexEditor.load(null);
    const generation = ++state.fileGeneration;
    state.file = null;
    state.fileSource = null;
    document.dispatchEvent(new Event('arg:filechange'));
    preview.show(null);
    fileButtons.forEach((id) => ($(id).disabled = true));
    $('file-stats').textContent = '';
    setStatus('file-status', '正在读取文件…');
    try {
      if (file.size > MAX_FILE) throw new Error('文件超过 32 MB。');
      const bytes = providedBytes ?? new Uint8Array(await file.arrayBuffer());
      if (generation !== state.fileGeneration || !isCurrent()) return false;
      if (!(bytes instanceof Uint8Array) || bytes.length > MAX_FILE)
        throw Error('文件字节超过 32 MB 或格式无效。');
      const info = fileAnalysis(bytes);
      state.file = bytes;
      state.fileSource = file;
      preview.show(file);
      if (!preserveEditor) hexEditor.load(bytes, { name: file.name, generation });
      document.dispatchEvent(new Event('arg:fileready'));
      uiRender(
        $('file-stats'),
        `<div class="stat"><span>文件类型（按文件头）</span><strong>${escape(info.type)}</strong></div><div class="stat"><span>文件大小</span><strong>${bytes.length.toLocaleString()} 字节</strong></div><div class="stat"><span>字节熵 / 0–8</span><strong>${info.entropy}</strong></div>`,
      );
      $('hex-offset').value = '0';
      publishFileAnalysis(byteReport(bytes, 0, `文件名：${file.name}\n文件头：${info.header}\n\n`));
      setStatus(
        'file-status',
        bytes.length > 8192 ? '文件已载入，预览前 8 KB，完整结果包含全部字节。' : '文件已载入',
      );
      return true;
    } catch (error) {
      if (generation === state.fileGeneration) setStatus('file-status', error.message, true);
      return false;
    } finally {
      if (generation === state.fileGeneration)
        fileButtons.forEach((id) => ($(id).disabled = !state.file));
    }
  }
  bindDrop($('file-input'), loadFile);
  $('hex-offset').addEventListener('input', clearFileAnalysis);
  action('file-hex', 'file-status', () => {
    if (!state.file) throw new Error('请先选择文件。');
    const offset = $('hex-offset').valueAsNumber;
    if (!Number.isInteger(offset)) throw new Error('请填写完整的整数起始偏移。');
    if (offset < 0 || offset >= state.file.length) throw new Error('起始偏移超出文件范围。');
    const report = byteReport(state.file, offset);
    publishFileAnalysis(report);
    setStatus(
      'file-status',
      `从偏移 ${offset} 到文件末尾，共 ${state.file.length - offset} 字节。${report.truncated ? '仅预览前 8 KB。' : ''}`,
    );
  });
  action('file-strings', 'file-status', () => {
    if (!state.file) throw new Error('请先选择文件。');
    const report = printableReport(state.file);
    publishFileAnalysis(report);
    setStatus(
      'file-status',
      report.truncated
        ? '预览最多 1000 个字符串或 20 万字符，完整结果包含全部匹配项。'
        : `显示 ${report.count} 个字符串。`,
    );
  });
  action('file-hash', 'file-status', async () => {
    if (!state.file) throw new Error('请先选择文件。');
    if (!crypto.subtle) throw new Error('摘要功能需要 HTTPS 或 localhost。');
    const generation = state.fileGeneration,
      bytes = state.file;
    clearFileAnalysis();
    const analysisVersion = fileAnalysisRevision;
    setStatus('file-status', '正在计算摘要…');
    const hash = bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).replace(
      / /g,
      '',
    );
    if (generation !== state.fileGeneration || analysisVersion !== fileAnalysisRevision) return;
    publishFileAnalysis('SHA-256\n' + hash);
    setStatus('file-status', '摘要计算完成');
  });
  // The same file can produce several different reports during a pending read.
  const reportAction = createActions(() => fileAnalysisRevision);
  reportAction('file-copy', 'file-status', async (isCurrent) => {
    const file = await readReport();
    if (!file || !isCurrent()) return;
    const text = await file.text();
    if (!isCurrent()) return;
    if (!text) throw new Error('还没有可复制的结果。');
    if (await copyText(text, isCurrent, '复制失败，请选择结果后手动复制。'))
      setStatus('file-status', '结果已复制');
  });
  reportAction('file-save-text', 'file-status', async (isCurrent) => {
    const file = await readReport();
    if (file && isCurrent()) download(file, file.name);
  });

  const fileRecording = resultRecording({
    id: 'file-original',
    anchor: sharedFile,
    source: 'file',
  });
  fileRecording.buttons[0].textContent = '将原文件加入笔记本';
  fileRecording.buttons[1].textContent = '将原文件加入白板 / 脑图';
  document.addEventListener('arg:fileready', () =>
    fileRecording.publish(state.file ? { bytes: state.file, name: state.fileSource?.name } : null),
  );
  document.addEventListener('arg:filechange', () => {
    fileRecording.clear();
    clearFileAnalysis();
  });
  document.addEventListener('arg:nativetaskchange', (e) => {
    if (e.detail.panel !== 'file') return;
    // A completed upload is shared with the hex and archive views. A read
    // still waiting for arrayBuffer must not publish into a later task.
    if (e.detail.reason === 'leave' && !state.file) state.fileGeneration++;
    clearFileAnalysis();
    setStatus('file-status', '');
    if (state.file) fileRecording.publish({ bytes: state.file, name: state.fileSource?.name });
  });
  return {
    editor: hexEditor,
    load: loadFile,
    syncMode: syncFileMode,
    getBytes: () => state.file,
    getFile: () => state.fileSource,
    snapshot: () => (state.file ? { bytes: state.file, generation: state.fileGeneration } : null),
  };
}
