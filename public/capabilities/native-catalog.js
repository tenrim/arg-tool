import { CODEC_TOOLS } from './native/codec.js';
import { MEDIA_TOOLS } from './native/media.js';
import { OTHER_TOOLS } from './native/other.js';
import { REFERENCE_TOOLS } from './native/reference.js';
import { FILE_TASKS } from '../file-workbench/catalog.js';
import { FORENSICS_TASKS } from '../forensics/catalog.js';
import { FUN_TASKS } from '../fun-tools/catalog.js';
import { CODEC_TASKS } from '../puzzle-codecs/catalog.js';
import { PRACTICAL_TASKS } from '../practical/catalog.js';
import { EXPANSION_TASKS } from '../expansion/catalog.js';
import { ATLAS_TOOLS, TIMEZONE_TOOL } from '../atlas/catalog.js';
import { CHARACTER_TABLE_TOOL } from '../character-tables/catalog.js';
import { UNIT_DISCIPLINES } from './unit-catalog.js';

// Ordinary tools declare { id, title, group, aliases } once in their domain.
// A shared workspace supplies open.route and its real controls in the same record.
// Both navigation and the async registry read this data, never each other.
export function collectNativeTasks(declarations) {
  const ids = new Set();
  const titles = new Set();
  return declarations.map((task) => {
    const { id, title, group, aliases = [], open = { route: id } } = task;
    if (typeof id !== 'string' || !id || /[/?#\s]/.test(id)) throw Error('原生工具标识无效：' + id);
    if (typeof title !== 'string' || !title.trim() || !group)
      throw Error('原生工具缺少标题或分组：' + id);
    if (ids.has(id)) throw Error('原生工具标识重复：' + id);
    ids.add(id);
    const name = group + '/' + title.trim();
    if (titles.has(name)) throw Error('原生工具在同组重名：' + name);
    titles.add(name);
    if (typeof open?.route !== 'string' || !open.route.trim())
      throw Error('原生工具缺少打开路径：' + id);
    if (!Array.isArray(aliases) || aliases.some((word) => typeof word !== 'string'))
      throw Error('原生工具搜索别名应为字符串数组：' + id);
    return { ...task, aliases, open };
  });
}

// Preserve existing bookmark positions and labels. Only root owners introduce
// pages. A typo in a shared target must never create a new page by accident.
export function appendNativePages(sections, tasks) {
  const groups = new Map(sections.map((section) => [section.id, section]));
  const routes = new Set(sections.flatMap((section) => section.items.map(([route]) => route)));
  for (const { id, title, group, open, ownsPage } of tasks) {
    const section = groups.get(group);
    if (!section) throw Error(`原生工具分组未登记：${id} / ${group}`);
    if ((open.route === id || ownsPage) && !routes.has(open.route)) {
      section.items.push([open.route, title]);
      routes.add(open.route);
    }
  }
  for (const { id, open } of tasks)
    if (!routes.has(open.route)) throw Error(`原生工具打开路径未登记：${id} / ${open.route}`);
}

// Feature catalogues keep their existing schema and order. Select only
// discovery fields, never execution settings, inputs or provider details.
function standalone({ id, title, group, aliases, directions }) {
  return {
    id,
    title,
    group,
    aliases,
    open: { route: id, ...(directions ? { nativeDirections: directions } : {}) },
  };
}

export const NATIVE_TASKS = collectNativeTasks([
  ...CODEC_TOOLS,
  ...REFERENCE_TOOLS,
  ...MEDIA_TOOLS,
  ...OTHER_TOOLS,
  ...UNIT_DISCIPLINES.map(({ id, title, aliases }) => ({
    id: 'units-' + id,
    title,
    group: 'unit-conversion',
    aliases: ['单位换算', ...aliases],
    open: {
      route: 'unitconvert',
      controls: [{ selector: '#unit-discipline', value: id, event: 'change' }],
    },
  })),
  ...FUN_TASKS.map(standalone),
  ...CODEC_TASKS.map((task) => ({ ...standalone(task), reversible: task.id !== 'base-padding' })),
  ...FILE_TASKS.map(standalone),
  ...FORENSICS_TASKS.map(standalone),
  ...PRACTICAL_TASKS.map(standalone),
  ...EXPANSION_TASKS.map(
    ({ id, title, group, aliases, panel, controls, directions, preserveSelection }) => ({
      id,
      title,
      group,
      aliases,
      ownsPage: true,
      reversible: directions?.length === 2,
      open: {
        route: panel,
        controls: controls || [],
        ...(directions ? { nativeDirections: directions } : {}),
        ...(preserveSelection ? { preserveSelection } : {}),
      },
    }),
  ),
  ...[...ATLAS_TOOLS, TIMEZONE_TOOL, CHARACTER_TABLE_TOOL].map(standalone),
]);
