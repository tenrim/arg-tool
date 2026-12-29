// Rewrite notebook destinations, never arbitrary occurrences in puzzle text.
// The same exact URL mapping is used for attachments and inter-note links.
export function mapAttachmentURLs(markdown, mapping) {
  const destination = '(?:notebook-(?:asset|note):[a-z0-9-]+|blob:[^\\s<>()\"\']+)';
  return mapDestinations(markdown, mapping, destination);
}

// Older notes may have horizontal whitespace around MIME parameter
// separators. Preserve it verbatim, without admitting whitespace in tokens,
// the Base64 payload, or the boundary between lines.
const attachmentData =
  'data:([a-z0-9.+/-]+(?:[ \\t]*;[ \\t]*[a-z0-9_.+-]+=[a-z0-9_.+-]+)*);base64,([A-Za-z0-9+/]*=*)';
export const standaloneAttachment = new RegExp(
  '^(!?\\[.*\\]\\()' + attachmentData + '\\)(\\r?)$',
  'i',
);

export function mapPortableAttachments(markdown, mapping) {
  return mapDestinations(
    markdown,
    mapping,
    attachmentData + '(?:#mist-(?:preview|drawing|asset)-[a-z0-9-]{1,80}(?:\\.[a-z0-9_.%~-]*)?)?',
  );
}

function mapDestinations(markdown, mapping, destination) {
  const tokens = new RegExp(
    '`+|(?:\\]\\([ \\t]*<?|^ {0,3}\\[[^\\]\\n]+\\]:[ \\t]*<?)(' +
      destination +
      ')(?=>?(?:\\s|\\)|$))',
    'gim',
  );
  function inline(text) {
    const matches = Array.from(text.matchAll(tokens)),
      next = new Map(),
      closing = new Map();
    for (let i = matches.length - 1; i >= 0; i--) {
      const m = matches[i];
      if (m[0][0] === '`') {
        // A backslash can escape the first opening tick. Backslashes *in*
        // code are literal, so a closing run still counts at its full width.
        let start = m.index;
        while (start > 0 && text[start - 1] === '\\') start--;
        closing.set(i, next.get(m[0].length - ((m.index - start) % 2)));
        next.set(m[0].length, i);
      }
    }
    let end = 0,
      result = '';
    for (let i = 0; i < matches.length; i++) {
      const match = matches[i];
      if (match[0][0] === '`') {
        if (closing.get(i) !== undefined) i = closing.get(i);
        continue;
      }
      const url = match[1],
        replacement = mapping.get(url);
      if (replacement === undefined) continue;
      const at = match.index + match[0].length - url.length;
      // Only relabel links the scanner actually removed. Matching a temporary
      // anchor across the document would rewrite unrelated clues and code.
      if (replacement === null && match[0].startsWith('](') && text[at + url.length] === ')') {
        const before = text.slice(end, match.index),
          label = /!?\[((?:\\.|[^\[\]\\\n])*)$/.exec(before);
        if (label) {
          result += before.slice(0, label.index) + '[已移除附件：' + label[1] + ']';
          end = at + url.length + 1;
          continue;
        }
      }
      result += text.slice(end, at) + (replacement ?? '#removed-attachment');
      end = at + url.length;
    }
    return result + text.slice(end);
  }
  let fence = null,
    buffer = '',
    output = '';
  for (const line of markdown.split(/(?<=\n)/)) {
    const content = line.replace(/^(?: {0,3}> ?)+/, '').replace(/\r?\n$/, ''),
      marker = content.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fence) {
      output += line;
      if (
        marker &&
        marker[1][0] === fence[0] &&
        marker[1].length >= fence.length &&
        !marker[2].trim()
      )
        fence = null;
      continue;
    }
    if (marker || /^[ \t]*$|^(?: {4}|\t)/.test(content)) {
      output += inline(buffer) + line;
      buffer = '';
      if (marker) fence = marker[1];
      continue;
    }
    buffer += line;
  }
  return output + inline(buffer);
}
