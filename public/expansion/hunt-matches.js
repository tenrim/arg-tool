import { WordSearch } from '../vendor/hunt/cipher-machine/word-search/wordSearch.js';
import { wildcardTokens } from './hunt-data.js';

const encoder = new TextEncoder();
export function checkWordResultSize(size) {
  if (size > 32 * 1024 * 1024) throw Error('完整结果超过32MB，请缩小条件；没有返回截断结果。');
}

// The pinned dictionary trie stores UTF-16 units. Consume every unit of the
// current cell before testing the node, advancing or recording a coordinate.
function advance(node, cell) {
  for (let i = 0; i < cell.length && node; i++) node = node[cell[i]];
  return node;
}

// Keep WordSearch's start positions and eight straight-line directions.
// A path has its own visited set. No character in the grid is a sentinel.
export class GridSearch extends WordSearch {
  constructor(min) {
    super();
    this.min = min;
    this.visited = new Set();
    this.bytes = 1;
  }
  record(rows, word, pos) {
    if (pos.length < this.min) return;
    const hit = { word, pos: pos.slice() };
    this.bytes += encoder.encode(JSON.stringify(hit)).length + 1;
    checkWordResultSize(this.bytes);
    rows.push(hit);
  }
  search(x, y, dx, dy) {
    const hits = [],
      pos = [];
    let node = window.Trie.root,
      word = '';
    while (x >= 0 && x < this.row && y >= 0 && y < this.column) {
      const cell = this.matrix[x][y];
      node = advance(node, cell);
      if (!node) break;
      pos.push(x * this.column + y);
      word += cell;
      if (node.isWord) this.record(hits, word, pos);
      x += dx;
      y += dy;
    }
    return hits;
  }
  dfs(matrix, x, y, node, word, pos, hits) {
    const next = advance(node, matrix[x][y]);
    if (!next) return;
    if (next.isWord) this.record(hits, word, pos);
    const current = pos.at(-1);
    this.visited.add(current);
    for (const [dx, dy] of neighbors) {
      const i = x + dx,
        j = y + dy;
      if (i < 0 || j < 0 || i >= this.row || j >= this.column) continue;
      const index = i * this.column + j;
      if (this.visited.has(index)) continue;
      pos.push(index);
      this.dfs(matrix, i, j, next, word + matrix[i][j], pos, hits);
      pos.pop();
    }
    this.visited.delete(current);
  }
}
const neighbors = [
  [-1, 1],
  [0, 1],
  [1, 1],
  [-1, 0],
  [1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];

// Same wildcard vocabulary as OneWord: lower-case literals, character
// classes, # or ? for one letter, * for any run, repeated variables for the
// same letter. Split at a token, never in the middle of a class.
function wildcardPattern(tokens) {
  const captures = new Map();
  const fixed = new Set();
  const firstStar = tokens.indexOf('*'),
    lastStar = tokens.lastIndexOf('*');
  let source = '^';
  for (const [i, t] of tokens.entries()) {
    if (t === '*') source += '.*';
    else if (t === '#') source += '.';
    else if (/^[a-z]$/u.test(t) || t.startsWith('[')) source += t;
    else {
      if (i < firstStar || i > lastStar) fixed.add(t);
      if (captures.has(t)) source += '\\' + captures.get(t);
      else {
        captures.set(t, captures.size + 1);
        source += '(.)';
      }
    }
  }
  return { regex: new RegExp(source + '$', 'u'), captures, fixed };
}

// A*A only needs pairs with a matching first and last letter. Index by
// variables whose positions are anchored to an edge in BOTH words. Between
// two stars several captures may be valid, so leave those to the whole test.
function groupCandidates(words, pattern, fixed) {
  const groups = new Map();
  const indices = fixed.map((name) => pattern.captures.get(name));
  for (const word of words) {
    const match = pattern.regex.exec(word);
    if (!match) continue;
    const key = indices.map((i) => match[i]).join('');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(word);
  }
  return groups;
}

const bytesOf = (list) =>
  list.reduce((n, word) => n + encoder.encode(JSON.stringify(word)).length, 0);

export function matchWordPairs(query, dictionary) {
  const tokens = wildcardTokens(query);
  const whole = wildcardPattern(tokens);
  const words = [...new Set(Object.values(dictionary).flat())];
  const results = new Set();
  let bytes = 1;
  for (let i = 0; i < tokens.length; i++) {
    // A star on the boundary can absorb the tail of the first word AND
    // the head of the next one, even for patterns such as *e or a lone *.
    const star = tokens[i] === '*';
    if (!star && (i + 1 === tokens.length || tokens[i + 1] === '*')) continue;
    const left = wildcardPattern(tokens.slice(0, i + 1));
    const right = wildcardPattern(tokens.slice(star ? i : i + 1));
    const linked = [...left.captures.keys()].filter((c) => right.captures.has(c));
    const fixed = linked.filter((c) => left.fixed.has(c) && right.fixed.has(c));
    const starts = groupCandidates(words, left, fixed);
    if (!starts.size) continue;
    const ends = groupCandidates(words, right, fixed);
    for (const [key, first] of starts) {
      const second = ends.get(key);
      if (!second) continue;
      if (
        linked.length === fixed.length &&
        !first.some((word) => word.includes(' ')) &&
        !second.some((word) => word.includes(' '))
      ) {
        // All such pairs match and have a unique boundary. Compute the exact
        // serialized lower bound before forming a dictionary-wide product.
        checkWordResultSize(1 + bytesOf(first) * second.length + bytesOf(second) * first.length);
      }
      for (const a of first)
        for (const b of second) {
          if (!whole.regex.test(a + b)) continue;
          const pair = a + ' ' + b;
          if (results.has(pair)) continue;
          bytes += encoder.encode(JSON.stringify(pair)).length + 1;
          checkWordResultSize(bytes);
          results.add(pair);
        }
    }
  }
  return [...results];
}
