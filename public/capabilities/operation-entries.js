import { CHEF_OPERATION_PAIRS } from './operation-pairs.js';
import { CHAIN_ONLY_OPERATIONS } from './operation-policy.js';

const operationGroups = {
  charset: 'characters',
  radix: 'characters',
  base: 'encoding',
  webencoding: 'encoding',
  binaryencoding: 'encoding',
  symbolic: 'communication',
  classical: 'classical',
  machines: 'classical',
  symmetric: 'modern',
  publickey: 'modern',
  signatures: 'authentication',
  credentials: 'authentication',
  derivation: 'authentication',
  certificates: 'authentication',
  statistics: 'cipher-analysis',
  language: 'text-language',
  clean: 'text-language',
  extract: 'text-language',
  compare: 'text-language',
  format: 'formats',
  code: 'formats',
  charts: 'formats',
  imageEdit: 'image',
  imageColour: 'image',
  imageInspect: 'image',
  imageMake: 'image',
  hashes: 'file-compression',
  compression: 'file-compression',
  inspect: 'files',
  audio: 'audio',
  media: 'video',
  time: 'coordinates-time',
  network: 'network',
  maths: 'maths',
  units: 'maths',
  advanced: 'pipeline',
};

export function operationTarget(operation) {
  const recipe = ['chain', 'retained'].includes(operation.mode);
  if (recipe)
    return {
      kind: 'recipe',
      panel: 'cyberchef',
      route: 'cyberchef',
      operation: operation.op,
      sourceMode: operation.mode,
    };
  if (operation.mode === 'existing')
    return {
      kind: 'native',
      panel: 'file',
      route: 'file',
      slice: 'archive',
      anchor: '#archive-list',
      sourceMode: operation.mode,
    };
  return {
    kind: 'operation',
    panel: operation.panel,
    route: `${operation.panel}/${operation.group}`,
    operation: operation.op,
    group: operation.group,
    sourceMode: operation.mode,
  };
}

function pairedTitle(first, second) {
  if (first.op === 'To Base64') return 'Base64 编码与解码';
  if (first.op === 'Encode text') return '字符集编码与解码';
  if (first.op === 'To Case Insensitive Regex') return '大小写不敏感正则转换';
  if (first.op === 'PGP Encrypt and Sign') return 'PGP 加密签名与解密验签';
  const a = first.name.replace(/编码$|加密$|压缩$|签名$/, '').trim();
  const b = second.name.replace(/解码$|解密$|解压$/, '').trim();
  if (a === b) {
    if (/ Encrypt$/.test(first.op)) return `${a} 加密与解密`;
    if (/ Compress$/.test(first.op)) return `${a} 压缩与解压`;
    return `${a} 编码与解码`;
  }
  return `${first.name} ⇄ ${second.name}`;
}

// Native tasks can already own upstream pairs. Append only unclaimed sources
// before consolidating topics so each raw operation still has exactly one owner.
export function appendOperationEntries(entries, operations, { operationMap, groupMap, toolMap }) {
  const usedOperations = new Set(entries.flatMap((entry) => entry.sourceOperationIds));
  for (const [encodeId, decodeId] of CHEF_OPERATION_PAIRS) {
    const first = operationMap.get(encodeId);
    const second = operationMap.get(decodeId);
    if (!first || !second || first.mode !== 'task' || second.mode !== 'task') continue;
    if (usedOperations.has(first.id) && usedOperations.has(second.id)) continue;
    if (usedOperations.has(first.id) || usedOperations.has(second.id))
      throw new Error(`Partially assigned inverse pair: ${first.id}`);
    const group = operationGroups[first.group];
    if (!group) throw new Error(`Unassigned operation group: ${first.group}`);
    const open = operationTarget(first);
    entries.push({
      id: `pair:${encodeURIComponent(first.id)}`,
      title: pairedTitle(first, second),
      group,
      sourceToolIds: [...new Set([first.panel, second.panel].filter((id) => toolMap.has(id)))],
      sourceOperationIds: [first.id, second.id],
      sourceModes: [first.mode, second.mode],
      aliases: [first.name, second.name, first.op, second.op],
      workspace: ['characters', 'encoding'].includes(group)
        ? 'convert'
        : group === 'image'
          ? 'image'
          : 'generic',
      type:
        groupMap.get(group).category === 'media'
          ? 'media'
          : groupMap.get(group).category === 'other'
            ? 'utility'
            : 'transform',
      reversible: true,
      engineName: first.op,
      op: first.op,
      mode: 'task',
      route: open.route,
      panel: open.panel,
      open,
      directions: [
        { label: first.name, operationId: first.id, op: first.op },
        { label: second.name, operationId: second.id, op: second.op },
      ],
      ...(first.id === 'A1Z26 Cipher Encode'
        ? { tip: '双向操作不保留原有大小写、空白与词间分隔。' }
        : first.id === 'To Case Insensitive Regex'
          ? { tip: '生成与解析限定为该编码格式；解析结果不保留原文字母的大小写。' }
          : first.id === 'PGP Encrypt and Sign'
            ? { tip: '加密并签名需要接收方公钥与签名私钥；解密并验签需要解密私钥与对应签名公钥。' }
            : {}),
    });
    usedOperations.add(first.id);
    usedOperations.add(second.id);
  }

  for (const operation of operations) {
    if (usedOperations.has(operation.id)) continue;
    const group = operation.id === 'Analyse UUID' ? 'formats' : operationGroups[operation.group];
    if (!group) throw new Error(`Unassigned operation group: ${operation.group}`);
    const recipeOnly = CHAIN_ONLY_OPERATIONS.includes(operation.id);
    const open = operationTarget(recipeOnly ? { ...operation, mode: 'chain' } : operation);
    entries.push({
      id: `op:${encodeURIComponent(operation.id)}`,
      title: operation.name,
      group,
      sourceToolIds: toolMap.has(operation.panel) ? [operation.panel] : [],
      sourceOperationIds: [operation.id],
      sourceModes: [operation.mode],
      aliases:
        operation.op === 'Unzip'
          ? [
              operation.op,
              '压缩包目录',
              '读取压缩包目录',
              'ZIP 结构',
              'ZIP 目录',
              '创建 ZIP',
              '创建压缩包',
              'ZIP 打包',
              '打包 ZIP',
              '打包并下载 ZIP',
              '解开所选条目',
            ]
          : [operation.op],
      workspace:
        group === 'image'
          ? 'image'
          : ['characters', 'encoding'].includes(group)
            ? 'convert'
            : 'generic',
      type:
        groupMap.get(group).category === 'media'
          ? 'media'
          : groupMap.get(group).category === 'other'
            ? 'utility'
            : 'transform',
      reversible: false,
      engineName: operation.op,
      op: operation.op,
      mode: recipeOnly ? 'recipe-only' : operation.mode,
      route: open.route,
      panel: open.panel,
      open,
      tip: operation.reason || '',
      listed: !recipeOnly && !['retained', 'chain'].includes(operation.mode),
      ...(recipeOnly || operation.mode === 'retained' || operation.mode === 'chain'
        ? {
            execution: 'complete-workspace-only',
            tip:
              operation.reason ||
              (operation.mode === 'chain'
                ? '处理链控制操作，需在完整配方中使用。'
                : '保留于完整 CyberChef；不是原生工具入口。'),
          }
        : {}),
    });
    usedOperations.add(operation.id);
  }
}

export function applyRecipePolicy(entries) {
  // Paired primitives can also be recipe-only. Keep their unique original
  // source ownership while excluding the whole family from discovery.
  for (const entry of entries) {
    const retired = entry.sourceOperationIds.filter((op) => CHAIN_ONLY_OPERATIONS.includes(op));
    if (!retired.length) continue;
    if (retired.length !== entry.sourceOperationIds.length)
      throw Error('配方范围不能拆开真实双向功能：' + entry.id);
    entry.listed = false;
    entry.mode = 'recipe-only';
    entry.execution = 'complete-workspace-only';
    entry.open = operationTarget({ mode: 'chain', op: entry.sourceOperationIds[0] });
    entry.route = entry.open.route;
    entry.panel = entry.open.panel;
  }
}
