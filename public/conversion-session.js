import { normalizeInputSource } from './capabilities/input-session.js';
import { bindResultSession } from './result-recording.js';
import { setState, setTextareaValue, updateStatus } from './ui/index.js';

// Shared by the native text conversion workbenches. Each invocation belongs
// to its existing controller, including its original editor and result model.
export function createConversionSession(
  view,
  {
    id,
    source = 'text',
    inline = false,
    options = () => ({}),
    canRun = () => true,
    execute,
    render,
    save,
    copy,
    onInvalidate = () => {},
    failure = (error) => error?.message || String(error),
    runningText,
    successText,
  },
) {
  let result = null,
    busy = false,
    original = null,
    adopting = false,
    composing = false,
    lastEdit = null,
    copyRevision = 0;
  const getInput = () =>
    original?.display === view.input.value ? original.text : view.input.value;
  function refreshRunState() {
    view.run.disabled = busy || !canRun();
  }
  function setBusy(value) {
    busy = value;
    setState(view.run, { busy });
    refreshRunState();
    view.stop.disabled = !busy;
    view.use.disabled = view.copy.disabled = view.save.disabled = !result;
  }
  const { recording, session } = bindResultSession({
    id,
    source,
    anchor: view.use,
    inline,
    setBusy,
    reset(message) {
      lastEdit = null;
      result = null;
      setTextareaValue(view.output, '', { feedback: false });
      view.details.replaceChildren();
      onInvalidate();
      if (composing || view.validateInput(getInput())) updateStatus(view.status, message);
    },
    onError: (error) => updateStatus(view.status, failure(error), 'error'),
  });
  const { invalidate } = session;
  async function run() {
    if (composing || !canRun()) return refreshRunState();
    return session.run(async ({ signal, isRunning }) => {
      const input = getInput();
      if (!view.validateInput(input)) return;
      updateStatus(view.status, runningText);
      const config = options();
      const value = await execute(input, config, {
        signal,
        isRunning,
        invalidate,
        onProgress: (text) => {
          if (isRunning()) updateStatus(view.status, text);
        },
      });
      if (!isRunning()) return;
      setTextareaValue(view.output, value.output ?? '');
      render?.(value, config, input);
      if (!isRunning()) return;
      result = value;
      recording.publish(value.value ?? { text: value.output });
      updateStatus(view.status, value.status || successText, 'success');
    });
  }

  // The textarea normalizes CR and CRLF. Keep the engine text until an edit,
  // and notify dependent controls through the same input event as typing.
  function adopt(text) {
    text = String(text ?? '');
    setTextareaValue(view.input, text);
    original = { text, display: view.input.value };
    adopting = true;
    try {
      view.input.dispatchEvent(new Event('input', { bubbles: true }));
    } finally {
      adopting = false;
    }
  }
  function adoptInput(value) {
    if (typeof value !== 'string' && value?.kind !== 'text') return false;
    const input = normalizeInputSource(value);
    if (input?.kind !== 'text' || input.source !== 'text') return false;
    if (input.text !== getInput()) adopt(input.text);
    return true;
  }
  view.input.addEventListener('compositionstart', () => {
    composing = true;
  });
  view.input.addEventListener('compositionend', () => {
    composing = false;
    view.validateInput(getInput());
  });
  // Chromium may emit one input per line for a single insertion, all with
  // the final value. Invalidate synchronously, once per distinct edit. Never
  // coalesce a new beforeinput, a programmatic adoption or a new run.
  view.input.addEventListener('beforeinput', () => {
    lastEdit = null;
  });
  view.input.addEventListener('input', (event) => {
    if (!adopting) original = null;
    const edit = event.isTrusted ? view.input.value : null;
    if (edit !== null && lastEdit === edit) return;
    invalidate();
    lastEdit = edit;
  });
  // Invalidate before dependent previews; replaying navigation is not editing.
  const parametersChanged = ({ detail }) => {
    if (detail?.uiSource !== 'navigation' || !detail.unchanged) invalidate();
  };
  view.parameters.addEventListener('input', parametersChanged, { capture: true });
  view.parameters.addEventListener('change', parametersChanged, { capture: true });
  view.run.onclick = run;
  view.stop.onclick = () => invalidate('已停止');
  view.use.onclick = () => {
    if (typeof result?.output === 'string') adopt(result.output);
  };
  view.copy.onclick = async () => {
    if (!result) return;
    // Downloads are independent. Only a newer copy supersedes this click
    // while the same completed result remains active.
    const current = session.action(),
      request = ++copyRevision;
    const live = () => request === copyRevision && current();
    try {
      const copied = await copy(result.output, live);
      if (copied !== false && live()) updateStatus(view.status, '已复制', 'success');
    } catch (error) {
      if (live()) updateStatus(view.status, error?.message || String(error), 'error');
    }
  };
  view.save.onclick = async () => {
    if (!result) return;
    const live = session.action();
    try {
      await save(result);
    } catch (error) {
      if (live()) updateStatus(view.status, error?.message || String(error), 'error');
    }
  };
  setBusy(false);
  return {
    run,
    refreshRunState,
    invalidate,
    adopt,
    getInput,
    getInputModel: () => ({ kind: 'text', source: 'text', text: getInput() }),
    adoptInput,
    getResult: () => result,
  };
}
