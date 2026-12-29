import { OPERATION_KEYWORDS, TOOL_KEYWORDS } from '../tool-search.js';
import { ARTICLE_ALIASES } from '../knowledge/catalogue.js';
import { CHEF_OPERATION_PAIRS } from './operation-pairs.js';

export const representativePreferences = {
  'game-scripts': [
    'native:noita-eyes',
    'native:trunic',
    'native:fez',
    'native:noita-runes',
    'native:tuneic',
  ],
  'special-encoding': [
    'native:custom-base',
    'native:base128',
    'native:base16384',
    'native:hexagram-codec',
    'native:emoji-variation',
  ],
  'cipher-analysis': [
    'native:cipher-detect',
    'native:substitution',
    'topic:text-statistics',
    'native:dictionary-substitution',
    'op:Magic',
  ],
  characters: [
    'topic:byte-numerals',
    'topic:character-codes',
    'native:radix',
    'native:a1z26',
    'topic:invisible-characters',
  ],
  encoding: [
    'topic:base-family',
    'topic:text-escapes',
    'native:text-steganography',
    'native:beast-codec',
    'native:buddha-codec',
  ],
  classical: [
    'topic:rot',
    'pair:Vigen%C3%A8re%20Encode',
    'pair:Rail%20Fence%20Cipher%20Encode',
    'op:Enigma',
  ],
  communication: [
    'native:morse',
    'topic:braille',
    'topic:semaphore',
    'native:tapcode',
    'native:baudot',
  ],
  modern: ['pair:AES%20Encrypt', 'topic:rsa', 'op:ChaCha', 'topic:pgp'],
  authentication: [
    'topic:jwt',
    'topic:key-derivation',
    'topic:certificate-inspection',
    'topic:one-time-password',
    'topic:key-format',
  ],
  'text-language': [
    'topic:answer-extraction',
    'topic:hanzi-properties',
    'topic:hanzi-lookup',
    'topic:english-words',
    'topic:text-comparison',
  ],
  formats: ['topic:table-data', 'topic:json', 'topic:xml', 'topic:charts'],
  world: [
    'native:countries',
    'native:currencies',
    'native:airports',
    'native:calendar',
    'native:timezones',
  ],
  'characters-reference': [
    'native:unicode',
    'native:character-tables',
    'topic:marine',
    'native:colors',
  ],
  technical: [
    'native:it-ports',
    'native:it-http',
    'native:it-formats',
    'native:it-domains',
    'native:oeis',
  ],
  matter: [
    'native:chemistry',
    'native:sequence',
    'native:chemistry-formula',
    'native:pubchem',
    'topic:element-spelling',
  ],
  sky: [
    'native:sky',
    'native:astronomy',
    'native:constellations',
    'native:eclipses',
    'native:geology',
  ],
  'language-reference': [
    'native:zdic',
    'native:cnkgraph',
    'native:iching',
    'native:tarot',
    'native:classical-music',
  ],
  'image-stego': [
    'native:forensics-image-survey',
    'native:image-steg',
    'native:forensics-zsteg',
    'native:image-planes',
    'topic:png-inspection',
  ],
  image: [
    'topic:qr',
    'native:image',
    'native:image-compare',
    'topic:image-metadata',
    'native:fragments',
  ],
  files: [
    'topic:embedded-files',
    'native:hex-editor',
    'topic:file-metadata',
    'topic:file-identification',
    'topic:binary-strings',
  ],
  audio: [
    'topic:audio-spectrogram',
    'native:audio-sstv',
    'native:morse-audio',
    'native:audio-music',
    'topic:audio-metadata',
  ],
  'file-compression': [
    'topic:compression',
    'topic:hash-digests',
    'op:Unzip',
    'topic:checksums',
    'topic:fuzzy-hashes',
  ],
  video: ['topic:video', 'native:model', 'op:Play%20Media'],
  pipeline: ['native:cyberchef'],
  programming: ['topic:code-runner', 'native:turing'],
  logic: ['topic:paper-puzzles', 'topic:rule-constraints'],
  'coordinates-time': [
    'native:coordinates',
    'topic:datetime',
    'topic:coordinate-format',
    'native:geo-distance',
    'native:meeting',
  ],
  network: [
    'op:Parse%20URI',
    'topic:ip-addresses',
    'op:Parse%20User%20Agent',
    'op:DNS%20over%20HTTPS',
    'op:HTTP%20request',
  ],
  maths: [
    'native:qalculate',
    'native:number-integer',
    'native:geometry',
    'native:function-plot',
    'native:sequence-processing',
  ],
  'unit-conversion': [
    'native:units-everyday',
    'native:units-information',
    'native:units-mechanics',
    'native:units-electromagnetic',
    'native:units-currency',
  ],
  simulation: ['native:life', 'native:cube', 'native:origami'],
  boards: ['native:go', 'native:chess'],
};

const playerAliases = {
  characters: ['数字转字母', '文字变数字', '字符编码'],
  encoding: ['解码', '编码'],
  communication: ['符号转字母', '点划线索', '图形密码'],
  classical: ['字母密码', '古典加密'],
  modern: ['加密文件', '解密', '密钥'],
  authentication: ['验签', '口令', '证书'],
  'cipher-analysis': ['不知道是什么密码', '识别密文', '自动破解'],
  'text-language': ['整理文字', '查字', '提取答案'],
  formats: ['转换格式', '整理数据'],
  image: ['处理图片', '识别图片'],
  'image-stego': ['图片取证', '看隐藏内容'],
  files: ['分析文件', '提取嵌入文件'],
  'file-compression': ['解压文件', '校验文件'],
  network: ['分析网址', '网络包'],
  'coordinates-time': ['日期转换', '位置转换'],
};

export function indexEntry(entry, { groupMap, toolMap }) {
  const group = groupMap.get(entry.group);
  if (!group) throw new Error(`Unknown capability group: ${entry.group}`);
  const aliases = [
    ...new Set([
      entry.title,
      ...(entry.aliases || []),
      ...(playerAliases[entry.group] || []),
      ...entry.sourceOperationIds,
      ...entry.sourceToolIds.flatMap((id) => {
        const source = toolMap.get(id);
        return source ? [source.title, TOOL_KEYWORDS[id] || ''] : [];
      }),
      ...entry.sourceOperationIds.map((id) => OPERATION_KEYWORDS[id] || ''),
    ]),
  ];
  return { ...entry, category: group.category, aliases };
}

export function sortEntries(entries, groupDefinitions) {
  const groupOrder = new Map(groupDefinitions.map((group, index) => [group.id, index]));
  for (const item of entries) {
    const preferred = representativePreferences[item.group] || [];
    const index = preferred.indexOf(item.id);
    item.representativeRank = index < 0 ? Number.MAX_SAFE_INTEGER : index;
  }
  const labelOrder = new Intl.Collator('zh-Hans', { numeric: true, sensitivity: 'base' });
  entries.sort(
    (first, second) =>
      groupOrder.get(first.group) - groupOrder.get(second.group) ||
      first.representativeRank - second.representativeRank ||
      Number(!first.id.startsWith('native:')) - Number(!second.id.startsWith('native:')) ||
      labelOrder.compare(first.title, second.title) ||
      first.id.localeCompare(second.id, 'en'),
  );
}

export function createIndexes(entries, topicAliases) {
  const entryMap = new Map(entries.map((entry) => [entry.id, entry]));
  const byOperation = new Map();
  const aliases = new Map(topicAliases);
  aliases.set('topic:units', { id: 'native:units-everyday' });
  for (const [oldId, newId] of Object.entries(ARTICLE_ALIASES))
    aliases.set('learn:' + oldId, { id: 'learn:' + newId });
  for (const entry of entries) {
    for (const op of entry.sourceOperationIds) {
      byOperation.set(op, entry);
      const oldId = `op:${encodeURIComponent(op)}`;
      if (oldId !== entry.id) aliases.set(oldId, { id: entry.id, op });
    }
  }
  for (const [first] of CHEF_OPERATION_PAIRS) {
    const owner = byOperation.get(first),
      oldId = `pair:${encodeURIComponent(first)}`;
    if (owner && oldId !== owner.id) aliases.set(oldId, { id: owner.id, op: first });
  }
  aliases.set('native:hanzi-telegraph-decode', {
    id: 'native:hanzi-telegraph',
    direction: 'decode',
  });
  const linkedEntries = [
    ['native:hex-editor', 'native:file'],
    ['native:it-ports', 'native:it-http'],
    ['native:it-formats', 'native:ascii', 'native:utf8'],
    ['native:it-domains', 'op:Parse%20URI', 'pair:To%20Punycode'],
    ['native:sequence', 'native:sequence-processing'],
    ['native:unicode', 'native:ascii'],
    ['native:marine', 'native:semaphore'],
    ['native:colors', 'native:image-compare'],
    ['native:sky', 'native:astronomy'],
    ['native:countries', 'native:currencies', 'native:airports', 'native:ports'],
  ];
  for (const linked of linkedEntries) {
    for (const id of linked) {
      const canonical = (key) => (entryMap.has(key) ? key : aliases.get(key)?.id);
      const entry = entryMap.get(canonical(id));
      if (entry)
        entry.relatedIds = [
          ...new Set(linked.map(canonical).filter((other) => other && other !== entry.id)),
        ];
    }
  }
  return { entryMap, byOperation, aliases };
}

export function projectGroups(groupDefinitions, entries, entryMap) {
  return groupDefinitions.map((definition) => {
    const sourceMembers = entries.filter((entry) => entry.group === definition.id);
    const members = sourceMembers.filter((entry) => entry.listed !== false);
    const preferred = (representativePreferences[definition.id] || []).filter(
      (id) => entryMap.get(id)?.group === definition.id && entryMap.get(id).listed !== false,
    );
    const representatives = [...new Set([...preferred, ...members.map((entry) => entry.id)])].slice(
      0,
      Math.min(5, Math.max(preferred.length, Math.min(3, members.length))),
    );
    return {
      ...definition,
      representatives,
      entries: members,
      entryIds: members.map((entry) => entry.id),
      count: members.length,
      sourceEntryIds: sourceMembers.map((entry) => entry.id),
      sourceCount: sourceMembers.length,
    };
  });
}
