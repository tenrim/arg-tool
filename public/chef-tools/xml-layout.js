// In an XML document the whitespace around an inline element can be part of
// the message. Format only element-only content. Copy the original text,
// attributes, entity references, CDATA and xml:space subtrees verbatim.
// No DOM/network access, entity expansion or DTD interpretation in the worker.
function markupEnd(text, start) {
  for (const [prefix, terminator] of [
    ['<!--', '-->'],
    ['<![CDATA[', ']]>'],
    ['<?', '?>'],
  ]) {
    if (!text.startsWith(prefix, start)) continue;
    const end = text.indexOf(terminator, start + prefix.length);
    if (end < 0) throw Error('XML 注释、指令或 CDATA 未闭合。');
    return end + terminator.length;
  }
  let quote = '',
    level = 0;
  for (let i = start + 1; i < text.length; i++) {
    const char = text[i];
    if (quote) {
      if (char === quote) quote = '';
    } else if (char === '"' || char === "'") quote = char;
    else if (char === '[') level++;
    else if (char === ']') level--;
    else if (char === '>' && !level) return i + 1;
  }
  throw Error('XML 标签未闭合。');
}

function readXml(text, comments) {
  const root = { children: [] },
    stack = [root];
  let pos = 0;
  while (pos < text.length) {
    const parent = stack.at(-1);
    if (text[pos] !== '<') {
      let end = text.indexOf('<', pos);
      if (end < 0) end = text.length;
      const literal = text.slice(pos, end);
      // XML 1.0 §2.3 S includes only space, tab, CR and LF. JS \s also
      // matches NBSP and ideographic spaces, even beside a line break.
      const content =
        parent === root
          ? /\S/.test(literal)
          : /[^ \t\r\n]/.test(literal) || !/[\r\n]/.test(literal);
      if (content) parent.literal = true;
      parent.children.push({ text: literal });
      pos = end;
      continue;
    }
    const end = markupEnd(text, pos);
    const raw = text.slice(pos, end);
    pos = end;
    if (raw.startsWith('</')) {
      const element = stack.pop();
      if (element === root || element.name !== raw.slice(2, -1).trim())
        throw Error('XML 标签未配对。');
      element.close = raw;
      continue;
    }
    if (raw.startsWith('<!--') && !comments) continue;
    if (raw.startsWith('<![CDATA[')) parent.literal = true;
    const child = { open: raw };
    parent.children.push(child);
    if (/^<[?!]/.test(raw)) continue;
    child.name = raw.slice(1).match(/^[^\s/>]+/)?.[0];
    if (!child.name) throw Error('XML 标签缺少名称。');
    if (raw.endsWith('/>')) continue;
    child.literal = /\sxml:space\s*=\s*(["'])preserve\1/.test(raw);
    child.children = [];
    if (stack.length >= 512) throw Error('XML 嵌套超过 512 层，请分段处理。');
    stack.push(child);
  }
  if (stack.length !== 1) throw Error('XML 标签未闭合。');
  return root;
}

export function checkXmlDocument(text) {
  const root = readXml(text, false);
  if (root.literal || root.children.filter((child) => child.name).length !== 1)
    throw Error('XPath 查询需要包含一个根元素的完整 XML 文档。');
}

export function xmlLayout(text, args, compact) {
  const indent = compact ? '' : args[0];
  if (!/^[ \t]*$/.test(indent)) throw Error('XML 缩进只能使用空格或制表符。');
  const root = readXml(text, !compact || args[0]);
  let length = 0;
  const result = [];
  function write(part) {
    length += part.length;
    if (length > 32 * 1024 * 1024) throw Error('排版结果超过 32 MB。');
    result.push(part);
  }
  function output(node, depth, keep) {
    if (node.text !== undefined) return write(node.text);
    if (node.open) write(node.open);
    if (!node.children) return;
    const literal =
      keep || node.literal || node.children.every((child) => child.text !== undefined);
    let breakBefore = node !== root;
    for (const child of node.children) {
      if (!literal && child.text !== undefined) continue;
      if (!literal && !compact && breakBefore) write('\n' + indent.repeat(depth));
      output(child, depth + 1, literal);
      breakBefore = true;
    }
    if (node.close) {
      if (!literal && !compact) write('\n' + indent.repeat(depth - 1));
      write(node.close);
    }
  }
  output(root, 0, false);
  return result.join('');
}
