import { CHEF_OPERATION_PAIRS } from './operation-pairs.js';

function taskType(category, group) {
  if (category === 'reference' || category === 'media') return category;
  if (['boards', 'simulation', 'programming'].includes(group)) return 'simulation';
  return category === 'other' ? 'utility' : 'transform';
}

// The basics panel implements both directions of an existing pair. The pair
// table remains the single owner of the actual upstream operation names.
function basicOperations(task, operationMap) {
  if (!task.basicOperation) return [];
  const pair = CHEF_OPERATION_PAIRS.find(([first]) => first === task.basicOperation);
  if (!pair) throw Error('基础转换缺少操作配对：' + task.id);
  return pair.filter((op) => operationMap.has(op));
}

export function nativeEntry(task, { groupMap, toolMap, operationMap }) {
  const { id, title, group, aliases, workspace = 'generic', reversible = false, open } = task;
  const { route } = open;
  const [panel] = route.split('/');
  const source = toolMap.get(panel);
  if (!source) throw Error(`原生工具缺少来源页面：${id} / ${panel}`);
  const { category } = groupMap.get(group);
  const operations = basicOperations(task, operationMap);
  const target = { kind: 'native', panel, controls: [], ...open };
  if (operations.length)
    target.operationControls = operations.map((op, index) => ({
      op,
      controls: [
        {
          selector: '#basics-direction',
          value: index === 0 ? 'encode' : 'decode',
          event: 'change',
        },
      ],
    }));
  return {
    ...(task.selectionGroup
      ? {
          selectionGroup: task.selectionGroup,
          selectionLabel: task.selectionLabel,
          selectionOrder: task.selectionOrder,
        }
      : {}),
    id: 'native:' + id,
    title,
    group,
    sourceToolIds: [panel],
    sourceOperationIds: operations,
    aliases,
    workspace: category === 'reference' ? group : workspace,
    reversible,
    type: taskType(category, group),
    mode: workspace === 'world' ? id : 'native',
    route,
    panel,
    open: target,
    ...(operations.length
      ? {
          sourceModes: operations.map((op) => operationMap.get(op).mode),
          directions: operations.map((op) => ({
            label: operationMap.get(op).name,
            operationId: op,
            op,
          })),
        }
      : {}),
    tip: source.tip || '',
  };
}
