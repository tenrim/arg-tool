import { create, children, onDisconnect } from './core.js';
import { Link } from './controls.js';
import { Button, IconButton } from './controls.js';
import { Icon } from './icons.js';

export const Box = (options) => create('box', options?.tag || 'div', options);
export function Card(options = {}) {
  const node = create('card', options.tag || 'section', options);
  if (!options.className) node.classList.add('surface');
  if (options.title) node.prepend(create('card-title', 'h2', { text: options.title }));
  if (options.actions) node.append(Toolbar({ children: options.actions }));
  return node;
}
export function ToolPanel(options = {}) {
  const node = create('tool-panel', 'section', options);
  // Page roots contain sticky navigation and must never become transformed
  // containing blocks during an otherwise decorative route transition.
  node.dataset.motion = 'fade';
  children(node, [options.header, options.body, options.footer]);
  return node;
}
export function ToolHeader(options = {}) {
  const node = create('tool-header', 'div', options);
  if (options.title) {
    const copy = Box({ className: 'heading-copy' });
    if (options.eyebrow)
      copy.append(create('eyebrow', 'p', { className: 'eyebrow', text: options.eyebrow }));
    copy.append(create('heading', 'h1', { text: options.title }));
    node.append(copy);
  }
  if (options.actions)
    node.append(Toolbar({ className: 'heading-actions', children: options.actions }));
  return node;
}
export const Toolbar = (options) => create('toolbar', options?.tag || 'div', options);
const floatingActionHosts = new WeakMap();
function keepFocusVisible(host) {
  const doc = host.ownerDocument,
    root = doc.documentElement,
    view = doc.defaultView;
  let frame;
  const measure = () => {
    const clearance = Math.ceil(view.innerHeight - host.getBoundingClientRect().top);
    root.style.setProperty('--ui-floating-clearance', Math.max(0, clearance) + 'px');
  };
  const observer = new ResizeObserver(measure);
  observer.observe(host);
  const onKey = (event) => {
    if (event.key !== 'Tab' || event.defaultPrevented) return;
    view.cancelAnimationFrame(frame);
    frame = view.requestAnimationFrame(() => {
      const target = doc.activeElement;
      if (!target?.closest('main') || target.closest('dialog') || !target.matches(':focus-visible'))
        return;
      const rect = target.getBoundingClientRect(),
        bar = host.getBoundingClientRect();
      if (!bar.height || rect.left >= bar.right || rect.right <= bar.left) return;
      const top = doc.querySelector('.chronicle-header')?.getBoundingClientRect().bottom || 0;
      const overlap = Math.min(rect.bottom - bar.top + 8, rect.top - top - 8);
      if (overlap > 0) view.scrollBy({ top: Math.ceil(overlap), behavior: 'instant' });
    });
  };
  doc.addEventListener('keydown', onKey);
  onDisconnect(host, () => {
    observer.disconnect();
    view.cancelAnimationFrame(frame);
    doc.removeEventListener('keydown', onKey);
    root.style.removeProperty('--ui-floating-clearance');
  });
}
// Global shortcuts share one fixed stack so independently mounted features
// cannot cover each other's controls. Keep the original live button nodes.
export function mountFloatingAction(button, { primary = false } = {}) {
  const doc = button.ownerDocument;
  let host = floatingActionHosts.get(doc);
  if (!host?.isConnected) {
    host = create('floating-actions', 'div', {
      attrs: { role: 'group', 'aria-label': '工作区快捷入口' },
    });
    doc.body.append(host);
    floatingActionHosts.set(doc, host);
    keepFocusVisible(host);
  }
  button.dataset.floatingPriority = primary ? 'primary' : 'secondary';
  if (primary) host.append(button);
  else host.insertBefore(button, host.querySelector('[data-floating-priority=primary]'));
  return button;
}
export function FormGrid(options = {}) {
  const node = create('form-grid', options.tag || 'div', options);
  node.dataset.density = options.density || 'compact';
  if (options.layout === 'flow') node.dataset.layout = 'flow';
  if (options.minColumnWidth)
    node.style.setProperty('--ui-field-min-width', options.minColumnWidth);
  if (options.align === 'start') node.dataset.align = 'start';
  return node;
}
export function CheckGroup(options = {}) {
  return create('check-group', 'div', {
    ...options,
    attrs: { role: 'group', 'aria-label': options.label || '开关选项', ...options.attrs },
  });
}
export function SplitView(options = {}) {
  const node = create('split-view', options.tag || 'div', options);
  node.dataset.layout = options.layout || 'responsive';
  if (options.minPaneWidth) node.style.setProperty('--ui-pane-min-width', options.minPaneWidth);
  node.dataset.align = options.align === 'stretch' ? 'stretch' : 'start';
  return node;
}
export function Result(options = {}) {
  const node = create('result', options.tag || 'section', options);
  if (options.layout === 'collection') node.dataset.layout = 'collection';
  return node;
}
export function DataList(options = {}) {
  const node = create('data-list', 'dl', options);
  if (!options.className) node.classList.add('ui-data');
  if (options.valueFormat === 'literal') node.dataset.valueFormat = 'literal';
  for (const [label, value] of options.items || [])
    node.append(
      create('data-label', 'dt', { text: label }),
      create('data-value', 'dd', { text: String(value) }),
    );
  return node;
}
export function Table(options = {}) {
  const node = create('table', 'table', options);
  if (options.caption) node.append(create('table-caption', 'caption', { text: options.caption }));
  if (options.columns) {
    const head = create('table-head', 'thead');
    head.append(
      create('table-row', 'tr', {
        children: options.columns.map((text) =>
          create('table-column', 'th', { text, attrs: { scope: 'col' } }),
        ),
      }),
    );
    node.append(head);
  }
  if (options.rows)
    node.append(
      create('table-body', 'tbody', {
        children: options.rows.map((row) =>
          create('table-row', 'tr', {
            children: row.map((value) =>
              create('table-cell', 'td', { text: value == null ? 'NULL' : String(value) }),
            ),
          }),
        ),
      }),
    );
  return node;
}
export function Provenance(options = {}) {
  const node = create('provenance', 'details', options);
  node.prepend(create('provenance-title', 'summary', { text: '所用项目与来源' }));
  if (options.items) {
    for (const [name, href, role] of options.items)
      node.append(
        create('provenance-item', 'p', {
          children: [
            Link({ text: name, attrs: { href, target: '_blank', rel: 'noopener noreferrer' } }),
            ` · ${role}`,
          ],
        }),
      );
  }
  return node;
}
export const Navigation = (options) => create('navigation', options?.tag || 'nav', options);
export const ToolHelp = (options) => create('tool-help', 'section', options);
export function ToolCard({
  title,
  description,
  icon,
  route,
  onOpen,
  favorite = false,
  favoriteSelected = false,
  className = '',
} = {}) {
  const card = Card({ tag: 'article', className: 'tool-card ' + className });
  const open = Button({
    className:
      'tool-card-open' + (className.includes('directory-card') ? ' directory-card-open' : ''),
    attrs: { 'data-route': route },
    on: { click: onOpen },
    children: [
      Icon(icon || route),
      create('tool-card-title', 'strong', { text: title }),
      create('tool-card-description', 'span', {
        text: description,
        className: 'directory-card-group',
      }),
    ],
  });
  card.append(open);
  if (favorite)
    card.append(
      IconButton({
        className:
          'tool-favorite app-icon-button tool-card-favorite' +
          (className.includes('directory-card') ? ' directory-card-favorite' : ''),
        label: (favoriteSelected ? '取消收藏' : '收藏') + ' · ' + title,
        attrs: { 'data-favorite': route, 'aria-pressed': String(favoriteSelected) },
        children: Icon('star'),
      }),
    );
  return card;
}
