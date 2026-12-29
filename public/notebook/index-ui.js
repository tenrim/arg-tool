import {
  Box,
  Button,
  Card,
  EmptyState,
  Input,
  Option,
  Result,
  SearchField,
  Select,
  Toolbar,
  animateCollection,
} from '../ui/index.js';
import { drawingsIn, drawingName } from '../graphics/model.js';
import { noteSummary } from './model.js';
import { sortNotes } from './management.js';

// The index owns only summaries and transient search results. Fetch a complete
// note through the notebook owner when the user actually selects a row.
export function mountNotebookIndex({
  store,
  session,
  empty,
  deleteButton,
  activeDrawing,
  openNote,
  editDrawing,
  openBatch,
  openTrash,
  report,
}) {
  let notes = [],
    summariesReady = false;
  const search = Input({ id: 'notebook-search', type: 'search', placeholder: '搜索笔记' }),
    list = Result({ id: 'notebook-list', layout: 'collection' });
  const drawingList = Result({
    id: 'notebook-drawings',
    layout: 'collection',
    hidden: true,
    attrs: { 'aria-label': '当前笔记的图稿' },
  });
  const folderFilter = Select({
      id: 'notebook-folder-filter',
      attrs: { 'aria-label': '项目筛选' },
      children: [Option('全部项目', '')],
    }),
    tagFilter = Select({
      id: 'notebook-tag-filter',
      attrs: { 'aria-label': '标签筛选' },
      children: [Option('全部标签', '')],
    }),
    sort = Select({
      id: 'notebook-sort',
      attrs: { 'aria-label': '笔记排序' },
      children: [
        Option('最近修改', 'updated'),
        Option('最近创建', 'created'),
        Option('标题排序', 'title'),
        Option('手动顺序', 'manual'),
      ],
    });
  const notebookIndex = Card({
    className: 'surface notebook-index',
    children: [
      SearchField({ label: '搜索笔记、图稿和文字附件', control: search }),
      folderFilter,
      tagFilter,
      sort,
      Toolbar({
        children: [
          Button({
            text: '批量管理',
            attrs: { 'data-notebook-batch': '' },
            on: { click: openBatch },
          }),
          deleteButton,
          Button({
            text: '回收站',
            on: { click: openTrash },
          }),
        ],
      }),
      list,
      drawingList,
    ],
  });
  for (const control of [folderFilter, tagFilter, sort])
    control.addEventListener('change', () => drawList(false));
  search.addEventListener('input', findNotes);
  let searchRevision = 0,
    searchTimer,
    searchMatches = null;
  function drawList(motion = true) {
    const active = session.current();
    // An unopened database and an empty notebook are different states.
    // Do not offer first-note or bulk actions until this list is known.
    empty.hidden = !summariesReady || !!active || notes.length > 0;
    for (const field of [
      search.closest('[data-ui=search-field]'),
      folderFilter.closest('.ui-select-host') || folderFilter,
      tagFilter.closest('.ui-select-host') || tagFilter,
      sort.closest('.ui-select-host') || sort,
    ])
      field.hidden = !notes.length;
    deleteButton.hidden = !notes.length;
    notebookIndex.querySelector('[data-notebook-batch]').hidden = !notes.length;
    const query = search.value.trim().toLocaleLowerCase(),
      filtered = sortNotes(
        query
          ? searchMatches || notes.filter((n) => n.title.toLocaleLowerCase().includes(query))
          : notes,
        { folder: folderFilter.value, tag: tagFilter.value, sort: sort.value },
      );
    const updateList = () =>
      list.replaceChildren(
        ...filtered.map((n) =>
          Button({
            layout: 'stacked',
            variant: 'choice',
            attrs: { 'data-note-id': n.id, 'aria-pressed': String(active?.id === n.id) },
            children: [
              Box({ tag: 'strong', text: n.title }),
              Box({
                tag: 'span',
                text:
                  (n.pinned ? '置顶 · ' : '') +
                  new Date(n.updated).toLocaleDateString('zh-CN') +
                  ' · ' +
                  n.assetCount +
                  ' 个附件' +
                  (n.folder ? ' · ' + n.folder : '') +
                  (n.tags?.length ? ' · ' + n.tags.map((t) => '#' + t).join(' ') : ''),
              }),
            ],
            on: {
              click: () => openNote(n.id),
            },
          }),
        ),
      );
    if (motion && !query)
      animateCollection(list, updateList, { key: (node) => node.dataset.noteId });
    else updateList();
    const drawings = active ? drawingsIn(active) : [];
    drawingList.hidden = !drawings.length;
    drawingList.replaceChildren(
      ...drawings.map((entry) =>
        Button({
          layout: 'stacked',
          variant: 'choice',
          attrs: {
            'data-notebook-drawing': entry.drawing.id,
            'aria-pressed': String(activeDrawing() === entry.drawing.id),
          },
          children: [
            Box({ tag: 'strong', text: entry.drawing.title }),
            Box({ tag: 'span', text: drawingName(entry.drawing.kind) }),
          ],
          on: { click: () => editDrawing(entry.noteId, entry.drawing.id) },
        }),
      ),
    );
    if (!filtered.length)
      list.append(EmptyState({ text: query ? '没有匹配的笔记' : '尚未创建笔记' }));
  }
  async function refresh() {
    notes = await store.summaries();
    summariesReady = true;
    for (const [control, values, label] of [
      [folderFilter, notes.map((n) => n.folder).filter(Boolean), '全部项目'],
      [tagFilter, notes.flatMap((n) => n.tags || []), '全部标签'],
    ]) {
      const old = control.value;
      control.replaceChildren(
        Option(label, ''),
        ...[...new Set(values)]
          .sort((a, b) => a.localeCompare(b, 'zh-CN'))
          .map((v) => Option(v, v)),
      );
      if (values.includes(old)) control.value = old;
    }
    searchMatches = null;
    drawList();
    if (search.value.trim()) findNotes();
    return notes;
  }
  function findNotes() {
    const rev = ++searchRevision,
      query = search.value.trim();
    clearTimeout(searchTimer);
    searchMatches = null;
    drawList();
    if (!query) return;
    searchTimer = setTimeout(async () => {
      try {
        const matches = await store.search(query);
        if (rev === searchRevision) {
          searchMatches = matches;
          drawList();
        }
      } catch (error) {
        if (rev === searchRevision) report(error);
      }
    }, 180);
  }

  function remember(saved, motion = true) {
    notes = [noteSummary(saved), ...notes.filter((n) => n.id !== saved.id)];
    if (search.value.trim()) findNotes();
    else drawList(motion);
  }
  return {
    element: notebookIndex,
    ready: () => summariesReady,
    refresh,
    drawList,
    remember,
    destroy() {
      clearTimeout(searchTimer);
      searchRevision++;
    },
  };
}
