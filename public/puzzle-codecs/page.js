import { Box, ToolPanel, ToolHeader, Status, updateStatus } from '../ui/index.js';
import { CODEC_TASKS } from './catalog.js';

// Register addressable shells only. Do not parse the workbench, drawings or
// data tables until the player navigates to one of the new routes.
export function mountPuzzleCodecs(host) {
  const pages = new Map();
  for (const task of CODEC_TASKS) {
    const body = Box({ className: 'codec-host' });
    const panel = ToolPanel({
      id: 'panel-' + task.id,
      className: 'panel',
      hidden: true,
      header: ToolHeader({ className: 'page-heading', title: task.title }),
      body,
    });
    host.append(panel);
    pages.set(task.id, { panel, body, task });
  }
  async function prepare(id) {
    const page = pages.get(id);
    if (!page || page.controller) return;
    if (!page.loading) {
      const status = Status({ text: '正在准备符号与转换界面…' });
      page.body.replaceChildren(status);
      page.loading = import('./workbench.js')
        .then(async ({ mountWorkbench }) => {
          page.controller = await mountWorkbench(page);
        })
        .catch((error) => {
          page.loading = null;
          updateStatus(status, '无法载入工具，请重试。' + error.message, 'error');
          throw error;
        });
    }
    await page.loading;
  }
  return { has: (id) => pages.has(id), prepare, controller: (id) => pages.get(id)?.controller };
}
