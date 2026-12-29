// One controller, one active run. Drafts, results and engine resources stay
// with that controller. Route ownership remains in capabilities/task-lifecycle.
export function createResultSession({ reset, setBusy, onError, visible }) {
  let revision = 0,
    visit = 0,
    pending = null,
    disposed = false;

  function invalidate(message = '') {
    const previous = pending,
      next = ++revision;
    pending = null;
    // Revoke the old token before abort handlers or rejected promises can run.
    reset(message);
    setBusy(false);
    previous?.abort();
    return next;
  }
  function leave(reason) {
    visit++;
    if (pending || reason === 'task-change') invalidate();
  }
  // Copy/download feedback belongs to the click that started it. Even a
  // completed result retained across visits cannot revive a past request.
  function action() {
    const page = visit,
      version = revision;
    return () => !disposed && version === revision && page === visit && visible();
  }
  async function run(work) {
    if (disposed || !visible()) return;
    const version = invalidate();
    // Abort listeners may have started a newer run synchronously.
    if (disposed || version !== revision || !visible()) return;
    const controller = new AbortController();
    pending = controller;
    setBusy(true);
    const isCurrent = () => !disposed && version === revision && visible();
    const isRunning = () => pending === controller && isCurrent();
    try {
      await work({ signal: controller.signal, isCurrent, isRunning });
    } catch (error) {
      if (!isRunning()) return;
      const failed = invalidate();
      if (failed === revision && !disposed && visible())
        onError(typeof error?.message === 'string' ? error : Error(String(error)));
    } finally {
      if (pending === controller) {
        pending = null;
        setBusy(false);
      }
    }
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    invalidate();
  }
  return { run, invalidate, leave, action, dispose };
}
