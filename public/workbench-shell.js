import { panelTaskTitle, recentToolSelection } from './capabilities/task-selection.js';
import {
  element as uiElement,
  dialogController,
  Status,
  updateStatus,
  SearchField,
  Input,
  ToolCard,
} from './ui/index.js';
import { toolPages, sitePages } from './navigation.js';
import {
  getPreferences,
  setPreferences,
  setFavorite,
  favoriteEntries,
  isFavorite,
  preferenceTarget,
  getRecentEntries,
  recordTool,
} from './preferences.js';
import {
  loadRegistry,
  searchEntries,
  capabilityCategories,
  subscribeRegistry,
} from './capabilities/registry.js';
import { requestCapability } from './capabilities/browser.js';
import { mountCapabilitySidebar } from './capabilities/sidebar.js';
import {
  CapabilityButton,
  Box,
  Button,
  Toolbar,
  animateCollection,
  mountFloatingAction,
  onDisconnect,
} from './ui/index.js';

// Original UI only. The catalogue, engines and file controls stay in their
// existing modules; this shell routes to them without replacing live DOM.
export { Icon as uiIcon } from './ui/index.js';
import { Icon as uiIcon } from './ui/index.js';

const node = uiElement;
const pages = toolPages;
const byRoute = new Map(pages.map((p) => [p.route, p]));

export function mountWorkbenchShell(header, { navigate, search }) {
  const layout = document.querySelector('.layout');
  if (!layout) return { setActive() {}, close() {} };
  layout.dataset.motion = 'shell';
  layout.dataset.sidebarMotion = 'responsive';
  document.body.classList.add('workbench-app');
  let current = 'home',
    currentCapabilityId = null,
    recent = getRecentEntries(),
    registry = null,
    cataloguePromise = null;
  const selections = new Map();
  const rail = node('aside', undefined, 'workbench-sidebar');
  rail.id = 'workbench-sidebar';
  rail.setAttribute('aria-label', '工具侧栏');
  rail.dataset.motion = 'rail';
  const railHead = node('div', undefined, 'workbench-rail-heading'),
    railTitle = node('strong', '工作台'),
    close = node('button', undefined, 'app-icon-button rail-close');
  close.type = 'button';
  close.setAttribute('aria-label', '关闭工具侧栏');
  close.append(uiIcon('close'));
  railHead.append(railTitle, close);
  const all = node('button', undefined, 'rail-directory-button');
  all.type = 'button';
  all.append(
    uiIcon('grid'),
    node('span', '全部工具'),
    node('span', String(pages.length), 'rail-badge'),
  );
  const scroll = node('div', undefined, 'rail-scroll'),
    favoriteSection = node('section', undefined, 'rail-collection'),
    recentSection = node('section', undefined, 'rail-collection');
  favoriteSection.append(node('h2', '已收藏'));
  recentSection.append(node('h2', '最近使用'));
  const groups = node('nav', undefined, 'rail-groups');
  groups.setAttribute('aria-label', '分类工具列表');
  const sidebar = mountCapabilitySidebar(groups, {
    navigate,
    close: closeDrawer,
    categoryPages: sitePages.filter((page) => page.category),
  });
  scroll.append(favoriteSection, recentSection, groups);
  const railFoot = node('div', undefined, 'rail-footer');
  railFoot.append(node('span', '', 'local-dot'), node('span', '本地工具 · 按需联网'));
  const homeLink = pageLink(sitePages[0]);
  homeLink.classList.add('rail-site-link');
  const notebookButton = mountFloatingAction(
    Button({
      id: 'notebook-launcher',
      attrs: { 'aria-label': '打开笔记本', 'aria-controls': 'panel-notebook' },
      children: [uiIcon('notebook'), Box({ tag: 'span', text: '笔记本' })],
      on: {
        click: () => {
          closeDrawer();
          navigate('notebook');
        },
      },
    }),
    { primary: true },
  );
  const siteLinks = node('nav', undefined, 'rail-site-links');
  siteLinks.setAttribute('aria-label', '网站页面');
  for (const entry of sitePages.filter(
    (page) => !page.category && !['home', 'notebook'].includes(page.route),
  ))
    siteLinks.append(pageLink(entry));
  railFoot.prepend(siteLinks);
  rail.append(railHead, homeLink, all, scroll, railFoot);
  layout.prepend(rail);
  const menu = node('button', undefined, 'app-icon-button workbench-menu');
  menu.type = 'button';
  menu.setAttribute('aria-label', '切换工具侧栏');
  menu.setAttribute('aria-controls', rail.id);
  menu.setAttribute('aria-expanded', 'true');
  menu.append(uiIcon('menu'));
  header.prepend(menu);
  const drawer = node('dialog', undefined, 'workbench-drawer');
  drawer.dataset.searchHandoff = '';
  drawer.setAttribute('aria-label', '工具导航');
  document.body.append(drawer);
  const drawerModal = dialogController(drawer, { trigger: menu, initialFocus: close });
  const mobile = matchMedia('(max-width:1099px)');
  let collapsed = getPreferences().sidebarCollapsed;
  document.body.classList.toggle('rail-collapsed', collapsed);
  // Dialog close events are asynchronous. Always derive placement and ARIA
  // from the current viewport/open state, including a close followed by reopen.
  let railViewport = mobile.matches;
  function syncRail() {
    if (railViewport !== mobile.matches) {
      railViewport = mobile.matches;
      layout.dataset.sidebarMotion = 'responsive';
    }
    const inDrawer = mobile.matches && (drawer.open || drawerModal.leaving),
      parent = inDrawer ? drawer : layout;
    if (rail.parentElement !== parent) {
      if (inDrawer) drawer.append(rail);
      else layout.prepend(rail);
    }
    // 品牌始终留在顶栏。展开/收起只改变布局，不在两个父节点之间
    // 瞬移链接；保留同一个焦点、命中区域和导航监听器。
    rail.inert = !mobile.matches && collapsed;
    menu.setAttribute('aria-expanded', String(mobile.matches ? drawer.open : !collapsed));
  }
  function closeDrawer() {
    if (drawer.open) drawerModal.close();
    syncRail();
  }
  drawer.addEventListener('close', syncRail);
  drawer.addEventListener('ui:exitcomplete', syncRail);
  function toggleRail() {
    if (mobile.matches) {
      if (drawer.open) {
        closeDrawer();
        return;
      }
      drawer.append(rail);
      drawerModal.open();
      syncRail();
    } else {
      layout.dataset.sidebarMotion = 'toggle';
      collapsed = !collapsed;
      setPreferences({ sidebarCollapsed: collapsed });
    }
  }
  menu.onclick = toggleRail;
  close.onclick = closeDrawer;
  mobile.addEventListener('change', closeDrawer);
  syncRail();

  // This overlay is a directory, not another tool page. Opening or filtering
  // it never changes a file, running task, draft or recipe.
  const directory = node('dialog', undefined, 'tool-directory');
  directory.dataset.searchHandoff = '';
  directory.setAttribute('aria-labelledby', 'tool-directory-title');
  const directoryHead = node('div', undefined, 'directory-heading');
  directoryHead.append(node('div', undefined, 'directory-title'));
  directoryHead.firstChild.append(
    node('p', 'TOOLS / 工具目录', 'micro-label'),
    node('h2', '全部工具'),
  );
  directoryHead.querySelector('h2').id = 'tool-directory-title';
  const directoryClose = node('button', undefined, 'app-icon-button');
  directoryClose.type = 'button';
  directoryClose.setAttribute('aria-label', '关闭工具目录');
  directoryClose.append(uiIcon('close'));
  directoryHead.append(directoryClose);
  const directoryInput = Input({
      type: 'search',
      placeholder: '搜索工具、算法或格式',
      attrs: { 'data-tool-search': '' },
    }),
    directorySearch = SearchField({
      className: 'directory-search',
      control: directoryInput,
      label: '搜索全部工具',
      icon: uiIcon('search'),
    });
  const filters = Toolbar({
    className: 'directory-filters',
    attrs: { role: 'group', 'aria-label': '筛选工具类别' },
  });
  let selectedGroup = '',
    capabilityGroup = '';
  for (const [id, title] of [
    ['', '全部'],
    ...capabilityCategories.map((g) => [g.id, g.title]),
    ['favorites', '已收藏'],
  ]) {
    const b = Button({
      text: title,
      attrs: { 'data-filter': id, 'aria-pressed': String(!id) },
      on: {
        click: () => {
          selectedGroup = id;
          capabilityGroup = '';
          limit = 60;
          renderDirectory();
        },
      },
    });
    filters.append(b);
  }
  const groupIndex = Toolbar({
    className: 'directory-group-index',
    attrs: { role: 'group', 'aria-label': '功能组' },
  });
  const toolbar = node('div', undefined, 'directory-toolbar'),
    count = Status({ className: 'directory-count' });
  toolbar.append(count);
  const grid = node('div', undefined, 'directory-grid'),
    more = Button({ text: '继续显示', className: 'secondary-button directory-more' });
  let limit = 60;
  const directoryResults = node('div', undefined, 'directory-results');
  directoryResults.append(grid, more);
  const directoryHeader = node('div', undefined, 'directory-header');
  directoryHeader.append(directoryHead, directorySearch);
  const directoryChoices = node('div', undefined, 'directory-choices');
  directoryChoices.append(filters, groupIndex);
  // Native Tab traversal can leave only the edge of a focused choice visible.
  directoryChoices.addEventListener('focusin', ({ target }) => {
    target.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      container: 'nearest',
      behavior: 'instant',
    });
  });
  directory.append(directoryHeader, directoryChoices, toolbar, directoryResults);
  document.body.append(directory);
  const directoryModal = dialogController(directory, {
    trigger: all,
    closeButton: directoryClose,
    initialFocus: () =>
      matchMedia('(max-width:1099px), (pointer:coarse)').matches ? directoryClose : directoryInput,
  });
  function openDirectory(options = {}) {
    closeDrawer();
    search.close();
    directoryInput.value = options.query || '';
    selectedGroup = options.category || '';
    capabilityGroup = options.group || '';
    limit = 60;
    renderDirectory();
    groupIndex.scrollTop = 0;
    directory.scrollTop = 0;
    if (!directory.open) directoryModal.open();
    loadOperations();
  }
  document.addEventListener('arg:searchopen', () => {
    closeDrawer();
    if (directory.open) directoryModal.close();
  });
  all.onclick = () => openDirectory();
  directoryInput.oninput = () => {
    limit = 60;
    capabilityGroup = '';
    renderDirectory();
  };
  more.onclick = () => {
    limit += 60;
    renderDirectory({ keepPosition: true });
  };
  function loadOperations() {
    if (cataloguePromise) return;
    cataloguePromise = loadRegistry()
      .then((value) => {
        registry = value;
        for (const [id, page] of byRoute) {
          const title = panelTaskTitle(registry, id);
          if (title) byRoute.set(id, { ...page, title });
        }
        refreshCollections();
        sidebar.setRegistry(value);
        all.querySelector('.rail-badge').textContent = String(registry.coverage.visibleToolCount);
        if (directory.open) renderDirectory();
      })
      .catch(() => {
        cataloguePromise = null;
        sidebar.error(loadOperations);
        if (directory.open) {
          count.textContent = '功能目录加载失败，请重试。';
          grid.replaceChildren(Button({ text: '重新载入', on: { click: loadOperations } }));
        }
      });
  }
  const unsubscribeRegistry = subscribeRegistry((value) => {
    registry = value;
    sidebar.setRegistry(value);
    all.querySelector('.rail-badge').textContent = String(value.coverage.visibleToolCount);
    refreshCollections();
    if (directory.open) renderDirectory();
  });
  onDisconnect(groups, unsubscribeRegistry);
  function renderDirectory({ keepPosition = false } = {}) {
    const term = directoryInput.value.trim();
    for (const b of filters.children)
      b.setAttribute('aria-pressed', String(b.dataset.filter === selectedGroup));
    grid.replaceChildren();
    if (!registry) {
      count.textContent = '正在载入本地功能目录…';
      more.hidden = true;
      return;
    }
    const groupMatches = registry.groups.filter(
      (g) => !selectedGroup || g.category === selectedGroup,
    );
    // Preserve focus and the group's own scroll position when filtering the grid.
    if (
      groupMatches.length !== groupIndex.children.length ||
      groupMatches.some((g, i) => groupIndex.children[i].dataset.directoryGroup !== g.id)
    ) {
      groupIndex.replaceChildren(
        ...groupMatches.map((group) =>
          Button({
            variant: 'choice',
            text: group.title,
            attrs: { 'data-directory-group': group.id },
            on: {
              click: () => {
                capabilityGroup = capabilityGroup === group.id ? '' : group.id;
                limit = 60;
                renderDirectory();
              },
            },
          }),
        ),
      );
      groupIndex.scrollTop = 0;
    }
    for (const b of groupIndex.children)
      b.setAttribute('aria-pressed', String(b.dataset.directoryGroup === capabilityGroup));
    groupIndex.hidden = selectedGroup === 'favorites';
    const favoriteById = new Map(favoriteEntries().map((entry) => [entry.id, entry]));
    let entries = searchEntries(
      registry,
      term,
      selectedGroup === 'favorites' ? '' : selectedGroup,
      { includeKnowledge: getPreferences().searchKnowledge },
    ).filter(
      (e) =>
        (!capabilityGroup || e.group === capabilityGroup) &&
        (selectedGroup !== 'favorites' || favoriteById.has(e.id)),
    );
    if (selectedGroup === 'favorites' && !term) {
      const order = new Map([...favoriteById.keys()].map((id, index) => [id, index]));
      entries.sort((a, b) => order.get(a.id) - order.get(b.id));
    }
    for (const entry of entries.slice(0, limit)) {
      const card = Box({ className: 'directory-capability' });
      const group = registry.groups.find((g) => g.id === entry.group);
      card.append(
        CapabilityButton({
          entry,
          compact: true,
          onOpen: () => {
            directoryModal.close();
            const matched =
              entry.preferredOperation || entry.preferredDirection || entry.preferredVariant;
            if (selectedGroup === 'favorites' && !matched)
              navigate(favoriteById.get(entry.id).route);
            else requestCapability(entry);
          },
        }),
        node('span', group.title, 'capability-location'),
      );
      grid.append(card);
    }
    count.textContent = entries.length
      ? `${entries.length} 项${entries.length > limit ? ' · 已显示 ' + limit + ' 项' : ''}`
      : '没有匹配项';
    more.hidden = entries.length <= limit;
    if (!keepPosition) {
      directoryResults.scrollTop = 0;
      directory.scrollTop = 0;
    }
  }
  function pageLink(entry) {
    const a = node('a', undefined, 'rail-tool');
    a.href = '#' + entry.route;
    a.dataset.route = entry.route;
    if (entry.id) a.dataset.collectionId = entry.id;
    a.append(uiIcon(entry.icon || entry.toolRoute || entry.route), node('span', entry.title));
    a.onclick = (event) => {
      if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      closeDrawer();
      navigate(a.dataset.route);
    };
    return a;
  }
  const favoriteNotice = Status({ attrs: { role: 'alert' } });
  function toggleFavorite(button) {
    const value = button.dataset.favorite;
    const target = preferenceTarget(value);
    if (!target) return;
    const selected = button.getAttribute('aria-pressed') !== 'true';
    favoriteNotice.remove();
    if (!setFavorite(target.route, selected)) {
      updateStatus(
        favoriteNotice,
        '浏览器储存不可用，收藏更改仅在本页有效，刷新后会丢失。',
        'error',
      );
      (button.closest('.page-heading') || button).after(favoriteNotice);
    }
  }
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-favorite]');
    if (button) toggleFavorite(button);
  });
  document.addEventListener('arg:collectionschange', () => {
    recent = getRecentEntries();
    refreshCollections();
    if (directory.open) renderDirectory();
  });
  document.addEventListener('arg:preferenceschange', () => {
    const next = getPreferences().sidebarCollapsed;
    if (next !== collapsed && !mobile.matches) layout.dataset.sidebarMotion = 'toggle';
    collapsed = next;
    document.body.classList.toggle('rail-collapsed', collapsed);
    syncRail();
    refreshCollections();
    if (directory.open) renderDirectory();
  });
  function refreshCollections() {
    const prefs = getPreferences();
    const anchor = scroll.contains(document.activeElement)
      ? document.activeElement.closest('a[data-route]')
      : null;
    const anchorTop = anchor?.getBoundingClientRect().top;
    const key = (entry) => entry.id || entry.route,
      linkKey = (link) => link.dataset.collectionId || link.dataset.route;
    for (const [section, entries] of [
      [favoriteSection, favoriteEntries()],
      [recentSection, recent],
    ]) {
      const links = [...section.querySelectorAll('a[data-route]')],
        byId = new Map(links.map((link) => [linkKey(link), link]));
      // Preference and task events may repeat the same state. Keep the actual links
      // and their focus; only a real membership/order change starts layout motion.
      for (const entry of entries) {
        const link = byId.get(key(entry)),
          label = link?.querySelector('span');
        if (label && label.textContent !== entry.title) label.textContent = entry.title;
        if (link) {
          link.dataset.route = entry.route;
          link.href = '#' + entry.route;
        }
      }
      if (
        links.length !== entries.length ||
        entries.some((entry, index) => linkKey(links[index] || { dataset: {} }) !== key(entry))
      )
        animateCollection(
          section,
          () => {
            const wanted = new Set(entries.map(key));
            for (const link of links) if (!wanted.has(linkKey(link))) link.remove();
            entries.forEach((entry, index) => {
              const link = byId.get(key(entry)) || pageLink(entry),
                current = section.children[index + 1];
              if (current !== link) section.insertBefore(link, current || null);
            });
          },
          { key: linkKey },
        );
      section.hidden =
        !entries.length || !(section === favoriteSection ? prefs.showFavorites : prefs.showRecent);
    }
    refreshFavoriteButtons();
    markCurrent();
    // Updating recents above the clicked item must not move that item away from
    // the pointer. Preserve the real scroll position instead of scrolling a copy.
    if (anchor?.isConnected) {
      const container = scroll.scrollHeight > scroll.clientHeight ? scroll : rail;
      container.scrollTop += anchor.getBoundingClientRect().top - anchorTop;
    }
  }
  function refreshFavoriteButtons() {
    for (const b of document.querySelectorAll('[data-favorite]')) {
      const panel = b.dataset.favoritePanel || b.dataset.favorite.split('?')[0];
      b.dataset.favoritePanel = panel;
      const target = selections.get(panel) || preferenceTarget(panel),
        value = target?.route || panel,
        selected = isFavorite(value);
      b.dataset.favorite = value;
      b.setAttribute('aria-pressed', String(selected));
      b.setAttribute(
        'aria-label',
        (selected ? '取消收藏' : '收藏') +
          ' · ' +
          (target?.title || byRoute.get(panel)?.title || panel),
      );
      b.title = selected ? '取消收藏' : '收藏工具';
    }
  }
  function markCurrent() {
    if (current === 'notebook') notebookButton.setAttribute('aria-current', 'page');
    else notebookButton.removeAttribute('aria-current');
    for (const a of rail.querySelectorAll('[data-route]')) {
      if (groups.contains(a)) continue;
      if (
        a.dataset.collectionId
          ? a.dataset.collectionId === currentCapabilityId
          : a.dataset.route === current
      )
        a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
  }
  function setActive(route) {
    const path = route.split('?')[0];
    const id = path.split('/')[0];
    currentCapabilityId = null;
    sidebar.setActive(path);
    if (id === 'browse') {
      current = path;
      refreshCollections();
      return;
    }
    if (!byRoute.has(id) && !sitePages.some((p) => p.route === id)) return;
    current = id;
    refreshCollections();
  }
  // Heading buttons are mounted by the shared heading decorator after init.
  document.addEventListener('arg:panelchange', (event) => {
    const { name, group, capabilityId } = event.detail;
    currentCapabilityId = capabilityId;
    if (registry && byRoute.has(name)) {
      const title = panelTaskTitle(registry, name, capabilityId);
      if (title) byRoute.set(name, { ...byRoute.get(name), title });
      const selection = recentToolSelection(registry, event.detail);
      if (selection) {
        selections.set(name, selection);
        recordTool(name, selection);
      }
    }
    sidebar.setActive(name + (group ? '/' + group : ''), capabilityId);
    refreshCollections();
  });
  document.addEventListener('arg:taskselectionchange', ({ detail }) => {
    if (!registry || detail.capabilityId !== currentCapabilityId) return;
    const selection = recentToolSelection(registry, detail);
    if (selection) {
      selections.set(detail.name, selection);
      // The current target changes even when recent history is disabled.
      refreshFavoriteButtons();
      recordTool(detail.name, selection);
    }
  });
  loadOperations();
  refreshCollections();
  return {
    setActive,
    close() {
      closeDrawer();
      directoryModal.close();
    },
    openDirectory,
    openSearch: search.open,
  };
}
