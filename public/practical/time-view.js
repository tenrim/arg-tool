import {
  Box,
  Button,
  Card,
  CheckGroup,
  DataList,
  Disclosure,
  Table,
  Toolbar,
  onDisconnect,
} from '../ui/index.js';
import { input, choose, field, grid, today, textRows } from './view-helpers.js';
import { workspace } from './form.js';
import { countdown, integer } from './dates.js';
import { timeClient } from './time-client.js';
import { zonePicker } from './timezone-picker.js';
const localStamp = (seconds) =>
  new Date(seconds * 1000).toISOString().split('.')[0].replace('T', ' ');
function timeFields(id) {
  const zone = zonePicker(id + '-zone'),
    date = input(id + '-datetime', today() + 'T09:00', 'datetime-local', { step: 1 }),
    choice = choose(id + '-choice', [
      ['ask', '遇到重复时间时询问'],
      ['earlier', '较早一次'],
      ['later', '较晚一次'],
    ]);
  return {
    zone,
    date,
    choice,
    nodes: [zone.node, grid([field('当地日期与时间', date), field('重复时间', choice)])],
  };
}
export function mountCountdown(main) {
  const client = timeClient(),
    catalog = timeClient(),
    f = timeFields('countdown');
  let list = null,
    loading = false;
  const view = workspace(
    main,
    'countdown',
    f.nodes,
    async () => {
      const r = await client.run('instant', {
        zone: f.zone.select.value,
        dateTime: f.date.value,
        choice: f.choice.value,
      });
      if (r.ambiguous) return r;
      const target = r.instant * 1000,
        zone = f.zone.select.value,
        local = f.date.value.replace('T', ' ');
      const refresh = () => {
        const now = Date.now(),
          c = countdown(target, now);
        return {
          rows: [
            ['目标时区', zone],
            ['目标当地时间', local],
            ['目标 UTC', new Date(target).toISOString()],
            ['当前 UTC', new Date(now).toISOString()],
            ['状态', c.remaining ? '距离目标还有' : '目标已经过去'],
            ['时长', c.days + ' 天 ' + c.hours + ' 时 ' + c.minutes + ' 分 ' + c.seconds + ' 秒'],
            ['总秒数', c.totalSeconds],
            ['时区资料', 'IANA ' + r.version + ' 固定快照；未来规则可能调整。'],
          ],
        };
      };
      return { ...refresh(), refresh };
    },
    { label: '开始倒计时', cancel: () => client.cancel() },
  );
  const load = async () => {
    if (list || loading) return;
    loading = true;
    try {
      const r = await catalog.run('list');
      list = r.items;
      await f.zone.load(list);
    } catch (e) {
      list = null;
      if (view.panel.isConnected && !view.panel.hidden) view.message(e.message, 'error');
    } finally {
      loading = false;
    }
  };
  const enter = ({ detail }) => {
    if (detail?.name === 'countdown') load();
  };
  document.addEventListener('arg:panelchange', enter);
  onDisconnect(view.panel, () => {
    catalog.cancel();
    document.removeEventListener('arg:panelchange', enter);
  });
}
export function mountMeeting(main) {
  const client = timeClient(),
    catalog = timeClient(),
    f = timeFields('meeting'),
    duration = input('meeting-duration', 60),
    participants = Box({ id: 'meeting-participants' }),
    search = input('meeting-find', '', 'checkbox'),
    add = Button({ id: 'meeting-add', text: '添加地点' });
  let places = [],
    list = null,
    loading = false,
    serial = 0;
  const view = workspace(
    main,
    'meeting',
    [
      ...f.nodes,
      field('会议时长（分钟）', duration),
      participants,
      Toolbar({ children: [add] }),
      CheckGroup({
        label: '寻找时间',
        children: [field('同时查找未来 7 天的共同空档（每半小时一档）', search)],
      }),
    ],
    async () => {
      const r = await client.run('plan', {
        zone: f.zone.select.value,
        dateTime: f.date.value,
        choice: f.choice.value,
        duration: integer(duration.value, '会议时长（分钟）', 1, 1440),
        search: search.checked,
        participants: places.map((p) => ({
          zone: p.zone.select.value,
          name: p.name.value || p.zone.select.selectedOptions[0].text.split(' · ')[0],
          start: p.start.value,
          end: p.end.value,
          weekdays: p.weekdays.checked,
        })),
      });
      if (r.ambiguous) return r;
      const candidates = r.suggestions.map((s) => [
        localStamp(s.utc) + 'Z',
        s.rows.map((p) => p.name + ' ' + p.start.localText + ' → ' + p.end.localText).join('\n'),
      ]);
      const header = [
        ['会议 UTC', localStamp(r.utc) + 'Z'],
        ['实际时长', r.duration + ' 分钟'],
        [
          '共同空档',
          r.rows.every((p) => p.available) ? '全部地点都在可用时段内' : '部分地点不在可用时段内',
        ],
        ['时区资料', 'IANA ' + r.version + ' 固定快照；未来规则可能调整。'],
      ];
      const nodes = [
        DataList({ items: header }),
        ...r.rows.map((p) =>
          Card({
            title: p.name,
            children: [
              DataList({
                items: [
                  ['开始', p.start.localText + ' ' + p.start.offsetText],
                  ['结束', p.end.localText + ' ' + p.end.offsetText],
                  ['可用情况', p.available ? '在可用时段内' : '不在可用时段内'],
                ],
              }),
            ],
          }),
        ),
      ];
      if (search.checked)
        nodes.push(
          Box({
            className: 'practical-table',
            children: [
              Table({
                caption: candidates.length ? '共同空档（最多 12 个）' : '未来 7 天未找到共同空档',
                columns: ['UTC 开始', '各地时间'],
                rows: candidates,
              }),
            ],
          }),
        );
      const full =
        textRows([
          ...header,
          ['发起时区', f.zone.select.value],
          ['发起当地时间', f.date.value.replace('T', ' ')],
          ['重复时间选择', f.choice.selectedOptions[0].text],
        ]) +
        '\n\n' +
        r.rows
          .map((p, i) =>
            [
              p.name,
              p.zone,
              '可用时段 ' +
                places[i].start.value +
                '–' +
                places[i].end.value +
                (places[i].weekdays.checked ? '（周一至周五）' : '（每天）'),
              p.start.localText + ' ' + p.start.offsetText,
              p.end.localText + ' ' + p.end.offsetText,
              p.available ? '在可用时段内' : '不在可用时段内',
            ].join(' | '),
          )
          .join('\n') +
        (search.checked ? '\n\n共同空档\n' + candidates.map((a) => a.join(' | ')).join('\n') : '');
      nodes.push(
        Disclosure({
          children: [
            Box({ tag: 'summary', text: '完整会议记录' }),
            Box({ tag: 'pre', text: full }),
          ],
        }),
      );
      return { nodes, text: full };
    },
    { label: '规划会议', cancel: () => client.cancel() },
  );
  function place(initial, name) {
    if (places.length >= 12) return;
    const id = 'meeting-place-' + ++serial,
      zone = zonePicker(id + '-zone', initial),
      label = input(id + '-name', '', 'text', { maxlength: 100, placeholder: '例如 主持人' }),
      start = input(id + '-start', '09:00', 'time'),
      end = input(id + '-end', '18:00', 'time'),
      weekdays = input(id + '-weekdays', '', 'checkbox');
    weekdays.checked = true;
    const remove = Button({
        text: '移除此地点',
        on: {
          click: () => {
            if (places.length <= 1) return;
            view.invalidate();
            places = places.filter((p) => p.node !== node);
            node.remove();
            add.disabled = false;
            sync();
          },
        },
      }),
      node = Card({
        children: [
          field('地点名称（可选）', label),
          zone.node,
          grid([field('可用时段开始', start), field('可用时段结束', end)]),
          CheckGroup({ label: '可用日期', children: [field('仅周一至周五', weekdays)] }),
          remove,
        ],
      });
    places.push({ zone, name: label, start, end, weekdays, node, remove });
    participants.append(node);
    if (list) zone.load(list);
    add.disabled = places.length >= 12;
    sync();
    view.invalidate();
  }
  function sync() {
    for (const p of places) p.remove.disabled = places.length <= 1;
  }
  add.onclick = () => place('Asia/Shanghai', '地点 ' + (places.length + 1));
  place('Asia/Shanghai', '上海');
  place('America/New_York', '纽约');
  const load = async () => {
    if (list || loading) return;
    loading = true;
    try {
      const r = await catalog.run('list');
      list = r.items;
      await f.zone.load(list);
      await Promise.all(places.map((p) => p.zone.load(list)));
    } catch (e) {
      list = null;
      if (view.panel.isConnected && !view.panel.hidden) view.message(e.message, 'error');
    } finally {
      loading = false;
    }
  };
  const enter = ({ detail }) => {
    if (detail?.name === 'meeting') load();
  };
  document.addEventListener('arg:panelchange', enter);
  onDisconnect(view.panel, () => {
    catalog.cancel();
    document.removeEventListener('arg:panelchange', enter);
  });
}
