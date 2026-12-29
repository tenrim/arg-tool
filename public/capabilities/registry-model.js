import {
  capabilityCategories as categories,
  capabilityGroupDefinitions as groupDefinitions,
  toolPages,
} from '../navigation.js';
import { classifyCatalogue } from '../chef-tools/catalog.js';
import { operationName } from '../cyberchef-i18n.js';
import { ARTICLES } from '../knowledge/catalogue.js';
import { CAPABILITY_TOPICS } from './topics.js';
import { CHAIN_ONLY_OPERATIONS } from './operation-policy.js';
import { consolidateTopics } from './topic-model.js';
import { isAnalysisEntry } from './analysis-access.js';
import { NATIVE_TASKS } from './native-catalog.js';
import { nativeEntry } from './native-entries.js';
import { appendOperationEntries, applyRecipePolicy, operationTarget } from './operation-entries.js';
import { indexEntry, sortEntries, createIndexes, projectGroups } from './registry-index.js';

function normalizeCatalogue(catalogue) {
  if (!catalogue || !catalogue.operations || Array.isArray(catalogue.operations)) {
    throw new TypeError('createRegistry requires the real CyberChef catalogue');
  }
  const classified = classifyCatalogue(catalogue);
  return {
    tools: toolPages.map((tool) => ({ ...tool, id: tool.route })),
    operations: classified.map((entry) => ({
      ...entry,
      id: entry.op,
      name: operationName(entry.op),
    })),
  };
}

function appendLessons(entries, context) {
  const { groupMap } = context;
  for (const article of ARTICLES) {
    const topic = groupMap.get(article.topicGroup);
    if (!topic || topic.category === 'knowledge')
      throw Error('科普内容缺少真实工具主题：' + article.id);
    entries.push(
      indexEntry(
        {
          id: 'learn:' + article.id,
          title: article.title,
          group: 'learn-' + topic.category,
          sourceToolIds: ['knowledge'],
          sourceOperationIds: [],
          aliases: [article.summary, ...article.aliases, topic.title],
          workspace: 'learning',
          type: 'learning',
          mode: 'learning',
          reversible: false,
          route: 'knowledge',
          panel: 'knowledge',
          open: { kind: 'learning', panel: 'knowledge', route: 'knowledge', articleId: article.id },
          articleId: article.id,
          topicGroup: article.topicGroup,
        },
        context,
      ),
    );
  }
}

function linkLessons(entries, entryMap, aliases) {
  // Link knowledge to actual capabilities without duplicating engines or
  // confusing factual query records with explanatory articles.
  const lessonByCapability = new Map();
  for (const article of ARTICLES)
    for (const id of article.capabilityIds) {
      const owner = entryMap.get(id);
      if (
        !owner ||
        owner.category === 'knowledge' ||
        owner.listed === false ||
        owner.group !== article.topicGroup
      )
        throw Error('科普必须对应同组真实可见功能：' + article.id + ' / ' + id);
      if (lessonByCapability.has(id)) throw Error('同一功能重复建立科普：' + id);
      lessonByCapability.set(id, 'learn:' + article.id);
    }
  for (const entry of entries.filter((item) => item.category !== 'knowledge')) {
    const lesson = lessonByCapability.get(entry.id);
    if (entry.listed !== false && !lesson) throw Error('可见功能缺少独立科普：' + entry.id);
    entry.learningIds = lesson ? [lesson] : [];
  }
  for (const article of ARTICLES) {
    const lesson = entryMap.get('learn:' + article.id);
    const related = article.relatedIds.map((id) => (entryMap.has(id) ? id : aliases.get(id)?.id));
    if (related.some((id) => !id)) throw Error('科普关联工具未登记：' + article.id);
    lesson.relatedIds = [...new Set(related)];
  }
}

function measureCoverage(catalogue, entries, groups) {
  const coveredToolIds = new Set(entries.flatMap((entry) => entry.sourceToolIds));
  const coveredOperationIds = new Set(entries.flatMap((entry) => entry.sourceOperationIds));
  const missingToolIds = catalogue.tools
    .filter((tool) => !coveredToolIds.has(tool.id))
    .map((tool) => tool.id);
  const missingOperationIds = catalogue.operations
    .filter((op) => !coveredOperationIds.has(op.id))
    .map((op) => op.id);
  const coverage = {
    toolCount: catalogue.tools.length,
    coveredToolCount: coveredToolIds.size,
    operationCount: catalogue.operations.length,
    coveredOperationCount: coveredOperationIds.size,
    entryCount: entries.length,
    visibleEntryCount: entries.filter((entry) => entry.listed !== false).length,
    visibleToolCount: entries.filter(
      (entry) => entry.listed !== false && entry.category !== 'knowledge',
    ).length,
    knowledgeCount: entries.filter(
      (entry) => entry.listed !== false && entry.category === 'knowledge',
    ).length,
    groupCount: groups.length,
    missingToolIds,
    missingOperationIds,
    sourceModes: Object.fromEntries(
      [...new Set(catalogue.operations.map((op) => op.mode))].map((mode) => [
        mode,
        catalogue.operations.filter((op) => op.mode === mode).length,
      ]),
    ),
    categories: categories.map((category) => ({
      id: category.id,
      title: category.title,
      groupCount: groups.filter((group) => group.category === category.id).length,
      entryCount: entries.filter(
        (entry) => entry.category === category.id && entry.listed !== false,
      ).length,
      sourceEntryCount: entries.filter((entry) => entry.category === category.id).length,
    })),
  };
  if (new Set(entries.map((entry) => entry.id)).size !== entries.length)
    throw new Error('Duplicate capability entry id');
  if (missingToolIds.length || missingOperationIds.length)
    throw new Error('The capability registry lost source inventory coverage');
  if (entries.flatMap((entry) => entry.sourceOperationIds).length !== coveredOperationIds.size)
    throw new Error('An operation has multiple canonical owners');
  return coverage;
}

export function createRegistry(catalogue, { includeLocked = true } = {}) {
  catalogue = normalizeCatalogue(catalogue);
  const groupMap = new Map(groupDefinitions.map((group) => [group.id, group]));
  const toolMap = new Map(catalogue.tools.map((tool) => [tool.id, tool]));
  const operationMap = new Map(catalogue.operations.map((op) => [op.id, op]));
  const context = { groupMap, toolMap, operationMap };
  const source = NATIVE_TASKS.map((task) => nativeEntry(task, context));
  appendOperationEntries(source, catalogue.operations, context);
  const indexed = source.map((entry) => indexEntry(entry, context));
  applyRecipePolicy(indexed);
  const consolidated = consolidateTopics(indexed, CAPABILITY_TOPICS, CHAIN_ONLY_OPERATIONS);
  const entries = consolidated.entries.map((entry) => ({
    ...entry,
    category: groupMap.get(entry.group).category,
  }));
  appendLessons(entries, context);
  sortEntries(entries, groupDefinitions);
  const { entryMap, byOperation, aliases } = createIndexes(entries, consolidated.aliases);
  linkLessons(entries, entryMap, aliases);
  // Keep complete source inventory; only browser discovery is gated.
  if (!includeLocked) {
    const hiddenIds = new Set(
      entries.filter(isAnalysisEntry).flatMap((entry) => [entry.id, ...entry.learningIds]),
    );
    for (const entry of entries) if (hiddenIds.has(entry.id)) entry.listed = false;
  }
  const groups = projectGroups(groupDefinitions, entries, entryMap);
  const coverage = measureCoverage(catalogue, entries, groups);
  return {
    categories,
    groups,
    entries,
    coverage,
    byId: entryMap,
    byOperation,
    aliases,
    operationTargets: new Map(
      catalogue.operations.map((operation) => [operation.id, operationTarget(operation)]),
    ),
  };
}
