// Dependency-light entry: its initial status is already in the HTML, before
// React/Animate UI and the application graph can arrive. Tool UI stays in app.js.
const startup = document.getElementById('app-startup');
const message = document.getElementById('startup-message');
const retry = document.getElementById('startup-retry');
if (!retry.dataset.retryBound) {
  retry.form.removeAttribute('target');
  retry.textContent = '重新加载';
  retry.form.addEventListener('submit', (event) => {
    event.preventDefault();
    location.reload();
  });
}

try {
  // A failed request can still leave an empty CSSStyleSheet on the link.
  // Only ui-theme.css defines this required token before workspace styles load.
  if (!getComputedStyle(document.documentElement).getPropertyValue('--bg').trim())
    throw Error('基础样式载入失败');
  // Present the loader before introducing workspace CSS, web fonts or the app graph.
  if (!document.hidden)
    await new Promise((resolve) => {
      const finish = () => {
        cancelAnimationFrame(frame);
        document.removeEventListener('visibilitychange', visibility);
        resolve();
      };
      const visibility = () => {
        if (document.hidden) finish();
      };
      document.addEventListener('visibilitychange', visibility);
      const frame = requestAnimationFrame(() => setTimeout(finish, 0));
    });
  const template = document.getElementById('workspace-styles');
  const styles = Promise.all(
    [...template.content.querySelectorAll('link[rel=stylesheet]')].map(
      (link) =>
        new Promise((resolve, reject) => {
          link.addEventListener('load', resolve, { once: true });
          link.addEventListener('error', () => reject(Error('界面样式载入失败')), { once: true });
        }),
    ),
  );
  document.head.append(template.content);
  template.remove();
  const application = import('./app.js');
  const initialHash = location.hash;
  const [path, query] = initialHash.slice(1).split('?');
  const params = new URLSearchParams(query);
  if ((path === 'analysis' || params.has('task')) && !navigator.connection?.saveData) {
    // Only the selected direct link competes with app startup. Resolve real aliases
    // and variants; a later route change or a failed bootstrap abandons unused work.
    void (async () => {
      let start, stop;
      if (path === 'analysis') {
        const [{ analysisAccess, ANALYSIS_CAPABILITY }, engine] = await Promise.all([
          import('./capabilities/analysis-access.js'),
          import('./cyberchef-client.js'),
        ]);
        if (
          !analysisAccess.unlocked() ||
          (params.has('task') && params.get('task') !== ANALYSIS_CAPABILITY)
        )
          return;
        start = engine.prepareCyberChef;
        stop = engine.cancelCyberChefPreparation;
      } else {
        const [routes, preparation] = await Promise.all([
          import('./capabilities/registry.js'),
          import('./page-preparation.js'),
        ]);
        const registry = await routes.loadRegistry();
        const { entry } = routes.resolveCapability(
          registry,
          params.get('task'),
          params.get('op'),
          params.get('dir'),
          params.get('view'),
        );
        if (!entry || entry.listed === false || entry.route !== path) return;
        // The router may restore a different remembered variant on an ambiguous topic.
        if (
          entry.variants?.length > 1 &&
          entry.id === params.get('task') &&
          !params.has('view') &&
          !params.has('op')
        )
          return;
        start = () => preparation.preparePage(entry.open.panel, entry, path.split('/')[1]);
        stop = preparation.clearPagePreparation;
      }
      if (
        location.hash !== initialHash ||
        !startup.isConnected ||
        startup.dataset.state === 'error'
      )
        return;
      start();
      window.addEventListener('hashchange', stop, { once: true });
      document.addEventListener(
        'arg:startupcomplete',
        () => {
          window.removeEventListener('hashchange', stop);
          if (document.documentElement.dataset.startupState !== 'ready') stop();
        },
        { once: true },
      );
    })().catch(() => {});
  }
  await Promise.all([application.then((app) => app.startupReady), styles]);
  const { prepareInitialPresence, animatePresence } = await import('./ui/index.js');
  const layout = document.querySelector('.layout[data-startup-inert]');
  if (layout) layout.dataset.startupVisible = 'true';
  await prepareInitialPresence();
  // A ready document must have its selected real workspace, not just an empty
  // shell or a settled import. Do not wait for unrelated tools or remote services.
  for (const node of document.querySelectorAll('[data-startup-inert]')) {
    node.inert = false;
    delete node.dataset.startupInert;
  }
  if (layout) delete layout.dataset.startupVisible;
  startup.remove();
  const panel = document.querySelector('.panel:not([hidden])');
  if (panel) animatePresence(panel);
  document.documentElement.dataset.startupState = 'ready';
  performance.mark('arg:startup-ready');
} catch {
  startup.hidden = false;
  startup.dataset.state = 'error';
  startup.setAttribute('aria-busy', 'false');
  startup.setAttribute('role', 'alert');
  message.textContent = '工具箱未能加载，请检查网络后重试。';
  retry.hidden = false;
  document.documentElement.dataset.startupState = 'error';
}
document.dispatchEvent(new Event('arg:startupcomplete'));
