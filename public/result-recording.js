import { Toolbar, onDisconnect } from './ui/index.js';
import { notebookActions } from './handoff/button.js';
import { createResultSession } from './result-session.js';

// Controllers publish their real result, never a reconstruction of its DOM
// preview. A lazy serializer runs only after the player chooses a destination.
export function resultRecording({
  id,
  anchor,
  panel = null,
  source = 'text',
  inline = false,
  onLeave = () => {},
  onNativeLeave,
}) {
  let lease = null,
    disposed = false;
  const actions = notebookActions({ id, source, snapshot: () => (visible() ? lease : null) });
  const toolbar = inline
    ? null
    : Toolbar({ className: 'result-recording', children: actions.buttons });
  // A toolbar beside a card in SplitView becomes an unintended grid column.
  // Keep the real actions inside their owning card or existing action row.
  const actionBar = anchor.closest('[data-ui=toolbar]');
  if (inline) anchor.before(...actions.buttons);
  else if (actionBar) {
    actionBar.dataset.variant = 'result-actions';
    actionBar.append(toolbar);
  } else if (anchor.matches('[data-ui=card]')) anchor.append(toolbar);
  else anchor.after(toolbar);
  // Lazy forms are built detached and QR/audio sections move as real nodes.
  // Resolve ownership where the toolbar lives now, never its former shell.
  const node = toolbar || actions.buttons[0];
  const owner = () => panel || node.closest('.panel');
  const visible = () => !disposed && node.isConnected && !owner()?.hidden;
  const clear = () => {
    lease = null;
    actions.setEnabled(false);
  };
  const publish = (value) => {
    if (disposed || owner()?.hidden) return;
    if (value == null) {
      clear();
      return;
    }
    lease = {
      get value() {
        return typeof value === 'function' ? value() : value;
      },
    };
    actions.setEnabled(true);
  };
  let active = !owner()?.hidden;
  let lastTask;
  function selectTask(id) {
    if (lastTask !== undefined && lastTask !== id) {
      clear();
      onLeave('task-change');
    }
    lastTask = id;
  }
  const leave = ({ detail }) => {
    const panel = owner();
    if (!panel) return;
    if (detail?.name === panel.id.replace(/^panel-/, '')) {
      active = true;
      selectTask(detail.taskId ?? detail.capabilityId ?? null);
    } else if (active) {
      active = false;
      actions.invalidateRequests();
      onLeave('panel-leave');
    }
  };
  const task = ({ detail }) => {
    if (!detail?.panel || detail.panel !== owner()?.id?.replace(/^panel-/, '')) return;
    if (detail.reason === 'leave') {
      actions.invalidateRequests();
      onNativeLeave?.();
      return;
    }
    active = true;
    if (detail.id != null) selectTask(detail.id);
    else {
      lastTask = null;
      clear();
      onLeave('task-change');
    }
  };
  document.addEventListener('arg:panelchange', leave);
  document.addEventListener('arg:nativetaskchange', task);
  onDisconnect(node, () => {
    disposed = true;
    clear();
    document.removeEventListener('arg:panelchange', leave);
    document.removeEventListener('arg:nativetaskchange', task);
  });
  return { publish, clear, buttons: actions.buttons, toolbar, visible };
}

// For controllers whose completed results survive a panel visit. A native
// leave can arrive before the panel event, including for the same panel.
export function bindResultSession({ reset, setBusy, onError, onLeave, ...options }) {
  const recording = resultRecording({
    ...options,
    onNativeLeave: () => session.leave('panel-leave'),
    onLeave(reason) {
      session.leave(reason);
      onLeave?.(reason);
    },
  });
  const session = createResultSession({
    visible: recording.visible,
    setBusy,
    onError,
    reset(message) {
      recording.clear();
      reset(message);
    },
  });
  onDisconnect(recording.toolbar || recording.buttons[0], session.dispose);
  return { recording, session };
}

export function canvasRecord(canvas, name = '结果.png') {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve({ files: [new File([blob], name, { type: 'image/png' })] })
          : reject(Error('无法生成图片，请缩小结果后重试。')),
      'image/png',
    ),
  );
}
