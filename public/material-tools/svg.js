import { section, node, action, field, input } from './panel.js';
const ns = 'http://www.w3.org/2000/svg';
const elements = new Set(
  'svg g defs symbol use path rect circle ellipse line polyline polygon text tspan title desc linearGradient radialGradient stop clipPath mask'.split(
    ' ',
  ),
);
const attrs = new Set(
  'x y width height x1 x2 y1 y2 cx cy r rx ry d points transform viewBox preserveAspectRatio fill stroke opacity fill-opacity stroke-opacity stroke-width stroke-linecap stroke-linejoin fill-rule clip-rule dx dy font-size font-weight text-anchor dominant-baseline offset stop-color stop-opacity gradientUnits gradientTransform display visibility spreadMethod fx fy fr clip-path mask clipPathUnits maskUnits maskContentUnits'.split(
    ' ',
  ),
);
function buildStructure(source, out) {
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw Error('此检查器不解析 DTD 或外部实体。');
  const xml = new DOMParser().parseFromString(source, 'image/svg+xml'),
    root = xml.documentElement;
  if (root.localName !== 'svg' || root.namespaceURI !== ns || xml.querySelector('parsererror'))
    throw Error('SVG 文档格式不正确。');
  if (root.getElementsByTagName('*').length > 6000) throw Error('SVG 超过 6000 个节点。');
  const prefix = 'svg-inspect-' + crypto.randomUUID() + '-',
    rows = [];
  let skipped = 0;
  function copy(el, depth, preview = true, blocked = false, inheritedVisibility = false) {
    if (depth > 100) throw Error('SVG 嵌套超过 100 层。');
    const style = (key) =>
      (el.style?.getPropertyValue(key) || el.getAttribute(key) || '').trim().toLowerCase();
    // Visibility can be overridden on a descendant. Display and group opacity cannot.
    const visibility = style('visibility');
    const invisible =
      ['hidden', 'collapse'].includes(visibility) ||
      (visibility !== 'visible' && inheritedVisibility);
    const suppressed =
      blocked ||
      style('display') === 'none' ||
      /^[+-]?(?:0+(?:\.0*)?|\.0+)%?$/.test(style('opacity')) ||
      el.hasAttribute('hidden');
    const hidden = suppressed || invisible;
    const text = [...el.childNodes]
      .filter((child) => child.nodeType === 3 || child.nodeType === 4)
      .map((child) => child.nodeValue)
      .join('');
    if (!preview || !elements.has(el.localName) || el.namespaceURI !== ns) {
      skipped++;
      rows.push({
        el: null,
        hidden,
        depth,
        name: el.localName,
        id: el.getAttribute('id'),
        text,
      });
      for (const child of el.children) copy(child, depth + 1, false, suppressed, invisible);
      return null;
    }
    const target = document.createElementNS(ns, el.localName),
      id = el.getAttribute('id');
    if (id) target.id = prefix + id;
    for (const attr of el.attributes) {
      let v = attr.value;
      const key = attr.localName;
      if (key === 'href' && el.localName === 'use' && /^#[\w.:-]+$/.test(v)) {
        target.setAttribute('href', '#' + prefix + v.slice(1));
        continue;
      }
      if (!attrs.has(key)) continue;
      if (/url\s*\(/i.test(v)) {
        if (!/^url\(#[\w.:-]+\)$/.test(v)) continue;
        v = v.replace('#', '#' + prefix);
      }
      if (/[\\;]|\/\*/.test(v)) continue;
      target.setAttribute(key, v);
    }
    if (hidden || visibility === 'visible')
      target.setAttribute('visibility', hidden ? 'hidden' : 'visible');
    rows.push({
      el: target,
      hidden,
      depth,
      name: el.localName,
      id,
      label:
        el.getAttributeNS('http://www.inkscape.org/namespaces/inkscape', 'label') ||
        el.getAttribute('inkscape:label'),
      text: ['text', 'tspan', 'title', 'desc'].includes(el.localName) ? text : '',
    });
    for (const child of el.childNodes) {
      if (child.nodeType === 1) {
        const clone = copy(child, depth + 1, true, suppressed, invisible);
        if (clone) target.append(clone);
      } else if (child.nodeType === 3 || child.nodeType === 4)
        target.append(document.createTextNode(child.nodeValue));
    }
    return target;
  }
  const svg = copy(root, 0),
    host = node('div'),
    shadow = host.attachShadow({ mode: 'closed' });
  svg.style.maxWidth = '100%';
  svg.style.maxHeight = '460px';
  shadow.append(svg);
  out.append(host);
  const box = svg.viewBox.baseVal,
    rect =
      box.width && box.height
        ? box
        : { x: 0, y: 0, width: svg.width.baseVal.value, height: svg.height.baseVal.value };
  const highlight = document.createElementNS(ns, 'rect');
  highlight.setAttribute('fill', 'none');
  highlight.setAttribute('stroke', '#ff7900');
  highlight.setAttribute('vector-effect', 'non-scaling-stroke');
  highlight.setAttribute('stroke-width', '3');
  svg.append(highlight);
  function bounds(el) {
    if (!el?.getBBox || !el.getScreenCTM() || !svg.getScreenCTM()) return null;
    try {
      const b = el.getBBox(),
        m = svg.getScreenCTM().inverse().multiply(el.getScreenCTM());
      const points = [
        [b.x, b.y],
        [b.x + b.width, b.y],
        [b.x, b.y + b.height],
        [b.x + b.width, b.y + b.height],
      ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
      const x = Math.min(...points.map((p) => p.x)),
        y = Math.min(...points.map((p) => p.y));
      return {
        x,
        y,
        width: Math.max(...points.map((p) => p.x)) - x,
        height: Math.max(...points.map((p) => p.y)) - y,
      };
    } catch {
      return null;
    }
  }
  const items = rows.map((row) => {
    const b = bounds(row.el),
      outside =
        !['svg', 'g', 'defs', 'symbol', 'mask', 'clipPath', 'title', 'desc'].includes(row.name) &&
        b &&
        (b.x < rect.x ||
          b.y < rect.y ||
          b.x + b.width > rect.x + rect.width ||
          b.y + b.height > rect.y + rect.height);
    return {
      ...row,
      b,
      outside,
      label:
        '·'.repeat(Math.min(row.depth, 12)) +
        ' ' +
        row.name +
        (row.el ? '' : '（仅结构）') +
        (row.id ? ' #' + row.id : '') +
        (row.label ? ' [' + row.label + ']' : '') +
        (row.text ? ' ' + row.text : '') +
        (row.hidden ? '（隐藏）' : '') +
        (outside ? '（超出画框）' : ''),
    };
  });

  return { svg, root, rect, highlight, rows, items, skipped };
}

export async function surveySvg(file, signal) {
  signal.throwIfAborted();
  if (!file || file.size > 8 * 1024 * 1024) throw Error('SVG 结构检查最多 8 MB。');
  const source = await file.text();
  signal.throwIfAborted();
  const stage = node('div');
  // Measure the same allow-listed projection used by the interactive inspector.
  stage.setAttribute('aria-hidden', 'true');
  stage.inert = true;
  stage.style.cssText =
    'position:fixed;left:-20000px;top:0;width:1000px;opacity:0;pointer-events:none';
  document.body.append(stage);
  try {
    const { root, items, skipped } = buildStructure(source, stage);
    const nodes = items.map(({ name, id, text, depth, hidden, outside, b }) => ({
      name,
      id,
      depth,
      hidden,
      outside: Boolean(outside),
      text,
      bounds: b,
    }));
    const clues = items.filter(
      (r) =>
        r.hidden ||
        r.outside ||
        (['text', 'tspan', 'desc', 'title'].includes(r.name) && r.text.trim()),
    );
    return {
      report: {
        status: 'ok',
        empty: clues.length === 0,
        output: clues.map((r) => r.label).join('\n') || '未发现明确隐藏、超出画框或带文字的对象。',
        画框: root.getAttribute('viewBox') || '未声明',
        结构节点: items.length,
        隐藏节点: items.filter((r) => r.hidden).length,
        超出画框: items.filter((r) => r.outside).length,
        仅列结构: skipped,
        note: '仅检查显式隐藏属性、行内可见性和白名单图形边界。外链、脚本和样式表未执行。',
      },
      items: [
        {
          name: 'svg-structure.json',
          bytes: new TextEncoder().encode(JSON.stringify(nodes, null, 2)),
        },
      ],
    };
  } finally {
    stage.remove();
  }
}

export function svgInspector(getFile) {
  return section('SVG 图层与结构检查', '查看 SVG 结构', async (ctx) => {
    const f = getFile();
    if (!f || f.size > 8 * 1024 * 1024) throw Error('请选择 8 MB 以内的 SVG。');
    const source = await f.text();
    ctx.check();
    const { svg, root, rect, highlight, rows, items, skipped } = buildStructure(source, ctx.out);
    const list = node('div'),
      q = input('search', ''),
      info = node('p');
    ctx.out.append(
      node(
        'p',
        'viewBox：' +
          (root.getAttribute('viewBox') || '未声明') +
          ' · ' +
          rows.length +
          ' 个结构节点 · ' +
          skipped +
          ' 个节点仅展示结构；外链、脚本与样式表均不加载。',
      ),
      field('查找标签、ID 或文字', q),
      info,
      list,
    );
    const initialBox = [rect.x, rect.y, rect.width, rect.height];
    info.before(action('恢复原始画框', () => svg.setAttribute('viewBox', initialBox.join(' '))));
    function draw() {
      list.replaceChildren(
        ...items
          .filter((r) => r.label.toLowerCase().includes(q.value.toLowerCase()))
          .map((r) =>
            action(r.label, () => {
              info.textContent = r.label;
              if (r.outside && r.b) {
                const gap = Math.max(1, Math.max(r.b.width, r.b.height) * 0.08);
                svg.setAttribute(
                  'viewBox',
                  [r.b.x - gap, r.b.y - gap, r.b.width + 2 * gap, r.b.height + 2 * gap].join(' '),
                );
              } else svg.setAttribute('viewBox', initialBox.join(' '));
              if (r.b) for (const [k, v] of Object.entries(r.b)) highlight.setAttribute(k, v);
              else highlight.setAttribute('width', '0');
            }),
          ),
      );
    }
    q.oninput = draw;
    draw();
  });
}
