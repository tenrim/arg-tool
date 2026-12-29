import { UNICODE_BLOCK_LABELS } from './unicode-labels.js';
import { element as uiElement, Option as uiOption } from '../ui/index.js';
import { mountColorPicker } from './color-picker.js';
import { mountTarotDeck } from './tarot-deck.js';
import { BAGUA_ORDERS, BAGUA_DIRECTIONS, geologicalName } from './visual-core.js';
import { mountDiscoveryBrowser } from '../discovery/reference-browser.js';
import { appendDiscoveryActions } from '../discovery/bridge.js';
import { mountSharedPlaceBrowser } from '../capabilities/reference-workspaces.js';
const ns = 'http://www.w3.org/2000/svg',
  cache = new Map();
const el = uiElement;
const svgEl = (tag, attrs = {}) => {
  const n = document.createElementNS(ns, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};
const button = (text, action, cls = 'secondary-button') => {
  const b = el('button', text, cls);
  b.type = 'button';
  b.onclick = action;
  return b;
};
const load = (name) => {
  if (!cache.has(name)) {
    const task = fetch(new URL('../vendor/reference/' + name + '.json', import.meta.url))
      .then((r) => {
        if (!r.ok) throw Error('浏览资料载入失败，请重试。');
        return r.json();
      })
      .catch((e) => {
        cache.delete(name);
        throw e;
      });
    cache.set(name, task);
  }
  return cache.get(name);
};
const heading = (host, text) => host.append(el('h3', text));
function lines(bits, cls = 'ref-mini-lines') {
  const n = el('span', undefined, cls);
  n.setAttribute('aria-hidden', 'true');
  for (const bit of [...bits].reverse()) {
    const l = el('span', undefined, bit ? 'yang' : 'yin');
    l.append(el('i'));
    if (!bit) l.append(el('i'));
    n.append(l);
  }
  return n;
}
function marked(host, selected) {
  for (const b of host.querySelectorAll('[data-choice]')) {
    const active = b.dataset.choice === String(selected);
    b.classList.toggle('is-selected', active);
    b.setAttribute('aria-pressed', String(active));
  }
}

export function mountReferenceBrowser(panel, tool, api) {
  if (['countries', 'currencies', 'airports', 'ports'].includes(tool.id))
    return mountSharedPlaceBrowser(panel, tool, api);
  if (['marine', 'sky'].includes(tool.id)) return mountDiscoveryBrowser(panel, tool, api);
  const { id } = tool,
    root = el('section', undefined, 'ref-browser ref-card');
  root.id = id + '-browser';
  root.setAttribute('aria-labelledby', id + '-browser-heading');
  const head = el('div', undefined, 'ref-visual-head'),
    title = el('h2', '图形浏览');
  title.id = id + '-browser-heading';
  head.append(title);
  const toggle = button('收起图形', () => {
    const hidden = !body.hidden;
    body.hidden = hidden;
    root.classList.toggle('ref-visual-collapsed', hidden);
    toggle.textContent = hidden ? '展开图形' : '收起图形';
    toggle.setAttribute('aria-expanded', String(!hidden));
  });
  toggle.setAttribute('aria-expanded', 'true');
  toggle.setAttribute('aria-controls', id + '-visual-body');
  head.append(toggle);
  root.append(head);
  const body = el('div', undefined, 'ref-visual-body');
  body.id = id + '-visual-body';
  const stage = el('div', undefined, 'ref-visual-stage'),
    detail = el('aside', undefined, 'ref-visual-detail');
  detail.setAttribute('aria-label', '点选资料');
  body.append(stage, detail);
  root.append(body);
  panel.querySelector('.ref-layout').before(root);
  const resetDetail = () => detail.replaceChildren(el('h3', '点选后查看资料'));
  resetDetail();
  let ready = false,
    loading = false,
    plotRefresh = null,
    followSelection = false,
    colorPicker = null,
    tarotDeck = null;
  // The shared shell retains scroll padding for older operation bars; use the
  // actual single-header offset here so mobile details land directly in view.
  const scrollTo = (n) =>
    window.scrollTo({
      top: Math.max(0, n.getBoundingClientRect().top + window.scrollY - 88),
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  const pick = (selection, follow = true) => {
    api.select(selection);
    followSelection = follow;
  };
  const updateDetail = (result) => {
    detail.replaceChildren();
    if (!result.items.length) {
      detail.append(el('p', result.note || '没有匹配资料。', 'ref-note'));
      return;
    }
    if (result.total > 1)
      detail.append(el('p', `共 ${result.total} 项；下方可查看全部结果。`, 'ref-note'));
    const r = result.items[0];
    if (r.flag) {
      const img = el('img');
      img.src = new URL('../vendor/reference/flags/' + r.flag + '.svg', import.meta.url).href;
      img.alt = r.title + '旗帜';
      img.className = 'ref-flag';
      detail.append(img);
    }
    if (r.swatch) {
      const sw = el('span', undefined, 'ref-swatch');
      sw.style.backgroundColor = r.swatch;
      detail.append(sw);
    }
    detail.append(el('h3', r.title));
    if (r.lines) detail.append(lines(r.lines));
    const dl = el('dl', undefined, 'ref-data');
    for (const [k, v] of r.fields.slice(0, 8)) dl.append(el('dt', k), el('dd', v));
    detail.append(dl);
    appendDiscoveryActions(detail, r);
    detail.append(
      button('查看完整结果', () => scrollTo(panel.querySelector('.ref-results'))),
      button('返回图形', () => scrollTo(root)),
    );
  };
  async function activate() {
    if (ready || loading) return;
    loading = true;
    stage.replaceChildren(el('p', '正在载入浏览资料…', 'ref-note'));
    try {
      if (id === 'iching') {
        const data = await load('iching');
        stage.replaceChildren();
        buildBagua(data);
      } else if (id === 'unicode') {
        const blocks = await load('unicode-blocks');
        stage.replaceChildren();
        buildUnicode(blocks);
      } else if (id === 'tarot') {
        const cards = await load('tarot');
        stage.replaceChildren();
        buildTarot(cards);
      } else if (id === 'colors') {
        stage.replaceChildren();
        buildColors();
      } else if (id === 'geology') {
        const data = await load('geology');
        stage.replaceChildren();
        buildGeology(data);
      }
      ready = true;
      root.dataset.ready = 'true';
    } catch {
      stage.replaceChildren(
        el('p', '浏览资料载入失败，查询表单仍可使用。', 'ref-note'),
        button('重新载入', activate),
      );
    } finally {
      loading = false;
    }
  }
  function buildBagua(data) {
    heading(stage, '八卦图');
    const toolbar = el('div', undefined, 'ref-visual-toolbar'),
      order = el('select');
    order.setAttribute('aria-label', '八卦排列');
    order.id = 'iching-arrangement';
    order.append(uiOption('先天八卦', 'early'), uiOption('后天八卦', 'later'));
    const mode = el('select');
    mode.setAttribute('aria-label', '八卦图点选方式');
    mode.id = 'iching-visual-mode';
    mode.append(uiOption('查看八卦资料', 'trigram'), uiOption('组合六十四卦', 'compose'));
    toolbar.append(order, mode);
    stage.append(toolbar);
    let top = 1,
      bottom = 1,
      slot = 'top',
      selected = null;
    const compose = el('div', undefined, 'ref-visual-toolbar'),
      upper = button('上卦：乾', () => {
        slot = 'top';
        sync();
      }),
      lower = button('下卦：乾', () => {
        slot = 'bottom';
        sync();
      }),
      make = button('查看组合', () => showHex(), 'primary-button');
    compose.append(upper, lower, make);
    compose.hidden = true;
    stage.append(compose);
    const chart = svgEl('svg', {
      viewBox: '0 0 500 500',
      class: 'ref-bagua',
      role: 'group',
      'aria-label': '八卦图，南上北下',
    });
    stage.append(chart);
    const name = (n) =>
      data.trigrams
        .find((t) => t.number === n)
        .chineseName.replace('離', '离')
        .replace('兌', '兑');
    const sync = () => {
      upper.textContent = '上卦：' + name(top);
      lower.textContent = '下卦：' + name(bottom);
      upper.setAttribute('aria-pressed', String(slot === 'top'));
      lower.setAttribute('aria-pressed', String(slot === 'bottom'));
      compose.hidden = mode.value !== 'compose';
    };
    function showHex() {
      const r = data.hexagrams.find((r) => r.topTrigram === top && r.bottomTrigram === bottom);
      pick({ query: r.chineseName, mode: 'hexagram', recordId: String(r.number), lines: r.lines });
    }
    const select = (n) => {
      selected = n;
      draw();
      if (mode.value === 'compose') {
        if (slot === 'top') top = n;
        else bottom = n;
        sync();
        showHex();
      } else {
        const r = data.trigrams.find((t) => t.number === n);
        pick({ query: r.chineseName, mode: 'trigram', recordId: String(n), lines: r.lines });
      }
    };
    function draw() {
      chart.replaceChildren();
      const point = (r, a) => [250 + r * Math.cos(a), 250 + r * Math.sin(a)];
      BAGUA_ORDERS[order.value].forEach((number, i) => {
        const a = ((i * 45 - 90) * Math.PI) / 180,
          start = a - Math.PI / 8,
          end = a + Math.PI / 8,
          p1 = point(85, start),
          p2 = point(216, start),
          p3 = point(216, end),
          p4 = point(85, end),
          group = svgEl('g', {
            role: 'button',
            tabindex: '0',
            'aria-label': name(number) + ' · ' + BAGUA_DIRECTIONS[i],
            'aria-pressed': String(number === selected),
            'data-trigram': number,
            class: 'ref-bagua-sector',
          });
        group.append(
          svgEl('path', { d: `M${p1}L${p2}A216 216 0 0 1 ${p3}L${p4}A85 85 0 0 0 ${p1}Z` }),
        );
        const r = data.trigrams.find((t) => t.number === number),
          center = point(150, a);
        for (const [j, bit] of [...r.lines].reverse().entries()) {
          const y = center[1] - 28 + j * 10;
          if (bit)
            group.append(
              svgEl('path', { d: `M${center[0] - 23} ${y}h46`, class: 'ref-bagua-line' }),
            );
          else
            group.append(
              svgEl('path', { d: `M${center[0] - 23} ${y}h17m12 0h17`, class: 'ref-bagua-line' }),
            );
        }
        const text = svgEl('text', { x: center[0], y: center[1] + 28, 'text-anchor': 'middle' });
        text.textContent = name(number) + ' · ' + r.chineseImage;
        group.append(text);
        const direction = point(238, a),
          dir = svgEl('text', {
            x: direction[0],
            y: direction[1] + 5,
            'text-anchor': 'middle',
            class: 'ref-bagua-direction',
          });
        dir.textContent = BAGUA_DIRECTIONS[i];
        chart.append(group, dir);
        group.onclick = () => select(number);
        group.onkeydown = (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            select(number);
            chart.querySelector(`[data-trigram="${number}"]`).focus();
          } else if (['ArrowRight', 'ArrowLeft'].includes(e.key)) {
            e.preventDefault();
            const nodes = chart.querySelectorAll('[data-trigram]');
            nodes[(i + (e.key === 'ArrowRight' ? 1 : 7)) % 8].focus();
          }
        };
      });
      const yin = svgEl('g', { 'aria-hidden': 'true' });
      yin.append(
        svgEl('circle', { cx: 250, cy: 250, r: 66, class: 'ref-taiji-base' }),
        svgEl('path', {
          d: 'M250 184A66 66 0 0 1 250 316A33 33 0 0 1 250 250A33 33 0 0 0 250 184Z',
          class: 'ref-taiji-half',
        }),
        svgEl('circle', { cx: 250, cy: 217, r: 9, class: 'ref-taiji-dot-dark' }),
        svgEl('circle', { cx: 250, cy: 283, r: 9, class: 'ref-taiji-dot-light' }),
      );
      chart.append(yin);
    }
    order.onchange = draw;
    mode.onchange = sync;
    draw();
    sync();
    const all = el('details', undefined, 'ref-visual-directory');
    all.append(el('summary', '六十四卦总览 · 文王卦序'));
    const grid = el('div', undefined, 'ref-hexagram-grid');
    for (const r of data.hexagrams) {
      const b = button(
        '',
        () => {
          marked(grid, r.number);
          top = r.topTrigram;
          bottom = r.bottomTrigram;
          sync();
          pick({
            query: r.chineseName,
            mode: 'hexagram',
            recordId: String(r.number),
            lines: r.lines,
          });
        },
        'ref-hexagram-choice',
      );
      b.dataset.choice = r.number;
      b.setAttribute('aria-pressed', 'false');
      b.append(lines(r.lines), el('span', r.number + ' ' + r.chineseName));
      grid.append(b);
    }
    all.append(grid);
    body.after(all);
  }
  function buildUnicode(blocks) {
    heading(stage, '字符表');
    const common = UNICODE_BLOCK_LABELS;
    const toolbar = el('div', undefined, 'ref-visual-toolbar'),
      select = el('select');
    select.setAttribute('aria-label', 'Unicode 字符区块');
    select.id = 'unicode-block';
    for (const [start, end, name] of blocks)
      select.append(uiOption((common[name] ? common[name] + ' · ' : '') + name, start));
    select.value = String(blocks.find((b) => b[2] === 'Mathematical Operators')[0]);
    toolbar.append(select);
    stage.append(toolbar);
    const shortcuts = el('div', undefined, 'ref-visual-toolbar');
    for (const name of [
      'Basic Latin',
      'Arrows',
      'Braille Patterns',
      'Emoticons',
      'CJK Unified Ideographs',
    ])
      shortcuts.append(
        button(common[name], () => {
          select.value = String(blocks.find((b) => b[2] === name)[0]);
          page = 0;
          draw();
        }),
      );
    stage.append(shortcuts);
    const grid = el('div', undefined, 'ref-character-grid'),
      pager = el('div', undefined, 'ref-visual-toolbar');
    stage.append(grid, pager);
    let page = 0;
    function draw() {
      grid.replaceChildren();
      pager.replaceChildren();
      const block = blocks.find((b) => String(b[0]) === select.value),
        start = block[0] + page * 64,
        end = Math.min(block[1], start + 63);
      for (let cp = start; cp <= end; cp++) {
        const hex = cp.toString(16).toUpperCase().padStart(4, '0'),
          b = button(
            '',
            () => {
              marked(grid, hex);
              pick({ query: 'U+' + hex, mode: 'character' });
            },
            'ref-character-choice',
          );
        b.dataset.choice = hex;
        b.setAttribute('aria-label', 'U+' + hex);
        b.setAttribute('aria-pressed', 'false');
        b.append(
          el('span', cp < 32 || (cp >= 127 && cp <= 159) ? '·' : String.fromCodePoint(cp)),
          el('small', hex),
        );
        grid.append(b);
      }
      const prev = button('上一组', () => {
          page--;
          draw();
        }),
        next = button('下一组', () => {
          page++;
          draw();
        });
      prev.disabled = page === 0;
      next.disabled = end >= block[1];
      pager.append(
        prev,
        el('span', `U+${start.toString(16).toUpperCase()}–U+${end.toString(16).toUpperCase()}`),
        next,
      );
    }
    select.onchange = () => {
      page = 0;
      draw();
    };
    draw();
  }
  function buildTarot(cards) {
    tarotDeck = mountTarotDeck(stage, cards, {
      getDeck: api.getDeck,
      changeDeck: api.changeDeck,
      select: (selection) => pick(selection, false),
    });
  }
  function buildColors() {
    colorPicker = mountColorPicker(stage, {
      preview: api.previewQuery,
      invalidate: api.invalidateQuery,
      select: (selection) => pick(selection, false),
    });
    plotRefresh = () => {
      const value = document.getElementById('colors-query').value.trim();
      // Only a prefixed code is unambiguous before the catalogue resolves names.
      if (value.startsWith('#')) colorPicker.syncQuery(value);
    };
    plotRefresh();
  }
  function buildGeology(data) {
    heading(stage, '地质年代时间带');
    let parent = '';
    const crumbs = el('div', undefined, 'ref-visual-toolbar'),
      bands = el('div', undefined, 'ref-geologic-bands'),
      notice = el('p', undefined, 'ref-note');
    stage.append(crumbs, bands, notice);
    function draw() {
      crumbs.replaceChildren(
        button('全部年代', () => {
          parent = '';
          draw();
        }),
      );
      const chain = [];
      let node = data.find((r) => r.id === parent);
      while (node && chain.length < 10) {
        chain.unshift(node);
        node = data.find((r) => r.id === node.parent);
      }
      for (const r of chain)
        crumbs.append(
          el('span', '›'),
          button(geologicalName(r), () => {
            parent = r.id;
            draw();
          }),
        );
      bands.replaceChildren();
      const items = data.filter((r) => r.parent === parent).sort((a, b) => b.start - a.start);
      for (const r of items) {
        const b = button(
          '',
          () => {
            pick({ query: r.english, mode: 'name', filter: '', recordId: r.id });
            if (data.some((x) => x.parent === r.id)) {
              parent = r.id;
              draw();
            } else marked(bands, r.id);
          },
          'ref-geologic-band',
        );
        b.style.setProperty('--era-color', r.color);
        b.dataset.choice = r.id;
        b.setAttribute('aria-pressed', 'false');
        b.append(
          el('strong', geologicalName(r)),
          el('span', r.english),
          el('small', `${r.start} → ${r.end} Ma`),
        );
        bands.append(b);
      }
      notice.textContent = items.length
        ? '点击一个年代段查看；面包屑可返回上一级。'
        : '已到最细层级，可从上方面包屑返回。';
    }
    draw();
  }
  document.addEventListener('arg:panelchange', (e) => {
    if (e.detail.name === id) activate();
  });
  queueMicrotask(() => {
    if (location.hash.slice(1).split('/')[0] === id) activate();
  });
  return {
    loading() {
      detail.replaceChildren(el('p', '正在查询选中资料…', 'ref-note'));
    },
    clear() {
      followSelection = false;
      resetDetail();
      if (plotRefresh) plotRefresh();
    },
    results(result) {
      tarotDeck?.syncResult(result);
      if (result.colorHex) colorPicker?.syncQuery(result.colorHex);
      updateDetail(result);
      if (followSelection && matchMedia('(max-width:800px)').matches) scrollTo(detail);
      followSelection = false;
    },
    error(message) {
      followSelection = false;
      detail.replaceChildren(el('p', message, 'ref-note'));
    },
    refreshPlot() {
      plotRefresh?.();
    },
  };
}
