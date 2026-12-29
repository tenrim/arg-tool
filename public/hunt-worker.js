// Full pinned dictionaries are data, never evaluated as host code.
import {
  loadEnglishRecords,
  dictionaryByPattern,
  validateWordLimits,
  wildcardTokens,
  wordGrid,
} from './expansion/hunt-data.js';
import { checkWordResultSize, GridSearch, matchWordPairs } from './expansion/hunt-matches.js';
const finalizeRows = (rows) => {
  checkWordResultSize(new TextEncoder().encode(JSON.stringify(rows)).length);
  postMessage({ rows, total: rows.length });
};
let cachedDataset, cachedRecords, patternFilter;
let idioms;
let defaultRecords;
self.window = self;
self.windows = self;
self.onmessage = async ({ data }) => {
  try {
    if (data.prepare) {
      if (data.task === 'words-chinese') await import('./vendor/expansion/hunt/chinese-search.js');
      else {
        defaultRecords = loadEnglishRecords('standard');
        await defaultRecords;
      }
      return;
    }
    const {
      task,
      query = '',
      mode,
      grid,
      custom = '',
      distance = 1,
      min = 3,
      dataset = 'standard',
      filter = 31,
      moreWord = false,
    } = data;
    validateWordLimits(data);
    if (task === 'chinese') {
      if (query.length > 180 || !query.trim()) throw Error('请输入1–180个字符的汉字查询条件。');
      const { searchChinese } = await import('./vendor/expansion/hunt/chinese-search.js');
      let corpus;
      if (data.chineseDataset === 'idioms') {
        if (!idioms) {
          const r = await fetch(
            new URL('./vendor/expansion/hunt/chinese-idioms.json', import.meta.url),
          );
          if (!r.ok) throw Error('完整成语库载入失败，请重试。');
          idioms = await r.json();
        }
        corpus = idioms;
      }
      const rows = searchChinese(query, corpus);
      finalizeRows(rows);
      return;
    }
    if (custom.length > 8 * 1024 * 1024) throw Error('自定义词表最多8MB。');
    const records = custom.trim()
      ? (mode === 'regex' || mode === 'anagram' ? custom : custom.toLowerCase())
          .split(mode === 'anagram' ? /[\r\n]+/u : /[\s,，;；]+/u)
          .map((word) => word.trim())
          .filter(Boolean)
          .map((word) => ({ word, flags: 31 }))
      : cachedDataset === dataset
        ? cachedRecords
        : await (dataset === 'standard' && defaultRecords
            ? defaultRecords
            : loadEnglishRecords(dataset));
    if (custom.trim() || cachedDataset !== dataset || patternFilter !== Number(filter)) {
      self.words = dictionaryByPattern(records, { filter: Number(filter) });
      self.Trie = null;
      cachedDataset = custom.trim() ? null : dataset;
      cachedRecords = custom.trim() ? null : records;
      patternFilter = Number(filter);
    }
    if (task === 'wordsearch') {
      const { Trie } = await import('./vendor/hunt/cipher-machine/common/Trie.js');
      if (!self.Trie) {
        self.Trie = new Trie();
        for (const list of Object.values(self.words))
          for (const word of list) self.Trie.insert(word);
      }
      const matrix = wordGrid(grid).map((row) => row.map((c) => c.toLowerCase()));
      if (!matrix.length || !matrix[0].length || matrix.some((x) => x.length !== matrix[0].length))
        throw Error('每行格子数量必须相同。');
      if (matrix.length * matrix[0].length > (mode === 'boggle' ? 100 : 3600))
        throw Error('直线搜索最多3600格，转弯搜索最多100格。');
      const ws = new GridSearch(min);
      const rows = mode === 'boggle' ? ws.wordSearch2(matrix) : ws.wordSearch(matrix);
      finalizeRows(rows);
      return;
    }
    if (mode === 'code') {
      const { queryByCode } = await import('./expansion/word-code.js');
      const rows = await queryByCode(
        query,
        records.filter((x) => Number(filter) === 31 || x.flags & Number(filter)).map((x) => x.word),
      );
      finalizeRows(rows);
      return;
    }
    if (!query.trim() || query.length > 180) throw Error('请输入1–180个字符。');
    if (mode === 'wildcard' && moreWord) {
      finalizeRows(matchWordPairs(query, self.words));
      return;
    }
    const { OneWord } = await import('./vendor/expansion/hunt/one-word.js');
    const engine = new OneWord(),
      q = query.toLowerCase();
    let rows;
    switch (mode) {
      case 'anagram':
        rows = engine.permutation(query);
        break;
      case 'regex':
        rows = await engine.findByRegularExpression(query);
        break;
      case 'fuzzy':
        rows = await engine.findSimilarity(q, distance);
        break;
      case 'letters':
        rows = await engine.onlyContains(q, () => {});
        break;
      case 'contains':
        rows = await engine.contains(q);
        break;
      default:
        rows = await engine.findByWildcard(wildcardTokens(query).join(''), () => {});
    }
    finalizeRows([...new Set(rows)]);
  } catch (e) {
    if (data.prepare) {
      defaultRecords = undefined;
      return;
    }
    postMessage({ error: e.message || String(e) });
  }
};
