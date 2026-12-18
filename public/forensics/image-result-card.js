import {
  Badge,
  Box,
  Button,
  Card,
  DataList,
  Disclosure,
  EmptyState,
  Result,
  Toolbar,
  element,
} from '../ui/index.js';
import { zstegDisplayText } from './zsteg-output.js';

function pictureLabel(name) {
  const plane = /^(Red|Green|Blue|Alpha|Grayscale|superimposed)_bit_(\d)\.png$/.exec(name);
  if (plane) {
    const channels = {
      Red: '红通道',
      Green: '绿通道',
      Blue: '蓝通道',
      Alpha: '透明通道',
      Grayscale: '灰度',
      superimposed: 'RGB 合成',
    };
    return channels[plane[1]] + ' · 位 ' + plane[2];
  }
  const colour = /^color_remapping_(\d+)\.png$/.exec(name);
  return colour ? '颜色重映射 ' + (Number(colour[1]) + 1) : name;
}

function readable(value) {
  if (value == null) return '';
  if (Array.isArray(value)) return value.map(readable).filter(Boolean).join('\n');
  if (typeof value === 'object')
    return Object.entries(value)
      .map(([key, item]) => key + '　' + readable(item))
      .join('\n');
  return String(value);
}

function preview(text) {
  const limit = 12000;
  return text.length > limit ? text.slice(0, limit) + '\n… 其余内容见完整报告' : text;
}

export function imageResultCard({
  engine,
  label,
  report,
  outcome,
  items,
  raw,
  link,
  openTool,
  onError,
}) {
  const card = Card({ title: label, attrs: { 'aria-label': label } });
  const title = card.firstElementChild;
  const open = Button({
    text: '进入具体功能',
    attrs: { 'aria-label': '进入具体功能：' + label },
    on: {
      click: async () => {
        open.disabled = true;
        try {
          await openTool();
        } catch (error) {
          onError(error);
        } finally {
          open.disabled = false;
        }
      },
    },
  });
  card.append(
    Toolbar({
      className: 'image-survey-heading',
      children: [
        title,
        Badge({ text: outcome.state, attrs: { 'data-state': outcome.tone } }),
        open,
      ],
    }),
  );
  const gallery = Box({ className: 'image-survey-gallery' });
  const downloads = [],
    repeats = [];
  const diagnostics = [
    link(new Blob([raw], { type: 'application/json' }), 'report.json', '下载完整报告'),
  ];
  for (const item of items) {
    const png = /\.png$/i.test(item.name);
    const jpeg = /\.jpe?g$/i.test(item.name) && item.bytes[0] === 255 && item.bytes[1] === 216;
    const name = png ? pictureLabel(item.name) : item.name;
    const a = link(
      new Blob([item.bytes], {
        type: png ? 'image/png' : jpeg ? 'image/jpeg' : 'application/octet-stream',
      }),
      item.name,
      name,
    );
    if (item.duplicate && (png || jpeg || /^candidates\//.test(item.name))) {
      repeats.push(
        Box({ children: [a, Box({ tag: 'span', text: ' 与「' + item.duplicate + '」内容相同' })] }),
      );
    } else if (png || jpeg)
      gallery.append(
        Box({
          tag: 'figure',
          children: [
            element('img', {
              attrs: { src: a.href, alt: name, loading: 'lazy', decoding: 'async' },
            }),
            Box({ tag: 'figcaption', children: [a] }),
          ],
        }),
      );
    else if (/^(logs\/|report\.json$|results\.json$)/.test(item.name)) diagnostics.push(a);
    else
      downloads.push(
        item.duplicate
          ? Box({
              children: [a, Box({ tag: 'span', text: ' 与「' + item.duplicate + '」内容相同' })],
            })
          : a,
      );
  }
  const output = readable(report.output);
  // Lead with anomalies and the swatch image. Keep all 256 possible entries available.
  const table = engine === 'palette' && report.palette?.entries.length > 16;
  // Give each encoding its own preview budget. Large early hits must not hide later modes.
  const variants =
    engine === 'strings' && Array.isArray(report.多编码字符串) ? report.多编码字符串 : [];
  const text = [
    outcome.message || report.error,
    engine === 'strings' ? report.note : '',
    outcome.message || table ? '' : engine === 'zsteg' ? zstegDisplayText(output) : output,
    engine === 'strings' ? '' : report.note,
  ]
    .map(readable)
    .filter(Boolean)
    .join('\n');
  if (text)
    card.append(
      Result({
        tag: 'pre',
        className: 'image-survey-text',
        text: engine === 'barcode' ? text : preview(text),
      }),
    );
  for (const variant of variants)
    card.append(Result({ tag: 'pre', className: 'image-survey-text', text: preview(variant) }));
  // Some adapters return named fields (e.g. byte counts and stream offsets) directly.
  const internal = [
    'status',
    'empty',
    'palette',
    ...(variants.length ? ['多编码字符串'] : []),
    ...(engine === 'animation' ? ['metadata'] : []),
    ...(engine === 'barcode' ? ['symbols'] : []),
    'output',
    'error',
    'note',
    'images',
    'png_images',
    'download',
    '引擎',
    '操作',
  ];
  const fields = Object.entries(report).filter(([key]) => !internal.includes(key));
  if (fields.length)
    card.append(
      DataList({
        items: fields.map(([key, value]) => [
          key,
          engine === 'animation' ? readable(value) : preview(readable(value)),
        ]),
      }),
    );
  if (gallery.childElementCount) card.append(gallery);
  if (table)
    card.append(
      Disclosure({
        children: [
          Box({
            tag: 'summary',
            text: '查看全部 ' + report.palette.entries.length + ' 个颜色索引',
          }),
          Result({ tag: 'pre', className: 'image-survey-text', text: output }),
        ],
      }),
    );
  if (downloads.length) card.append(Toolbar({ children: downloads }));
  if (repeats.length)
    card.append(
      Disclosure({
        children: [
          Box({ tag: 'summary', text: '已合并 ' + repeats.length + ' 个重复文件，可按原名下载' }),
          ...repeats,
        ],
      }),
    );
  if (!text && !fields.length && !gallery.childElementCount && !downloads.length && !repeats.length)
    card.append(
      EmptyState({
        text: outcome.kind === 'empty' ? '未发现符合条件的内容。' : '本项没有返回文字或提取文件。',
      }),
    );
  card.append(
    Disclosure({
      children: [
        Box({ tag: 'summary', text: '原始报告与日志' }),
        Toolbar({ children: diagnostics }),
      ],
    }),
  );
  return card;
}
