import { section, action, field, select, input, node, download } from '../material-tools/panel.js';
export function csvInspector(getText) {
  const delimiter = select([
    ['', '自动'],
    [',', '逗号'],
    ['\t', '制表符'],
    [';', '分号'],
    ['|', '竖线'],
  ]);
  const tool = section('CSV 表格分析', '分析当前输入', async (ctx) => {
    const { default: Papa } = await import('../vendor/document-tools/papaparse.mjs');
    const source = await getText();
    ctx.check();
    if (!source.trim()) throw Error('请先输入 CSV。');
    const parsed = Papa.parse(source.replace(/^\uFEFF/, ''), {
      delimiter: delimiter.value,
      skipEmptyLines: false,
      dynamicTyping: false,
    });
    const error = parsed.errors.find((e) => e.code !== 'UndetectableDelimiter');
    if (error) throw Error('CSV 第 ' + ((error.row ?? 0) + 1) + ' 行：' + error.message);
    const data = parsed.data;
    if (/[\r\n]$/.test(source) && data.at(-1)?.join('') === '') data.pop();
    const header = data.shift() || [];
    let width = header.length;
    for (const row of data) width = Math.max(width, row.length);
    const columns = Array.from({ length: width }, (_, i) => header[i] || '第 ' + (i + 1) + ' 列');
    const counts = new Map();
    for (const row of data) {
      const k = JSON.stringify(row);
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const duplicates = input('checkbox');
    const col = select(columns.map((s, i) => [String(i), s])),
      search = input('search', ''),
      order = select([
        ['', '原顺序'],
        ['asc', '升序'],
        ['desc', '降序'],
      ]),
      distinct = input('checkbox'),
      missing = input('checkbox');
    const info = node('p'),
      table = node('table'),
      previous = action('上一页', () => {
        page--;
        draw();
      }),
      next = action('下一页', () => {
        page++;
        draw();
      });
    let page = 0,
      rows = [];
    function draw() {
      const idx = Number(col.value),
        seen = new Set(),
        query = search.value.toLocaleLowerCase();
      rows = data.filter((row) => {
        const v = row[idx] || '';
        if (!v.toLocaleLowerCase().includes(query) || (missing.checked && v.trim())) return false;
        if (duplicates.checked && counts.get(JSON.stringify(row)) < 2) return false;
        if (distinct.checked) {
          const key = JSON.stringify(row);
          if (seen.has(key)) return false;
          seen.add(key);
        }
        return true;
      });
      if (order.value)
        rows.sort(
          (a, b) =>
            (a[idx] || '').localeCompare(b[idx] || '', 'zh', { numeric: true }) *
            (order.value === 'asc' ? 1 : -1),
        );
      const values = rows.map((row) => row[idx] || ''),
        empty = values.filter((v) => !v.trim()).length;
      const nums = values.filter((v) => v.trim() && Number.isFinite(Number(v))).map(Number);
      let min = Infinity,
        max = -Infinity,
        sum = 0;
      for (const n of nums) {
        min = Math.min(min, n);
        max = Math.max(max, n);
        sum += n;
      }
      info.textContent =
        '共 ' +
        data.length +
        ' 行，当前 ' +
        rows.length +
        ' 行 · ' +
        columns[idx] +
        '：缺失 ' +
        empty +
        '，不同值 ' +
        new Set(values).size +
        (nums.length
          ? '，数值 ' +
            nums.length +
            '，最小 ' +
            min +
            '，最大 ' +
            max +
            '，均值 ' +
            sum / nums.length
          : '') +
        ' · 第 ' +
        (page + 1) +
        ' / ' +
        Math.max(1, Math.ceil(rows.length / 50)) +
        ' 页';
      const line = (row, tag) => {
        const tr = node('tr');
        tr.append(...columns.map((_, i) => node(tag, row[i] ?? '')));
        return tr;
      };
      table.replaceChildren(
        line(columns, 'th'),
        ...rows.slice(page * 50, (page + 1) * 50).map((row) => line(row, 'td')),
      );
      previous.disabled = !page;
      next.disabled = (page + 1) * 50 >= rows.length;
    }
    for (const control of [col, search, order, distinct, missing, duplicates])
      control.addEventListener('input', () => {
        page = 0;
        draw();
      });
    const scroll = node('div');
    scroll.style.overflowX = 'auto';
    scroll.append(table);
    ctx.out.append(
      field('分析列', col),
      field('此列包含', search),
      field('排序', order),
      field('仅重复行', duplicates),
      field('整行去重', distinct),
      field('仅缺失值', missing),
      info,
      scroll,
      previous,
      next,
      action('导出当前 CSV', () =>
        download(
          new Blob(
            ['\uFEFF', Papa.unparse([header, ...rows], { delimiter: parsed.meta.delimiter })],
            { type: 'text/csv' },
          ),
          '筛选结果.csv',
        ),
      ),
    );
    draw();
  });
  tool.sources([['Papa Parse', 'https://www.papaparse.com/']]);
  tool.controls.append(field('分隔符（首行为列名）', delimiter));
  return tool;
}
