import {
  element as uiElement,
  Option as uiOption,
  Box,
  ImageInputPreview,
  Button,
  Toolbar,
  Select,
  Input,
  Field,
  FormGrid,
  Textarea,
  setTextareaValue,
  onDisconnect,
  tabsController,
  updateStatus,
  setState,
  animatePresence,
  bindRunShortcut,
} from './ui/index.js';
import { htmlPreview, htmlRecording } from './chef-tools/html-preview.js';
import { schemas, defaults, recipeArgs, renderParameters } from './chef-tools/schema.js';
import { acquireCyberChef, releaseCyberChef } from './cyberchef-client.js';
import { magicResult, structuredResult } from './chef-tools/structured-result.js';
import { resultView } from './chef-tools/result-view.js';
import { isPrintableText, readableUtf8 } from './handoff/model.js';
import {
  operationName,
  operationDescription,
  categories,
  localizedError,
} from './cyberchef-i18n.js';
import { loadRegistry } from './capabilities/registry.js';
import { classifyCatalogue, getCatalogue } from './chef-tools/catalog.js';
import { operationFamilies, matchFamilies } from './chef-tools/families.js';
import { resultRecording } from './result-recording.js';
const $ = (id) => document.getElementById(id);
const elem = uiElement;
const previewLimit = 200000;
function previewText(text) {
  const end = /[\uD800-\uDBFF]/.test(text[previewLimit - 1]) ? previewLimit - 1 : previewLimit;
  return text.slice(0, end);
}
function hexPreview(bytes) {
  return Array.from(bytes.subarray(0, 256), (b) => b.toString(16).padStart(2, '0')).join(' ');
}
// Textareas count UTF-16 units and collapse CRLF. Byte-oriented operations
// count UTF-8 bytes. Reject offsets inside a scalar or a collapsed line end.
function offsetIn(text, offset, byteUnits, toEditor = false, endings) {
  let editor = 0,
    source = 0,
    line = 0;
  for (let i = 0; i < text.length;) {
    const current = toEditor ? source : editor;
    if (current === offset) return toEditor ? editor : source;
    if (current > offset) return null;
    const code = text.codePointAt(i);
    const width = code > 0xffff ? 2 : 1;
    const crlf = endings
      ? code === 10 && endings[line++] === '\0'
      : code === 13 && text.charCodeAt(i + 1) === 10;
    editor += width;
    source += crlf ? 2 : !byteUnits ? width : code < 128 ? 1 : code < 2048 ? 2 : width + 2;
    i += crlf && !endings ? 2 : width;
  }
  return (toEditor ? source : editor) === offset ? (toEditor ? editor : source) : null;
}
const utf8 = new TextEncoder();
const maxRememberedBreaks = 256 * 1024;
function countBreaks(text, left = 0, right = 0, character = '\n') {
  let count = 0;
  for (let i = left; i < text.length - right; i++) if (text[i] === character) count++;
  return count;
}
function rememberLineEdit(lines, edit) {
  lines.redo.length = 0;
  if (!edit) return;
  if (edit.endings.length > maxRememberedBreaks) {
    lines.undo.length = 0;
    return;
  }
  // A substring could otherwise pin the whole old list of endings.
  lines.undo.push({ ...edit, endings: utf8.encode(edit.endings) });
  let total = lines.undo.reduce((sum, item) => sum + item.endings.length, 0);
  while (lines.undo.length > 100 || total > maxRememberedBreaks)
    total -= lines.undo.shift().endings.length;
}
function editLineEndings(lines, input, type) {
  const next = input.value;
  // Chrome can send several input events for a single multiline insertion.
  if (!lines.selection && lines.text === next) return;
  const { composition } = lines;
  const { text: shown, selection, endings, size } = composition ?? lines;
  lines.selection = null;
  const undo = type === 'historyUndo';
  const history = undo || type === 'historyRedo';
  const source = undo ? lines.undo : lines.redo;
  const saved = history && source.at(-1);
  const restore =
    saved &&
    shown.length === (undo ? saved.after : saved.before) &&
    next.length === (undo ? saved.before : saved.after) &&
    next.startsWith(shown.slice(0, saved.left)) &&
    next.endsWith(shown.slice(shown.length - saved.right)) &&
    countBreaks(undo ? next : shown, saved.left, saved.right) === saved.endings.length &&
    countBreaks(undo ? shown : next, saved.left, saved.right) === saved.added;
  let left = 0,
    right = 0;
  const length = Math.min(shown.length, next.length);
  // Identical adjacent lines can have different original terminators. Keep
  // matching outside the edit, including when Backspace moves the caret left.
  const caret = input.selectionStart;
  const start = selection?.start ?? Math.max(0, caret - Math.max(0, next.length - shown.length));
  const prefix = restore ? saved.left : history ? length : Math.min(length, start, caret);
  while (left < prefix && shown[left] === next[left]) left++;
  const suffix = restore
    ? saved.right
    : selection && !history
      ? Math.min(length - left, shown.length - selection.end)
      : length - left;
  while (right < suffix && shown.at(-right - 1) === next.at(-right - 1)) right++;
  // A changed emoji can share one surrogate with the previous one.
  if (/[\uD800-\uDBFF]/.test(shown[left - 1])) left--;
  if (right && /[\uDC00-\uDFFF]/.test(shown[shown.length - right])) right--;
  const removed = shown.slice(left, shown.length - right);
  const inserted = next.slice(left, next.length - right);
  const first = countBreaks(shown, 0, shown.length - left);
  const last = first + countBreaks(removed);
  const lost = endings.slice(first, last);
  const added = countBreaks(inserted);
  const replacement =
    restore && undo
      ? new TextDecoder().decode(saved.endings)
      : composition && shown === next
        ? lost
        : '\n'.repeat(added);
  // The browser owns Undo/Redo and restores the text. Only keep the missing
  // terminators, never copies of past files, text or clipboard contents.
  if (restore) {
    (undo ? lines.redo : lines.undo).push(source.pop());
  } else if (!history) {
    const before = shown.length,
      after = next.length,
      previous = lines.undo.at(-1);
    let edit = null;
    if (lost !== replacement || (lost && removed !== inserted)) {
      edit = { left, right, before, after, endings: lost, added };
    } else if (before === after && previous?.before === before && previous.after === after) {
      // An equal-length replacement or cancelled IME can have its own Undo
      // with exactly the shape of the preceding line edit. Keep their order
      // without retaining any text or changing the original line endings.
      edit = { left, right, before, after, endings: '', added: 0 };
      if (shown === next) {
        edit.left = before;
        edit.right = 0;
      }
    }
    if (composition) composition.edit = edit;
    else rememberLineEdit(lines, edit);
  }
  lines.size =
    size +
    utf8.encode(inserted).length -
    utf8.encode(removed).length +
    countBreaks(replacement, 0, 0, '\0') -
    countBreaks(lost, 0, 0, '\0');
  lines.text = next;
  lines.endings =
    lost === replacement ? endings : endings.slice(0, first) + replacement + endings.slice(last);
}
function download(data, filename, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = elem('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function initCyberChef() {
  const stage = $('cyberchef-stage'),
    input = $('chef-input'),
    output = $('chef-output'),
    status = $('cyberchef-status');
  let catalogue,
    families = [],
    client,
    loading,
    loadError = '',
    readingFile = false,
    fileRevision = 0,
    importRevision = 0,
    openRevision = 0,
    recipe = [],
    result = null,
    fileBytes = null,
    originalLines = null,
    handledInsert = null,
    inputPreview = '',
    inputLabel = '',
    revision = 0,
    copyRevision = 0,
    busy = false;
  let debugProgress = 0,
    executedRecipe = null;
  let recorded = null;
  const recording = resultRecording({
    id: 'chef-result',
    anchor: $('chef-download'),
    source: 'chef',
    onLeave: (reason) => {
      if (reason === 'task-change') invalidate();
    },
  });
  function message(text, error = false, tone = 'info') {
    const failed = error || !!loadError;
    updateStatus(status, error ? text : loadError || text, failed ? 'error' : tone);
    $('cyberchef-retry').hidden = !failed;
  }
  const panes = tabsController(
    $('chef-tabs'),
    [...$('chef-tabs').children].map((tab) => [
      tab.dataset.pane,
      tab.textContent,
      $(tab.getAttribute('aria-controls')),
      tab,
    ]),
    {
      initial: 'input',
      visibility: false,
      onSelect: (pane) => {
        stage.dataset.pane = pane;
      },
    },
  );
  const selectPane = (pane, focus = false) => panes.select(pane, { focus });
  function controls() {
    if (!result || busy || result.files?.length === 0) {
      recorded = null;
      recording.clear();
    } else if (recorded !== result) {
      recorded = result;
      recording.publish(htmlRecording(result, result.html));
    }
    setState($('chef-run'), { busy: busy || readingFile });
    $('chef-run').disabled = !catalogue || !!loadError || busy || readingFile;
    $('chef-cancel').hidden = !busy;
    const json = result?.dish?.type === 6;
    $('chef-copy').textContent = result?.binary
      ? '复制十六进制预览'
      : json
        ? '复制完整 JSON'
        : '复制结果';
    $('chef-download').textContent = json ? '下载完整 JSON' : '下载原始字节';
    $('chef-to-input').textContent = json ? '将 JSON 作为输入' : '结果作为输入';
    $('chef-copy').disabled = !result || !!result.files;
    $('chef-download').disabled = !result || !!result.files;
    $('chef-to-input').disabled = !result || !!result.files;
  }
  function invalidate(text = '') {
    // An edit (or successful installation) consumes this link. Leaving the
    // page first changes the route revision and must not claim an empty draft.
    if (pendingSeed?.current()) pendingSeed = null;
    revision++;
    importRevision++;
    debugProgress = 0;
    executedRecipe = null;
    clearMapping();
    if (busy) {
      client?.close();
      client = null;
      busy = false;
    }
    if (result?.files) fileView.clear();
    result = null;
    magicHost.hidden = true;
    magicHost.replaceChildren();
    output.hidden = false;
    magicCandidates = [];
    output.value = '';
    $('chef-output-info').textContent = '等待执行';
    controls();
    message(text);
  }
  function createClient() {
    client = acquireCyberChef((text) => {
      if (busy) message('正在执行 · ' + text);
    });
    return client;
  }
  function renderOperations() {
    const term = $('chef-search').value.trim().toLowerCase(),
      category = $('chef-category').value;
    const names = new Set(
      category === 'all'
        ? Object.keys(catalogue.operations)
        : catalogue.categories.find((c) => c.name === category)?.ops || [],
    );
    const matches = matchFamilies(
      families.filter((family) => family.rows.some((row) => names.has(row.op))),
      term,
    );
    $('chef-operation-count').textContent =
      `${matches.length} 个功能${matches.length > 80 ? ' · 显示前 80 个，请继续搜索' : ''}`;
    const list = $('chef-operations');
    list.replaceChildren();
    for (const family of matches.slice(0, 80)) {
      const add = (name) => {
        recipe.push({ op: name, args: defaults(catalogue.operations[name]) });
        invalidate('已添加' + operationName(name) + '，可调整参数后执行');
        renderRecipe();
        selectPane('recipe');
      };
      if (family.directions.length === 1) {
        const name = family.directions[0].op;
        list.append(
          Button({
            className: 'chef-operation',
            children: elem('strong', family.title),
            attrs: {
              'data-operation': name,
              'data-family-id': family.id,
              title: `添加${operationName(name)}`,
            },
            on: { click: () => add(name) },
          }),
        );
      } else {
        const choices = Toolbar({
          attrs: { role: 'group', 'aria-label': `${family.title}的操作方向` },
          children: family.directions.map((direction) =>
            Button({
              className: 'chef-operation',
              text: direction.label,
              attrs: {
                'data-operation': direction.op,
                title: `添加${operationName(direction.op)}`,
              },
              on: { click: () => add(direction.op) },
            }),
          ),
        });
        list.append(
          Box({
            className: 'chef-operation-family',
            attrs: { 'data-family-id': family.id },
            children: [elem('strong', family.title), choices],
          }),
        );
      }
    }
    if (!matches.length) list.append(elem('p', '没有匹配的操作，请尝试英文名称或其他分类', 'help'));
  }
  function renderRecipe() {
    const list = $('chef-recipe');
    list.replaceChildren();
    $('chef-step-count').textContent = `${recipe.length} 步`;
    if (!recipe.length) {
      list.append(
        elem('p', '从左侧添加操作，依次构建你的处理链。空处理链会原样返回输入。', 'chef-empty'),
      );
      return;
    }
    recipe.forEach((step, index) => {
      const card = elem('li', undefined, 'chef-step');
      card.classList.toggle('is-disabled', !!step.disabled);
      card.dataset.step = index;
      const heading = elem('div', undefined, 'chef-step-heading');
      heading.append(
        elem('span', String(index + 1).padStart(2, '0'), 'micro-label'),
        elem('strong', operationName(step.op)),
      );
      const actions = elem('div', undefined, 'chef-step-actions');
      for (const [action, label] of [
        ['up', '↑'],
        ['down', '↓'],
        ['toggle', step.disabled ? '启用' : '停用'],
        ['breakpoint', step.breakpoint ? '移除断点' : '断点'],
        ['delete', '×'],
      ]) {
        const b = elem('button', label, 'quiet-button');
        b.type = 'button';
        b.dataset.action = action;
        b.setAttribute(
          'aria-label',
          `${{ up: '上移', down: '下移', toggle: step.disabled ? '启用' : '停用', delete: '删除', breakpoint: '断点' }[action]}第 ${index + 1} 步`,
        );
        b.disabled =
          (action === 'up' && index === 0) || (action === 'down' && index === recipe.length - 1);
        b.onclick = () => {
          if (action === 'breakpoint') step.breakpoint = !step.breakpoint;
          else if (action === 'delete') recipe.splice(index, 1);
          else if (action === 'toggle') step.disabled = !step.disabled;
          else {
            const dest = index + (action === 'up' ? -1 : 1);
            [recipe[index], recipe[dest]] = [recipe[dest], recipe[index]];
          }
          invalidate();
          renderRecipe();
        };
        actions.append(b);
      }
      heading.append(actions);
      card.append(heading);
      const definition = catalogue.operations[step.op],
        fields = elem('div', undefined, 'chef-args'),
        args = schemas(definition);
      renderParameters(fields, definition, step, () => invalidate());
      card.append(fields);
      if (!args.length) card.append(elem('p', '无需参数', 'help'));
      const details = elem('details', undefined, 'chef-description'),
        summary = elem('summary', '操作说明');
      details.append(summary, elem('p', operationDescription(step.op, definition)));
      card.append(details);
      list.append(card);
    });
  }
  function checkedRecipe(value) {
    const list = Array.isArray(value) ? value : value?.recipe;
    if (!Array.isArray(list) || list.length > 500) throw Error('配方应包含最多 500 个操作');
    return list.map((step) => {
      if (!step || !Object.hasOwn(catalogue.operations, step.op) || !Array.isArray(step.args))
        throw Error('配方包含未知操作或无效参数');
      const args = recipeArgs(catalogue.operations[step.op], step.args);
      return {
        op: step.op,
        args,
        ...(step.disabled ? { disabled: true } : {}),
        ...(step.breakpoint ? { breakpoint: true } : {}),
      };
    });
  }
  async function run({ step = false, ignoreBreakpoints = false } = {}) {
    if (!catalogue || loadError || busy || readingFile) return;
    const runRevision = revision;
    clearMapping();
    busy = true;
    if (result?.files) fileView.clear();
    result = null;
    magicHost.hidden = true;
    magicHost.replaceChildren();
    output.hidden = false;
    magicCandidates = [];
    output.value = '';
    $('chef-output-info').textContent = '正在执行';
    controls();
    message('正在执行处理链…');
    try {
      const snapshot = structuredClone(recipe);
      if (ignoreBreakpoints) for (const op of snapshot) delete op.breakpoint;
      if (step) {
        for (const op of snapshot) delete op.breakpoint;
        const next = Math.min(snapshot.length, debugProgress + 1);
        if (next < snapshot.length) snapshot[next].breakpoint = true;
      }
      const payload = fileBytes ? fileBytes.slice().buffer : (editedBytes()?.buffer ?? input.value);
      const current = client && !client.closed ? client : createClient();
      const response = await current.bake(payload, snapshot, { preserveHtml: true });
      if (runRevision !== revision) return;
      executedRecipe = structuredClone(snapshot);
      debugProgress = response.progress;
      result = response;
      let presented = response.result;
      if (response.files) {
        await fileView.show(response);
        if (runRevision !== revision || result !== response) return;
        magicHost.hidden = false;
        output.hidden = true;
        presented = '';
      } else if (response.dish?.type === 1) {
        presented = response.dish.value;
        result.binary = !isPrintableText(presented);
      } else if (
        response.dish?.type === 6 &&
        Array.isArray(response.dish.value) &&
        snapshot[response.progress - 1]?.op === 'Magic'
      ) {
        presented = JSON.stringify(response.dish.value, null, 2);
        magicCandidates = response.dish.value;
        magicPrefix = snapshot.slice(0, response.progress - 1);
        magicSuffix = snapshot.slice(response.progress);
        magicHost.replaceChildren(
          magicResult(magicCandidates, {
            onRecipe: adoptMagic,
            isCurrent: () => runRevision === revision && result === response,
          }),
        );
        magicHost.hidden = false;
        output.hidden = true;
      } else if (
        response.dish?.type === 6 &&
        response.dish.value !== null &&
        typeof response.dish.value === 'object'
      ) {
        presented = JSON.stringify(response.dish.value, null, 2);
        magicHost.replaceChildren(structuredResult(response.dish.value));
        magicHost.hidden = false;
        output.hidden = true;
      } else if (response.dish?.type === 3 || String(response.type).toLowerCase() === 'html') {
        const step = snapshot.slice(0, response.progress).findLast((item) => !item.disabled);
        result.html = htmlPreview(
          response.dish?.type === 3 ? response.dish.value : presented,
          step?.op,
          step?.args,
        );
        presented = result.html.text;
      } else if (presented instanceof ArrayBuffer) {
        presented = readableUtf8(response.bytes);
        result.binary = presented === null;
      }
      if (result.binary) presented = hexPreview(response.bytes);
      result.text = String(presented ?? '');
      output.value = previewText(result.text);
      const size = response.files
        ? response.files.reduce((sum, file) => sum + file.size, 0)
        : response.bytes.length;
      const description = result.binary
        ? ` · 含非 UTF-8 或不可打印字节，十六进制预览前 ${Math.min(size, 256)} 字节，下载和续接保留原始字节`
        : result.text.length > previewLimit
          ? ' · 仅预览前 20 万字符'
          : '';
      $('chef-output-info').textContent =
        `${size.toLocaleString()} 字节 · ${Math.round(response.duration)} ms${description}` +
        (result.html?.note ? ' · ' + result.html.note : '');
      message(
        `${snapshot[response.progress]?.breakpoint ? '已在断点暂停' : '处理完成'} · 执行位置 ${response.progress} / ${recipe.length}`,
        false,
        'success',
      );
      selectPane('output');
      animatePresence(output.hidden ? magicHost : output, { kind: 'feedback' });
    } catch (error) {
      if (runRevision === revision) {
        if (result?.files) fileView.clear();
        result = null;
        executedRecipe = null;
        $('chef-output-info').textContent = '未得到结果';
        message(localizedError(error.message), true);
      }
    } finally {
      if (runRevision === revision) {
        busy = false;
        controls();
      }
    }
  }
  $('chef-run').onclick = () => run();
  $('chef-cancel').onclick = () => invalidate('已停止执行，可调整处理链后重试');
  const debugInfo = Box({ tag: 'p', attrs: { role: 'status' }, text: '' }),
    debugToolbar = Toolbar({
      children: [
        Button({ text: '单步执行', on: { click: () => run({ step: true }) } }),
        Button({ text: '忽略断点执行到底', on: { click: () => run({ ignoreBreakpoints: true }) } }),
        Button({
          text: 'Magic 自动识别',
          on: {
            click: () => {
              if (!catalogue) return;
              recipe.push({ op: 'Magic', args: defaults(catalogue.operations.Magic) });
              invalidate('已加入官方 Magic，请执行查看候选。');
              renderRecipe();
            },
          },
        }),
      ],
    });
  $('chef-run').parentElement.after(debugToolbar, debugInfo);
  let mappingRevision = 0;
  function clearMapping() {
    mappingRevision++;
    debugInfo.textContent = '';
    if (client?.highlightPending) {
      client.close();
      client = null;
    }
  }
  const highlights = async (direction) => {
    if (!executedRecipe || !result || busy) return;
    clearMapping();
    const request = mappingRevision;
    const unavailable = '当前配方或预览无法提供可靠的输入输出位置对应。';
    try {
      const steps = executedRecipe
        .slice(0, debugProgress)
        .filter((step) => !step.disabled && step.op !== 'Comment')
        .map(({ breakpoint, ...op }) => op);
      const byteType = (type) => ['ArrayBuffer', 'byteArray'].includes(type);
      const first = catalogue.operations[steps[0]?.op];
      const last = catalogue.operations[steps.at(-1)?.op];
      const forward = direction === 'forward';
      const source = {
        box: input,
        text: input.value,
        endings: originalLines?.endings,
        bytes: byteType(first?.inputType),
      };
      const target = { box: output, text: result.text, bytes: byteType(last?.outputType) };
      const from = forward ? source : target,
        to = forward ? target : source;
      if (inputPreview || output.hidden || result.binary || result.text.length > previewLimit)
        throw Error(unavailable);
      const start = offsetIn(from.text, from.box.selectionStart, from.bytes, false, from.endings);
      const end = offsetIn(from.text, from.box.selectionEnd, from.bytes, false, from.endings);
      if (start === null || end === null || end <= start) throw Error('请选择完整的字符。');
      const current = client && !client.closed ? client : createClient();
      const data = await current.highlight(steps, direction, [{ start, end }]);
      if (mappingRevision !== request) return;
      if (data?.pos?.length !== 1) throw Error(unavailable);
      const range = data.pos[0];
      const left = offsetIn(to.text, range.start, to.bytes, true, to.endings);
      const right = offsetIn(to.text, range.end, to.bytes, true, to.endings);
      const displayed = to.box.value;
      if (left === null || right === null || right <= left || right > displayed.length)
        throw Error(unavailable);
      selectPane(forward ? 'output' : 'input');
      to.box.focus();
      to.box.setSelectionRange(left, right);
      let firstCharacter = 1,
        lastCharacter = 0;
      for (let i = 0; i < right; i += displayed.codePointAt(i) > 0xffff ? 2 : 1) {
        if (i < left) firstCharacter++;
        lastCharacter++;
      }
      const positions =
        firstCharacter === lastCharacter ? firstCharacter : `${firstCharacter} 至 ${lastCharacter}`;
      debugInfo.textContent = `已选中${forward ? '输出' : '输入'}的第 ${positions} 个字符。`;
    } catch (e) {
      if (mappingRevision === request) debugInfo.textContent = e.message;
    }
  };
  debugToolbar.append(
    Button({ text: '输入选区对应输出', on: { click: () => highlights('forward') } }),
    Button({ text: '输出选区对应输入', on: { click: () => highlights('reverse') } }),
  );
  let magicCandidates = [],
    magicPrefix = [],
    magicSuffix = [];
  const adoptMagic = (steps) => {
    try {
      const next = checkedRecipe([...magicPrefix, ...steps, ...magicSuffix]);
      recipe = next;
      invalidate('已采用候选配方，原始输入保持不变；点击执行验证结果。');
      renderRecipe();
      selectPane('recipe');
    } catch (e) {
      message(e.message, true);
    }
  };
  const magicHost = Box();
  const fileView = resultView(magicHost);
  magicHost.hidden = true;
  output.before(magicHost);
  const inputTabs = Select({ id: 'chef-input-tabs', attrs: { 'aria-label': '处理链输入标签' } }),
    addInput = Button({ text: '新增输入' }),
    removeInput = Button({ text: '删除当前输入' });
  let activeInput = 0,
    inputNumber = 1;
  const drafts = [{ name: '输入 1', text: '', bytes: null }];
  const originalPreview = ImageInputPreview();
  $('chef-input-info').after(originalPreview.node);
  const emptyPlaceholder = input.placeholder;
  const editFull = Button({ text: '编辑完整文本', hidden: true });
  $('chef-input-info').after(editFull);
  function resetEditor(lines = null) {
    originalLines = lines;
    handledInsert = null;
    inputPreview = '';
    inputLabel = '';
    input.readOnly = false;
    input.placeholder = emptyPlaceholder;
    editFull.hidden = true;
  }
  function showBytes(bytes, label, expand = false) {
    resetEditor();
    fileBytes = bytes;
    inputLabel = label;
    const text = readableUtf8(bytes);
    const info = $('chef-input-info');
    info.textContent = `${label} · ${bytes.length.toLocaleString()} 原始字节`;
    if (text === null) {
      // A binary preview is never an editable or executable text draft.
      inputPreview = 'binary';
      input.value = '';
      input.placeholder = hexPreview(bytes);
      info.textContent += ` · 十六进制预览前 ${Math.min(bytes.length, 256)} 字节，输入新文字将替换全部原始字节`;
    } else if (!expand && bytes.length > 1024 * 1024) {
      inputPreview = 'partial';
      input.value = previewText(text);
      input.readOnly = true;
      editFull.hidden = false;
      info.textContent += ' · 只读预览前 20 万字符，执行时使用完整内容';
    } else {
      input.value = text;
      // One marker per displayed newline. A standalone CR followed later by a
      // newly inserted LF must remain two editable lines. readableUtf8 excludes
      // NUL, so it can mark a single CRLF in this private list of endings.
      if (text.includes('\r'))
        originalLines = {
          text: input.value,
          endings: text.replaceAll('\r\n', '\0').replace(/[^\0\r\n]+/g, ''),
          size: bytes.length,
          undo: [],
          redo: [],
        };
      info.textContent += ' · UTF-8 全文';
    }
  }
  editFull.onclick = () => {
    if (fileBytes && inputPreview === 'partial') {
      showBytes(fileBytes, inputLabel, true);
      input.focus();
    }
  };
  function showOriginal(file) {
    drafts[activeInput].original = file;
    originalPreview.show(file);
  }
  const refreshInputs = () => {
    originalPreview.show(drafts[activeInput].original);
    inputTabs.replaceChildren(...drafts.map((d, i) => uiOption(d.name, String(i))));
    inputTabs.value = String(activeInput);
  };
  // Reassemble the original line endings only for execution. The ordinary
  // text path remains in effect when the last original CR was removed.
  function editedBytes() {
    if (!originalLines || !/[\r\0]/.test(originalLines.endings)) return null;
    const { text, endings } = originalLines;
    let index = 0;
    return utf8.encode(
      text.replace(/\n/g, () => {
        const end = endings[index++];
        return end === '\0' ? '\r\n' : end;
      }),
    );
  }
  const saveInput = () => {
    Object.assign(drafts[activeInput], {
      text: fileBytes ? '' : input.value,
      bytes: fileBytes,
      endings: fileBytes ? null : originalLines?.endings,
      size: originalLines?.size,
      label: inputLabel,
      expand: !inputPreview,
    });
  };
  const activateInput = (index) => {
    activeInput = index;
    fileRevision++;
    readingFile = false;
    const draft = drafts[index];
    if (draft.bytes) showBytes(draft.bytes, draft.label, draft.expand);
    else {
      const { text, endings, size } = draft;
      resetEditor(endings ? { text, endings, size, undo: [], redo: [] } : null);
      fileBytes = null;
      input.value = text;
      $('chef-input-info').textContent = (size ?? utf8.encode(text).length) + ' 字节 / UTF-8';
    }
    $('chef-file').value = '';
    invalidate();
    refreshInputs();
  };
  const switchInput = (index) => {
    saveInput();
    activateInput(index);
  };
  inputTabs.onchange = () => switchInput(Number(inputTabs.value));
  addInput.onclick = () => {
    if (drafts.length >= 32) {
      message('最多 32 个输入标签', true);
      return;
    }
    drafts.push({ name: '输入 ' + ++inputNumber, text: '', bytes: null });
    switchInput(drafts.length - 1);
  };
  removeInput.onclick = () => {
    if (drafts.length === 1) return;
    drafts.splice(activeInput, 1);
    activateInput(Math.min(activeInput, drafts.length - 1));
  };
  refreshInputs();
  input.before(Toolbar({ children: [inputTabs, addInput, removeInput] }));
  const leave = ({ detail }) => {
    if (detail?.name !== 'cyberchef') {
      copyRevision++;
      if (readingFile) {
        fileRevision++;
        readingFile = false;
        $('chef-file').value = '';
        $('chef-input-info').textContent = '文件读取已取消';
      }
      if (busy || !result) invalidate();
      else {
        clearMapping();
        importRevision++;
      }
      releaseCyberChef(client);
      client = null;
    }
  };
  document.addEventListener('arg:panelchange', leave);
  onDisconnect(stage, () => {
    client?.close();
    if (result?.files) fileView.clear();
    window.removeEventListener('storage', refreshSaved);
    document.removeEventListener('arg:panelchange', leave);
  });
  $('chef-clear-recipe').onclick = () => {
    recipe = [];
    invalidate();
    renderRecipe();
  };
  $('chef-search').oninput = () => catalogue && renderOperations();
  $('chef-category').onchange = () => catalogue && renderOperations();
  // An IME replaces its preview repeatedly, but Undo restores the selection
  // from before composition. Share that projection only until compositionend.
  input.addEventListener('compositionstart', () => {
    if (!originalLines) return;
    const { text, endings, size } = originalLines;
    originalLines.composition = {
      text,
      endings,
      size,
      selection: { start: input.selectionStart, end: input.selectionEnd },
    };
  });
  input.addEventListener('compositionend', () => {
    if (!originalLines?.composition) return;
    const { edit } = originalLines.composition;
    originalLines.composition = null;
    if (edit !== undefined) rememberLineEdit(originalLines, edit);
  });
  input.onbeforeinput = (event) => {
    handledInsert = null;
    if (
      event.isTrusted &&
      !event.isComposing &&
      event.inputType === 'insertText' &&
      event.data?.includes('\n')
    ) {
      const batch = {};
      handledInsert = batch;
      setTimeout(() => {
        if (handledInsert === batch) handledInsert = null;
      }, 0);
    }
    if (originalLines)
      originalLines.selection = {
        start: input.selectionStart,
        end: input.selectionEnd,
      };
  };
  input.oninput = (event) => {
    if (input.readOnly) return;
    // Chromium can emit one input event per line/fragment, all with the same
    // final value for one beforeinput. Invalidate synchronously on the first.
    const batch =
      event.isTrusted && !event.isComposing && event.inputType === 'insertText' && handledInsert;
    if (
      batch &&
      batch.text === input.value &&
      batch.start === input.selectionStart &&
      batch.end === input.selectionEnd
    )
      return;
    fileRevision++;
    readingFile = false;
    if (originalLines) editLineEndings(originalLines, input, event.inputType);
    resetEditor(originalLines);
    if (batch)
      handledInsert = Object.assign(batch, {
        text: input.value,
        start: input.selectionStart,
        end: input.selectionEnd,
      });
    if (originalLines) inputLabel = '编辑稿';
    fileBytes = null;
    showOriginal(null);
    $('chef-input-info').textContent =
      `${originalLines?.size ?? utf8.encode(input.value).length} 字节 / UTF-8`;
    $('chef-file').value = '';
    invalidate();
  };
  bindRunShortcut(input, $('chef-run'));
  $('chef-file').onchange = async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    invalidate('正在读取文件…');
    const current = ++fileRevision;
    resetEditor();
    fileBytes = null;
    showOriginal(null);
    input.value = '';
    $('chef-input-info').textContent = '正在读取新文件…';
    readingFile = true;
    controls();
    try {
      if (file.size > 32 * 1024 * 1024) throw Error('输入文件超过 32 MB');
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (current !== fileRevision) return;
      showBytes(bytes, file.name);
      showOriginal(file);
      message('文件已载入，执行时使用原始字节');
    } catch (error) {
      if (current === fileRevision) {
        fileBytes = null;
        showOriginal(null);
        input.value = '';
        $('chef-input-info').textContent = '文件未载入';
        message(localizedError(error.message), true);
      }
    } finally {
      if (current === fileRevision) {
        readingFile = false;
        controls();
      }
    }
  };
  $('chef-clear-input').onclick = () => {
    fileRevision++;
    readingFile = false;
    resetEditor();
    fileBytes = null;
    showOriginal(null);
    input.value = '';
    $('chef-file').value = '';
    $('chef-input-info').textContent = '0 字节';
    invalidate();
  };
  $('chef-copy').onclick = async () => {
    const current = result;
    if (!current || current.files) return;
    const request = ++copyRevision;
    const canReport = () => request === copyRevision && current === result && recording.visible();
    try {
      await navigator.clipboard.writeText(current.text);
      if (canReport()) message(current.binary ? '已复制十六进制预览' : '结果已复制');
    } catch {
      if (canReport()) message('无法访问剪贴板，请选中结果手动复制', true);
    }
  };
  $('chef-download').onclick = () =>
    result &&
    !result.files &&
    download(
      result.bytes,
      result.dish?.type === 7
        ? result.dish.value.name
        : result.dish?.type === 6
          ? 'cyberchef-output.json'
          : 'cyberchef-output.bin',
      result.dish?.type === 6 ? 'application/json' : 'application/octet-stream',
    );
  $('chef-to-input').onclick = () => {
    if (!result || result.files) return;
    showBytes(result.bytes.slice(), '上一步结果');
    showOriginal(null);
    $('chef-file').value = '';
    invalidate();
    selectPane('input');
  };
  const recipeStorageKey = 'arg.cyberchef.recipes.v1';
  function saved() {
    try {
      const list = JSON.parse(localStorage.getItem(recipeStorageKey) || '[]');
      return Array.isArray(list)
        ? list.filter((item) => item && typeof item.name === 'string' && Array.isArray(item.recipe))
        : [];
    } catch {
      return [];
    }
  }
  function renderSaved() {
    const select = $('chef-saved');
    const selected = select.selectedOptions[0]?.dataset.recipeName;
    select.replaceChildren(uiOption('选择已保存配方…', ''));
    saved().forEach((item, i) => {
      const option = uiOption(item.name, String(i));
      option.dataset.recipeName = item.name;
      select.append(option);
      if (selected === item.name) option.selected = true;
    });
  }
  function refreshSaved(event) {
    if (event.key === recipeStorageKey || event.key === null) renderSaved();
  }
  window.addEventListener('storage', refreshSaved);
  $('chef-save').onclick = () => {
    const name = $('chef-save-name').value.trim();
    if (!name) {
      message('请先填写配方名称', true);
      return;
    }
    try {
      const list = saved().filter((item) => item.name !== name);
      list.push({ name, recipe: structuredClone(recipe) });
      localStorage.setItem(recipeStorageKey, JSON.stringify(list));
      renderSaved();
      message('配方已保存在本机浏览器');
    } catch {
      message('浏览器无法保存配方，请导出 JSON 文件', true);
    }
  };
  $('chef-load').onclick = () => {
    try {
      const name = $('chef-saved').selectedOptions[0]?.dataset.recipeName;
      const item = saved().find((row) => row.name === name);
      if (!item) {
        renderSaved();
        throw Error('请先选择配方');
      }
      recipe = checkedRecipe(item.recipe);
      invalidate('配方已载入，点击执行');
      renderRecipe();
      selectPane('recipe');
    } catch (error) {
      message(localizedError(error.message), true);
    }
  };
  $('chef-export-recipe').onclick = () =>
    download(JSON.stringify(recipe, null, 2), 'cyberchef-recipe.json', 'application/json');
  $('chef-import-recipe').onchange = async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    const request = ++importRevision;
    try {
      if (file.size > 1024 * 1024) throw Error('配方文件超过 1 MB');
      const text = await file.text();
      if (request !== importRevision) return;
      const imported = checkedRecipe(JSON.parse(text));
      recipe = imported;
      invalidate('配方已导入，点击执行');
      renderRecipe();
      selectPane('recipe');
    } catch (error) {
      if (request === importRevision) message('导入失败：' + error.message, true);
    } finally {
      if (event.target.files[0] === file) event.target.value = '';
    }
  };
  async function load() {
    if (loading) return loading;
    if (catalogue && !loadError) return;
    loading = (async () => {
      loadError = '';
      message('正在准备 CyberChef 运算引擎…');
      try {
        // A Worker failure does not invalidate the editor's operation data.
        // Retry just the engine and keep the palette and edited steps intact.
        if (!catalogue) {
          const data = await getCatalogue();
          families = operationFamilies(classifyCatalogue(data), await loadRegistry());
          catalogue = data;
          $('chef-category').replaceChildren(uiOption('全部操作', 'all'));
          for (const category of catalogue.categories)
            $('chef-category').append(
              uiOption(categories[category.name] || category.name, category.name),
            );
          $('chef-category').value = 'Favourites';
          renderOperations();
          renderSaved();
          renderRecipe();
        }
        await createClient().ready;
        stage.dataset.ready = 'true';
        controls();
        message('已就绪 · 选择操作并输入内容后执行');
      } catch (error) {
        loadError = '加载失败：' + error.message;
        controls();
        message(loadError, true);
      } finally {
        loading = null;
      }
    })();
    return loading;
  }
  $('cyberchef-retry').onclick = () => {
    client?.close();
    client = null;
    if (pendingSeed?.current()) pendingSeed.retry();
    else if (loadError || !catalogue) load();
    else run();
  };
  // A link seeds the recipe only on first entry. Its edited steps belong to
  // this workbench, never to history, preferences or the URL. Returning to the
  // current draft must also keep its completed output and selection intact.
  let activeVisit, activeSlot, pendingSeed;
  const routeRecipes = new Map();
  function selectVisit(visit, carry) {
    if (activeVisit && !pendingSeed)
      routeRecipes.set(activeVisit, {
        slot: activeSlot,
        steps: carry ? structuredClone(recipe) : recipe,
      });
    pendingSeed = null;
    activeVisit = visit;
    routeRecipes.delete(visit);
    // A new branch discards forward entries, not the oldest draft. A
    // replaceState keeps its navigation key but can request a different seed.
    const nav = window.navigation;
    activeSlot = nav?.currentEntry?.key;
    if (activeSlot) {
      const live = new Set(nav.entries().map((entry) => entry.key));
      live.delete(activeSlot);
      for (const [id, draft] of routeRecipes) if (!live.has(draft.slot)) routeRecipes.delete(id);
    } else {
      // Older browsers do not expose individual history slots. Leave room
      // for replaced branches even if the visible history is very short.
      while (routeRecipes.size > Math.max(100, history.length))
        routeRecipes.delete(routeRecipes.keys().next().value);
    }
  }
  async function openRecipe(steps, payload, options = {}) {
    const { isCurrent, navigate = true, recipeVisit } = options;
    const request = ++openRevision,
      editRevision = revision,
      originRoute = location.hash;
    const current = () =>
      request === openRevision &&
      revision === editRevision &&
      (isCurrent ? isCurrent() : location.hash === originRoute);
    if (!current()) return false;
    if (recipeVisit && activeVisit === recipeVisit && !pendingSeed) return true;
    const previous = routeRecipes.get(recipeVisit)?.steps;
    // The visible editor belongs to this visit immediately. If the user edits
    // before the Worker starts, Back must restore that draft, not seed it again.
    if (recipeVisit && !previous) {
      selectVisit(recipeVisit, steps === undefined || !!loading || !catalogue || !!loadError);
      if (steps === undefined) return true;
      pendingSeed = { current, retry: () => openRecipe(steps, payload, options) };
    }
    // A cached catalogue makes the palette usable before the Worker is ready.
    // Only new recipes must join the full load; history already owns its steps.
    if (!previous) await load();
    if (!current()) return false;
    // load() already presents a retry in this editor. An external caller
    // still needs its own failure message because the editor is not visible.
    if (!catalogue || loadError) {
      if (recipeVisit) return false;
      throw Error('处理链尚未就绪，请重试。');
    }
    const next = previous ?? checkedRecipe(steps);
    if (!recipeVisit || previous) selectVisit(recipeVisit, false);
    recipe = next;
    invalidate(previous ? '已恢复此入口的处理链。' : '已从工具页带入操作，可继续添加步骤。');
    if (payload !== undefined) {
      fileRevision++;
      readingFile = false;
      showOriginal(null);
      showBytes(
        typeof payload === 'string'
          ? new TextEncoder().encode(payload)
          : new Uint8Array(payload).slice(),
        '来自工具页',
      );
      $('chef-file').value = '';
    }
    renderRecipe();
    controls();
    selectPane('recipe');
    if (navigate) location.hash = 'cyberchef';
    return true;
  }
  controls();
  return { load, openRecipe };
}
