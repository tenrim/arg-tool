import {
  Box,
  Button,
  Card,
  CheckGroup,
  Disclosure,
  Field,
  FormGrid,
  Input,
  ImageInputPreview,
  Option,
  Select,
  Status,
  Textarea,
  Toolbar,
  onDisconnect,
  setTextareaValue,
  updateStatus,
} from './ui/index.js';
import { resultRecording } from './result-recording.js';
import { pngPalette } from './png-palette.js';
import { rgbaBytes } from './image-png.js';
export { pngPalette } from './png-palette.js';
export function mountStegExtras(
  host,
  { getImage, decodeImage, request, apply, stop, resetEmbedding },
) {
  const payload = Input({ id: 'steg-embed-file', type: 'file' }),
    hidden = Input({ id: 'steg-hidden-image', type: 'file', attrs: { accept: 'image/*' } }),
    channel = Select({ id: 'steg-embed-channel' });
  function fileField(label, input) {
    const preview = ImageInputPreview();
    input.addEventListener('change', () => preview.show(input.files[0]));
    return Box({ children: [Field({ label, control: input }), preview.node] });
  }
  for (const c of 'rgb') channel.append(Option(c.toUpperCase(), c));
  const bit = Input({ id: 'steg-embed-bit', type: 'number', value: 0, attrs: { min: 0, max: 7 } }),
    pad = Input({ id: 'steg-pad', type: 'checkbox' }),
    status = Status({}),
    output = Textarea({
      id: 'steg-extra-output',
      attrs: { readonly: true, 'aria-label': '完整调色板与嵌入记录' },
      autoSize: true,
      maxRows: 12,
    });
  let revision = 0,
    loading;
  const recording = resultRecording({
    id: 'steg-extra-result',
    anchor: output,
    panel: host.closest('.panel'),
  });
  const cancel = () => {
    revision++;
    loading?.abort();
    loading = null;
    stop();
  };
  const clear = () => {
    cancel();
    recording.clear();
    setTextareaValue(output, '');
    updateStatus(status, '');
    resetEmbedding();
  };
  function options() {
    const selectedBits = {};
    for (const c of 'rgba')
      selectedBits[c] = [...document.querySelectorAll('#steg-bit-table input:checked')]
        .filter((n) => n.dataset.channel === c)
        .map((n) => Number(n.dataset.bit));
    return {
      selectedBits,
      pixelOrder: document.getElementById('lsb-pixel-order').value,
      bitOrder: document.getElementById('lsb-bit-order').value,
      channelOrder: document.getElementById('lsb-channels').value,
      pad: pad.checked,
    };
  }
  const execute = async (action) => {
    clear();
    const current = revision,
      image = getImage();
    if (!image) {
      updateStatus(status, '请先选择载体图片。', 'error');
      return;
    }
    try {
      let text;
      if (action === 'rgba') {
        const raw = rgbaBytes(image.samples ?? image.storedPixels ?? image.pixels);
        const file = new File(
          [raw],
          '原始像素-' +
            image.width +
            'x' +
            image.height +
            (image.samples ? '-16bit-BE' : '') +
            '.rgba',
          {
            type: 'application/octet-stream',
          },
        );
        recording.publish({ files: [file] });
        const a = Box({ tag: 'a' }),
          u = URL.createObjectURL(file);
        a.href = u;
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(u), 1000);
        text = JSON.stringify(
          {
            width: image.width,
            height: image.height,
            channels: 'RGBA',
            bitsPerChannel: image.samples ? 16 : 8,
            ...(image.samples ? { byteOrder: '大端（高字节在前）' } : {}),
            bytes: raw.length,
          },
          null,
          2,
        );
      } else if (action === 'palette') {
        const raw = new Uint8Array(await image.file.arrayBuffer());
        if (current !== revision || getImage() !== image) return;
        text = JSON.stringify(pngPalette(raw), null, 2);
        recording.publish({ text, name: '原始PNG调色板.json' });
      } else {
        let result;
        if (action === 'embed') {
          const f = payload.files[0];
          if (!f?.size || f.size > 1024 * 1024) throw Error('请选择不超过 1 MB 的非空载荷文件');
          const bytes = new Uint8Array(await f.arrayBuffer());
          if (current !== revision || getImage() !== image) return;
          result = await request('embed', { ...options(), payload: bytes });
          text =
            (image.samples
              ? '已在 16 位样本中嵌入完整载荷。'
              : '已按 StegOnline 原始算法嵌入完整载荷。') +
            '嵌入仅更新当前视图，原图保留。上游数据嵌入不支持 Alpha 通道。';
        } else {
          const f = hidden.files[0];
          if (!f || f.size > 32 * 1024 * 1024) throw Error('请选择最多 32 MB 的隐藏图片');
          loading = new AbortController();
          const decoded = await decodeImage(f, loading.signal);
          if (current !== revision || getImage() !== image) return;
          if (decoded.width > image.width || decoded.height > image.height)
            throw Error('隐藏图片必须完整放入载体，不会裁切');
          result = await request('embed-image', {
            hidden: decoded,
            channel: channel.value,
            bit: bit.valueAsNumber,
          });
          text = '已使用 StegOnline 原始黑白极性嵌入所选通道图像。';
        }
        if (current !== revision || getImage() !== image) return;
        apply(result, image.width, image.height);
      }
      if (current !== revision || getImage() !== image) return;
      setTextareaValue(output, text);
      updateStatus(status, '完成', 'success');
    } catch (e) {
      if (current === revision) updateStatus(status, e?.message || String(e), 'error');
    }
  };
  const root = Card({
    id: 'steg-extras',
    title: '原始调色板与像素',
    children: [
      Toolbar({
        children: [
          Button({ text: '原始调色板', on: { click: () => execute('palette') } }),
          Button({ text: '下载原始 RGBA', on: { click: () => execute('rgba') } }),
        ],
      }),
      Disclosure({
        preference: 'advancedParameters',
        children: [
          Box({ tag: 'summary', text: '嵌入与验证（进阶）' }),
          FormGrid({
            children: [
              fileField('数据载荷（复用上方 RGB 位平面及顺序）', payload),
              fileField('隐藏图片', hidden),
              Field({ label: '图片嵌入通道', control: channel }),
              Field({ label: '图片嵌入位平面', control: bit }),
            ],
          }),
          CheckGroup({
            label: '数据嵌入选项',
            children: [Field({ label: '载荷结束后将所选位补零', control: pad })],
          }),
          Toolbar({
            children: [
              Button({ text: '嵌入数据', on: { click: () => execute('embed') } }),
              Button({ text: '嵌入图片', on: { click: () => execute('image') } }),
              Button({ text: '停止', on: { click: clear } }),
            ],
          }),
        ],
      }),
      status,
      output,
    ],
  });
  host.append(root);
  for (const node of [payload, hidden, channel, bit, pad]) node.addEventListener('input', clear);
  const changed = () => {
    clear();
    for (const field of [payload, hidden]) {
      field.value = '';
      field.dispatchEvent(new Event('change'));
    }
  };
  document.addEventListener('arg:imagechange', changed);
  const task = ({ detail }) => {
    if (detail?.panel === 'image') cancel();
  };
  document.addEventListener('arg:nativetaskchange', task);
  onDisconnect(root, () => {
    cancel();
    document.removeEventListener('arg:imagechange', changed);
    document.removeEventListener('arg:nativetaskchange', task);
  });
  return clear;
}
