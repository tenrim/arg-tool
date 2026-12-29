// Runs before the module entry is requested, so an entry download failure can
// be reported even when startup.js never executes. No UI runtime is required.
(() => {
  const startup = document.getElementById('app-startup');
  try {
    const saved = JSON.parse(localStorage.getItem('arg.ui.preferences.v1'));
    // Resolve before the first frame, even if the workspace fails to load.
    const root = document.documentElement;
    if (typeof saved?.theme === 'string') root.dataset.uiTheme = saved.theme;
    if (
      saved?.colorMode === 'light' ||
      (saved?.colorMode === 'system' && window.matchMedia('(prefers-color-scheme: light)').matches)
    )
      root.dataset.uiMode = 'light';
    if (saved?.theme === 'tide' ? saved.tideScanlines !== true : saved?.scanlines === false)
      root.dataset.uiScanlines = 'false';
    if (saved?.theme || root.dataset.uiMode) {
      const background = getComputedStyle(root).getPropertyValue('--bg').trim();
      if (background) document.querySelector('meta[name="theme-color"]').content = background;
    }
    if (saved?.motion === 'reduce') document.documentElement.dataset.uiMotion = 'reduce';
  } catch {
    // Storage access is optional; the stylesheet still respects the system setting.
  }
  startup.setAttribute('aria-busy', 'true');
  document.getElementById('startup-message').textContent = '正在准备工具…';
  startup.dataset.animate = 'true';
  const prepare = () => {
    const retry = document.getElementById('startup-retry');
    if (!retry || retry.dataset.retryBound) return;
    retry.dataset.retryBound = 'true';
    retry.form.removeAttribute('target');
    retry.textContent = '重新加载';
    retry.form.addEventListener('submit', (event) => {
      event.preventDefault();
      location.reload();
    });
  };
  function failed(event) {
    if (event.target?.id !== 'startup-entry') return;
    const show = () => {
      prepare();
      const startup = document.getElementById('app-startup');
      if (!startup) return;
      startup.dataset.state = 'error';
      startup.setAttribute('role', 'alert');
      startup.setAttribute('aria-busy', 'false');
      document.getElementById('startup-message').textContent = '工具箱未能加载，请检查网络后重试。';
      document.documentElement.dataset.startupState = 'error';
    };
    if (document.readyState === 'loading')
      document.addEventListener('DOMContentLoaded', show, { once: true });
    else show();
  }
  window.addEventListener('error', failed, true);
  prepare();
  document.addEventListener(
    'arg:startupcomplete',
    () => window.removeEventListener('error', failed, true),
    { once: true },
  );
})();
