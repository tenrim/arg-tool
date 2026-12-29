import { textPrefix } from '../handoff/model.js';

// The marker counts towards the UTF-16 display limit. Keep the last visible
// character intact, including combining marks and joined emoji.
export function readingExcerpt(text, limit, marker = '…') {
  if (text.length <= limit) return text;
  return textPrefix(text, limit - marker.length) + marker;
}

// Reserve room for short labels and values first. Longer excerpts share what
// remains, so an early long paragraph cannot blank out later sections.
export function sharedTextLimit(lengths, budget) {
  lengths.sort((a, b) => a - b);
  for (const [index, length] of lengths.entries()) {
    const share = Math.floor(budget / (lengths.length - index));
    if (length > share) return share;
    budget -= length;
  }
  return Infinity;
}
