import {
  $,
  field,
  area,
  button,
  status,
  action,
  mount,
  setStatus,
  download,
} from '../round1/common.js';
import { coordinate, dms, timeValue, formatTime } from './coordinate-values.js';
import { resultRecording } from '../result-recording.js';
export function initCoordinates() {
  mount(
    'coordinates',
    '坐标与时间',
    `<div class="surface"><h2>经纬度与网格坐标</h2><div class="r1-controls">${field('纬度 / N 为正', `<input id="coord-lat" placeholder="39.9" maxlength="80">`)}${field('经度 / E 为正', `<input id="coord-lon" placeholder="116.4" maxlength="80">`)}${button('coord-run', '转换坐标', true)}</div><div class="r1-controls">${field('反向解码格式', `<select id="coord-format"><option value="mgrs">MGRS 军事网格</option><option value="utm">UTM 通用横轴墨卡托</option><option value="geohash">Geohash 地理哈希</option></select>`)}${field('编码 / UTM 米制坐标', `<input id="coord-code" placeholder="UTM：50 N 448000 4417000" maxlength="128">`)}${button('coord-decode', '解码并填入经纬度')}</div>${field('转换结果', area('coord-output', '', 8))}${button('coord-save', '导出坐标')}${status('coord-status')}</div><div class="surface r1-gap"><h2>时间戳、儒略日与时区</h2><div class="r1-controls">${field('输入格式', `<select id="time-format"><option value="iso">ISO 日期（包含时区）</option><option value="seconds">Unix 时间戳 / 秒</option><option value="milliseconds">Unix 时间戳 / 毫秒</option><option value="jd">儒略日 JD</option><option value="mjd">修正儒略日 MJD</option></select>`)}${field('时间值', `<input id="time-input" placeholder="2026-10-08T12:00:00+08:00" maxlength="80">`)}${field('显示时区', `<select id="time-zone"><option value="UTC">世界协调时 UTC</option><option value="Asia/Shanghai">中国 / 上海</option><option value="Asia/Tokyo">日本 / 东京</option><option value="Europe/London">英国 / 伦敦</option><option value="Europe/Paris">法国 / 巴黎</option><option value="America/New_York">美国 / 纽约</option><option value="America/Los_Angeles">美国 / 洛杉矶</option><option value="Australia/Sydney">澳大利亚 / 悉尼</option></select>`)}${button('time-run', '转换时间', true)}${button('time-now', '填入当前 UTC')}</div>${field('时间换算结果', area('time-output', '', 8))}${button('time-save', '导出时间')}${status('time-status')}</div>`,
    [
      ['Proj4js 2.22.0', 'https://github.com/proj4js/proj4js', 'WGS84 经纬度与 UTM 投影换算 · MIT'],
      ['MGRS 2.2.0', 'https://github.com/proj4js/mgrs', '军事网格编码和网格中心解码 · MIT'],
      ['node-geohash 0.6.4', 'https://github.com/sunng87/node-geohash', 'Geohash 编码与解码 · MIT'],
      [
        '浏览器 Intl / Date',
        'https://developer.mozilla.org/zh-CN/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat',
        '时区与夏令时显示；时间戳、儒略日和球面距离为本站换算',
      ],
    ],
  );
  const coords = resultRecording({
      id: 'coordinates-result',
      anchor: $('coord-save'),
      onLeave: cancelPending,
    }),
    time = resultRecording({ id: 'time-result', anchor: $('time-save') });
  $('coord-output').readOnly = $('time-output').readOnly = true;
  function display(model, p, fill = false) {
    const [lat, lon] = model.decimalFields(p);
    if (fill) {
      $('coord-lat').value = lat;
      $('coord-lon').value = lon;
    }
    $('coord-output').value =
      `纬度：${lat}\n经度：${lon}\n度分秒：${dms(p.lat, true)} ${dms(p.lon, false)}\nUTM：${p.utm ? `${p.zone} ${p.hemisphere} ${p.utm[0].toFixed(3)} ${p.utm[1].toFixed(3)} 米` : '超出适用纬度'}\nMGRS：${p.mgrs || '超出适用纬度'}\nGeohash：${p.geohash}`;
    coords.publish({ text: $('coord-output').value, name: '坐标.txt' });
    setStatus('coord-status', '坐标转换完成。');
  }
  let revision = 0;
  let loading = false;
  function cancelPending() {
    revision++;
    if (loading) setStatus('coord-status', '');
    loading = false;
  }
  async function loadProjection() {
    const current = ++revision;
    loading = true;
    coords.clear();
    $('coord-output').value = '';
    setStatus('coord-status', '正在载入坐标组件…');
    try {
      const model = await import('./coordinates-engine.js');
      return current === revision ? model : null;
    } catch (error) {
      if (current === revision) throw error;
      return null;
    } finally {
      if (current === revision) loading = false;
    }
  }
  for (const id of ['coord-lat', 'coord-lon', 'coord-code', 'coord-format'])
    $(id).oninput = () => {
      cancelPending();
      coords.clear();
      $('coord-output').value = '';
      setStatus('coord-status', '');
    };
  action('coord-run', 'coord-status', async () => {
    const model = await loadProjection();
    if (!model) return;
    display(
      model,
      model.convertPoint(
        coordinate($('coord-lat').value, true),
        coordinate($('coord-lon').value, false),
      ),
    );
  });
  action('coord-decode', 'coord-status', async () => {
    const model = await loadProjection();
    if (!model) return;
    const p = model.reversePoint($('coord-format').value, $('coord-code').value.trim());
    display(model, p, true);
  });
  action('coord-save', 'coord-status', () => {
    if (!$('coord-output').value) throw Error('请先转换坐标。');
    download($('coord-output').value, '坐标.txt');
  });
  for (const id of ['time-format', 'time-input', 'time-zone'])
    $(id).oninput = () => {
      time.clear();
      $('time-output').value = '';
      setStatus('time-status', '');
    };
  $('time-now').onclick = () => {
    time.clear();
    $('time-format').value = 'iso';
    $('time-input').value = new Date().toISOString();
    $('time-output').value = '';
    setStatus('time-status', '已填入当前 UTC，可点击转换。');
  };
  action('time-run', 'time-status', () => {
    time.clear();
    $('time-output').value = '';
    const r = formatTime(
      timeValue($('time-format').value, $('time-input').value),
      $('time-zone').value,
    );
    $('time-output').value =
      `UTC：${r.iso}${r.iso.startsWith('-') || r.iso.startsWith('0000') ? '（天文纪年，0 年对应公元前 1 年）' : ''}\n${$('time-zone').selectedOptions[0].text}：${r.local}\nUnix 秒：${r.seconds}\nUnix 毫秒：${r.milliseconds}\n儒略日 JD：${r.jd.toFixed(8)}\n修正儒略日 MJD：${r.mjd.toFixed(8)}`;
    time.publish({ text: JSON.stringify(r, null, 2), name: '时间换算.json' });
    setStatus('time-status', '时间转换完成。');
  });
  action('time-save', 'time-status', () => {
    if (!$('time-output').value) throw Error('请先转换时间。');
    download($('time-output').value, '时间换算.txt');
  });
}
