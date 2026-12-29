// Mind Elixir 5.15.1 exports one <text> per explicit newline. Read the browser's
// line boxes before the temporary full-map stage is released. No layout writes
// or selection changes are needed, even for offscreen and scaled nodes.
function wrappedLines(text, zoom) {
  const range = document.createRange();
  range.selectNodeContents(text);
  const rows = [];
  for (const box of range.getClientRects()) {
    // Bidirectional runs and the newline itself can share one visual line.
    if (!rows.length || box.top + box.height / 2 >= rows.at(-1).bottom) rows.push(box);
  }
  if (rows.length < 2) return;
  const value = text.data;
  if (rows.length <= value.split('\n').length - Number(value.endsWith('\n'))) return;

  const lines = [];
  let start = 0;
  for (const [index, box] of rows.entries()) {
    let end = value.length;
    if (index + 1 < rows.length) {
      // Find the first character on the next line by its rendered position.
      // Reading a range does not modify the text or cause per-character reflow.
      const boundary = (box.bottom + rows[index + 1].top) / 2;
      let low = start + 1;
      while (low < end) {
        const mid = (low + end) >>> 1;
        range.setStart(text, mid);
        range.setEnd(text, mid + 1);
        const rect = range.getBoundingClientRect();
        if (rect.top + rect.height / 2 < boundary) low = mid + 1;
        else end = mid;
      }
    }
    lines.push({ value: value.slice(start, end), dy: (box.top - rows[0].top) / zoom });
    start = end;
  }
  return lines;
}

export async function exportMindmapSvg(mind, { transparent = false } = {}) {
  const wrapped = new Map(),
    escaped = new Map(),
    serializer = new XMLSerializer();
  let blob;
  try {
    // MindElixir.js:2580–2591 reads span.text.textContent as markup if present.
    // Supply escaped plain text only for the synchronous call. Image-only
    // labels lack the fallback childNodes[0]. Keep DOM and scene text intact.
    mind.nodes.querySelectorAll('me-tpc > .text').forEach((span, index) => {
      const text = span.firstChild;
      if (text && text.nodeType !== Node.TEXT_NODE) return;
      const lines = text && wrappedLines(text, mind.scaleVal);
      if (lines) wrapped.set(index, lines);
      if (!text || /[<&]/.test(text.data)) {
        escaped.set(span, span.text);
        span.text = { textContent: text ? serializer.serializeToString(text) : '' };
      }
    });
    blob = mind.exportSvg(true);
  } finally {
    for (const [span, previous] of escaped) {
      if (previous === undefined) delete span.text;
      else span.text = previous;
    }
  }
  if (!wrapped.size && !transparent) return blob;
  const doc = new DOMParser().parseFromString(await blob.text(), 'image/svg+xml');
  if (transparent && doc.documentElement.firstElementChild?.localName === 'rect')
    doc.documentElement.firstElementChild.remove();
  // The pinned exporter writes a node background followed by its text group
  // in DOM order (MindElixir.js:2681–2686). Tags and icons have no such pair.
  const groups = doc.querySelectorAll(':root > svg > rect + g > g');
  for (const [index, lines] of wrapped) {
    const group = groups[index],
      label = group?.firstElementChild;
    if (label?.localName !== 'text') throw Error('无法定位脑图导出的文字节点。');
    const y = Number(label.getAttribute('y'));
    group.replaceChildren(label);
    label.replaceChildren();
    label.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
    for (const line of lines) {
      const part = doc.createElementNS(label.namespaceURI, 'tspan');
      part.setAttribute('x', label.getAttribute('x'));
      part.setAttribute('y', y + line.dy);
      part.textContent = line.value;
      label.append(part);
    }
  }
  // XML readers otherwise normalize literal CR and CRLF to LF.
  const svg = serializer.serializeToString(doc).replaceAll('\r', '&#13;');
  return new Blob([svg], { type: 'image/svg+xml' });
}
