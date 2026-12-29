import { mountAudioWorkspace } from './media-workspace/audio.js';
import { mountFileWorkspace } from './media-workspace/file.js';
import {
  mountInitialLayout,
  mountPageFileDrop,
  resizableDock,
  Box,
  Link,
  animatePresence,
  configureMediaPlayback,
} from './ui/index.js';
import { mountQalculate } from './qalculate/index.js';
import { mountFunctionPlot } from './function-plot/index.js';
import { mountFileWorkbench } from './file-workbench/page.js';
import { mountFunTools } from './fun-tools/page.js';
import { mountPuzzleCodecs } from './puzzle-codecs/page.js';
import { mountForensics } from './forensics/page.js';
import { mountPractical } from './practical/index.js';
import { mountUnits } from './qalculate/units.js';
import { mountITReference } from './it-reference/page.js';
import { mountKnowledge } from './knowledge/page.js';
import { initReference } from './reference/index.js';
import { initScience } from './science/index.js';
import { initRoundFour } from './round4/index.js';
import { initGo } from './discovery/go.js';
import { initTuring } from './turing/ui.js';
import { initBasics } from './basics/ui.js';
import {
  mountGraphicSources,
  projectSourceSteps,
  setProjectSources,
  setNotebookSourceView,
} from './project-sources.js';
import { initCodeRunner } from './coderunner/ui.js';
import { initPaper } from './round3/paper.js';
import { mountChefTools } from './chef-tools/index.js';
import { initRoundTwo } from './round-two.js';
import { initRoundOne } from './round-one.js';
import { preparePage } from './page-preparation.js';
import { mountShell, decorateHeading, mountFooter } from './site-shell.js';
import { mountWorkspaceGuides } from './workspace.js';
import { initHuntTools } from './hunt-tools.js';
import { initHuntMedia } from './hunt-media.js';
import { initCyberChef } from './cyberchef.js';
import { initImageTools } from './image-tools.js';
import {
  initPreferences,
  initialRoute,
  configurePreferenceTargets,
  getPreferences,
} from './preferences.js';
import { initPlaybackPreferences, registerPlayback } from './playback-preferences.js';
import {
  initToolPreferences,
  activateToolPreferences,
  deactivateToolPreferences,
  rememberedToolSelection,
  rememberToolSelection,
} from './tool-preferences.js';
import { createPreferenceTargets } from './capabilities/preference-targets.js';
import { mountSitePages } from './site-pages.js';
import { toolPages, sitePages, notebookViewForRoute, resolveBrowseGroup } from './navigation.js';
import { loadRegistry, resolveCapability, subscribeRegistry } from './capabilities/registry.js';
import { mountCapabilityWorkspace } from './capabilities/workspace.js';
import { capabilityRoute } from './capabilities/routes.js';
import { selectPanelTask } from './capabilities/task-selection.js';
import { mountNativeWorkspaces } from './capabilities/native-workspaces.js';
import { mountReferenceWorkspaces } from './capabilities/reference-workspaces.js';
import { getCatalogue } from './chef-tools/catalog.js';
import { defaults } from './chef-tools/schema.js';
import { createInputSession } from './capabilities/input-session.js';
import { getBasicsSession } from './basics/ui.js';
import { mountFeedback } from './feedback/ui.js';
import { mountNotebook } from './notebook/page.js';
import { mountGraphics } from './graphics/page.js';
import { mountExpansion } from './expansion/index.js';
import { mountAtlas } from './atlas/index.js';
import { mountCharacterTables } from './character-tables/page.js';
import { mountTimezones } from './timezones/index.js';
import { mountOnlineQuery } from './online-query/index.js';
import { appendToolHelpContent } from './tool-help.js';
import { mountAnalysisUnlock } from './capabilities/analysis-unlock.js';

// Keep each controller's original order and result. Crossing the budget starts a
// new browser task even when animation frames are paused in a background tab.
let sliceStart = performance.now();
async function nextSlice() {
  if (performance.now() - sliceStart >= 9) {
    if (globalThis.scheduler?.yield) await scheduler.yield();
    else await new Promise((resolve) => setTimeout(resolve, 0));
    sliceStart = performance.now();
  }
}
async function mountStep(mount, ...args) {
  await nextSlice();
  return mount(...args);
}
initPreferences();
configureMediaPlayback(registerPlayback);
initPlaybackPreferences();
initToolPreferences();
await nextSlice();
mountInitialLayout();
const catalogueReady = loadRegistry().then(
  (registry) => {
    configurePreferenceTargets(createPreferenceTargets(registry));
    return true;
  },
  () => false,
);
const $ = (id) => document.getElementById(id);
function startupMessage(text) {
  const startup = $('app-startup');
  if (startup && startup.dataset.state !== 'error') $('startup-message').textContent = text;
}
startupMessage('正在准备工具界面…');
mountAnalysisUnlock($('main'), { navigate: panel });
const state = { panel: 'crypto' };
let hexEditor, knowledge;
const huntUI = await mountStep(initHuntTools);
await mountStep(initPaper, openRegisteredCapability);
await initRoundOne(mountStep, (id, input) =>
  openRegisteredCapability({ id, direction: 'decode' }, input),
);
const audioTools = await mountStep(mountAudioWorkspace);
await mountStep(initRoundFour);
await initScience(nextSlice);
await initReference(nextSlice);
await mountStep(mountAtlas, $('main'));
await mountStep(mountTimezones, $('main'));
await mountStep(mountCharacterTables, $('main'));
await mountStep(mountOnlineQuery, $('main'));
await mountStep(mountQalculate, $('main'));
await mountStep(mountFunctionPlot, $('main'));
await mountStep(mountUnits, $('main'));
await mountStep(mountPractical, $('main'));
await mountStep(mountFileWorkbench, $('main'));
const receiveFileImage = await mountStep(mountFunTools, $('main'));
const puzzleCodecs = await mountStep(mountPuzzleCodecs, $('main'));
await mountStep(mountForensics, $('main'), {
  receiveFileImage,
  async openTool(id, direction, fromSurvey) {
    const {
      entry,
      op,
      direction: selected,
    } = resolveCapability(await loadRegistry(), id, undefined, direction);
    if (!fromSurvey()) return;
    if (!entry) throw Error('没有找到对应工具。');
    const visit = routingRevision + 1;
    await panel(capabilityRoute(entry, op, selected));
    const active = () =>
      routingRevision === visit && currentCapability?.open.panel === entry.open.panel;
    if (active()) return active;
  },
  loadImage: (file, active) => imageTools.load(file, { isCurrent: active }),
});
await mountStep(initGo);
await mountStep(initTuring);
const itReference = await mountStep(mountITReference, $('main'), {
  navigate: panel,
  onKindChange: (kind) => panel('it-reference?task=native:it-' + kind),
});
knowledge = await mountStep(mountKnowledge, $('main'), {
  navigate: panel,
  onArticleChange: (id) => panel('knowledge?task=learn:' + id),
});
setProjectSources(itReference.panel, [
  'https://www.iana.org/protocols',
  'https://github.com/jshttp/mime-db',
  'https://github.com/publicsuffix/list',
]);
const chef = await mountStep(initCyberChef);
await mountStep(initBasics);
await mountStep(initCodeRunner);
const expansion = await mountExpansion(
  $('main'),
  {
    getAudio: audioTools.snapshot,
    loadAudioFile: audioTools.load,
  },
  mountStep,
);
appendToolHelpContent(
  'morse',
  Box({
    tag: 'p',
    children: [
      '难以处理的信号可手动尝试 ',
      Link({
        text: 'ggmorse 官方浏览器示例',
        attrs: {
          href: 'https://ggmorse.ggerganov.com/',
          target: '_blank',
          rel: 'noopener noreferrer',
        },
      }),
      '。外站独立运行；本站不会替你传送音频。',
    ],
  }),
);
const chefTools = await mountStep(mountChefTools, {
  openRecipe: (...args) => chef.openRecipe(...args),
});
const navigation = await mountStep(
  mountShell,
  document.querySelector('.site-header'),
  $('sidebar'),
  {
    navigate: openWorkspace,
  },
);
await mountStep(mountSitePages, $('main'), { navigate: panel, notebook: () => notebook });
let routingRevision = 0,
  capabilityWorkspace,
  nativeWorkspaces,
  referenceWorkspaces,
  currentCapability = null;
const implementationSelections = new Map();
document.addEventListener('arg:taskimplementationchange', ({ detail }) => {
  const byte =
      detail?.name === 'byte-codecs' &&
      typeof detail.codec === 'string' &&
      ['encode', 'decode'].includes(detail.direction),
    keyboard = detail?.name === 'keyboard-extra' && typeof detail.mode === 'string';
  if (!byte && !keyboard) return;
  const implementation = byte
    ? { codec: detail.codec, direction: detail.direction }
    : { mode: detail.mode };
  implementationSelections.set(detail.name, implementation);
  if (currentCapability?.open.panel !== detail.name) return;
  document.dispatchEvent(
    new CustomEvent('arg:tasksourceschange', {
      detail: {
        name: detail.name,
        taskId: currentCapability.taskId || currentCapability.id,
        capabilityId: currentCapability.id,
        implementation,
      },
    }),
  );
});
const lastTaskRoutes = new Map();
const inputSession = createInputSession();
let graphics;
// The router owns task/direction identity. Native controllers and Chef tasks
// deliberately have different computation APIs; source metadata needs neither.
const currentSource = () => {
  const remembered = lastTaskRoutes.get(currentCapability?.open.panel),
    selected =
      currentCapability?.open.kind === 'native'
        ? nativeWorkspaces?.getSelection(currentCapability, remembered)
        : remembered;
  return {
    tool: currentCapability?.title || '工具结果',
    route: currentCapability
      ? capabilityRoute(currentCapability, selected?.op, selected?.direction)
      : '',
  };
};
const notebook = await mountStep(mountNotebook, $('main'), {
  navigate: openWorkspace,
  current: currentSource,
  openGraphic: (...args) => graphics.open(...args),
  createGraphic: (...args) => graphics.create(...args),
  sendNoteToGraphic: (...args) => graphics.fromNote(...args),
});
graphics = await mountStep(mountGraphics, notebook.graphicsHost, {
  navigate: panel,
  notebook,
  current: currentSource,
});
const notebookDock = resizableDock({
  layout: document.querySelector('.layout'),
  content: notebook.panel,
  label: '笔记本',
  narrow: true,
  onClose: () => notebook.setDocked(false),
  onExpand: () => panel('notebook'),
  onNarrow: () => panel('notebook'),
});
function openWorkspace(route) {
  if (route === 'notebook' && state.panel !== 'notebook' && notebookDock.available) {
    notebook.setDocked(true);
    notebookDock.open();
    notebook.activate();
    setNotebookSourceView(notebook.panel);
    navigation.close();
    return;
  }
  return panel(route);
}
mountGraphicSources(graphics.panels);
function inputController(entry) {
  const owner = entry?.open?.panel;
  return entry?.open?.kind === 'operation'
    ? chefTools.getTask(owner)
    : getBasicsSession(owner) || expansion.getSession(owner) || puzzleCodecs.controller(owner);
}
async function panel(route) {
  const revision = ++routingRevision;
  const previousView = currentCapability ? currentSource().route : null;
  try {
    await graphics?.flush();
  } catch (error) {
    graphics.report(error);
    if (currentCapability) history.replaceState(history.state, '', '#' + currentSource().route);
    return;
  }
  if (revision !== routingRevision) return;
  hexEditor?.cancel();
  itReference.cancel();
  knowledge?.cancel();
  if (currentCapability)
    inputSession.capture(currentCapability, inputController(currentCapability));
  chefTools.deactivate();
  deactivateToolPreferences();
  const [path, query = ''] = String(route).split('?');
  const params = new URLSearchParams(query),
    taskId = params.get('task');
  let [name, group, subgroup] = path.split('/');
  if (name === 'browse') subgroup = resolveBrowseGroup(group, subgroup);
  const notebookView = notebookViewForRoute(path);
  if (notebookView) {
    name = 'notebook';
    group = '';
    subgroup = '';
    notebookDock.close({ restoreFocus: false });
  }
  let entry,
    operation,
    direction,
    selectionReadable = true;
  if (
    !notebookView &&
    (taskId ||
      (!sitePages.some((page) => page.route === name) &&
        !['resources', 'browse', 'knowledge'].includes(name)))
  ) {
    let registry;
    try {
      registry = await loadRegistry();
    } catch (error) {
      if (revision === routingRevision) {
        await panel('browse');
        capabilityWorkspace.retryRoute(route);
      }
      return;
    }
    if (revision !== routingRevision) return;
    if (taskId)
      ({
        entry,
        op: operation,
        direction,
      } = resolveCapability(
        registry,
        taskId,
        params.get('op'),
        params.get('dir'),
        params.get('view'),
      ));
    if (
      entry &&
      taskId === entry.id &&
      !params.has('op') &&
      !params.has('dir') &&
      !params.has('view')
    ) {
      const saved = rememberedToolSelection(entry.id);
      selectionReadable = saved !== undefined;
      if (saved) {
        const restored = resolveCapability(
          registry,
          entry.id,
          saved.op,
          saved.direction,
          saved.variant,
        );
        // A recipe seed is a one-time link instruction, never a preference,
        // including seeds saved by an older build.
        if (restored.entry?.id === entry.id && restored.entry.open.kind !== 'recipe')
          ({ entry, op: operation, direction } = restored);
      }
    }
    if (!entry) {
      const controller = chefTools.getTask(name);
      ({
        entry,
        op: operation,
        direction,
      } = selectPanelTask(registry, path, {
        remembered: lastTaskRoutes.get(name),
        operation: controller?.getOperation(),
      }));
    }
    if (entry?.listed === false) entry = null;
    if (entry) {
      [name, group] = entry.route.split('/');
    } else {
      name = 'browse';
      group = '';
      subgroup = '';
    }
  }
  if (name === 'resources') name = 'about';
  if (!$('panel-' + name)) {
    name = 'home';
    group = '';
  }
  const changed = state.panel !== name;
  state.panel = name;
  const destination = $('panel-' + name);
  if (entry) destination.dataset.motionPending = 'true';
  else delete destination.dataset.motionPending;
  // A direction change is the same task. Keep its mounted toolbar and real
  // focused controls; restore composition only when task identity changes.
  if (!entry || currentCapability?.id !== entry.id) capabilityWorkspace?.restore();
  nativeWorkspaces?.restore();
  currentCapability = null;
  preparePage(name, entry, group);
  if (name === 'cyberchef') chef.load();
  for (const section of document.querySelectorAll('.panel')) {
    const hide =
      section.id !== 'panel-' + name && !(notebookDock.opened && section === notebook.panel);
    if (section.hidden !== hide) section.hidden = hide;
  }
  const target =
    name === 'browse'
      ? name + (group ? '/' + group : '') + (subgroup ? '/' + subgroup : '')
      : name + (group ? '/' + group : '');
  navigation.setActive(target);
  navigation.close();
  const sourceDetail = {
    name,
    group,
    notebookView: notebookView?.id || null,
    capabilityId: entry?.id || null,
    taskId: entry?.taskId || entry?.id || null,
    topicKind: entry?.topicKind || null,
    kind: entry?.open.kind || null,
    operation,
    direction,
  };
  document.dispatchEvent(new CustomEvent('arg:panelchange', { detail: sourceDetail }));
  fileTools.syncMode(name === 'file' && entry?.open?.slice === 'hex');
  if (name === 'it-reference' && !entry) itReference.activate(group);
  if (name === 'knowledge' && !entry) {
    if (group) knowledge.activateCategory(group);
    else knowledge.activateArticle();
  }
  if (name === 'browse') capabilityWorkspace.showOverview(group, subgroup);
  const title =
    [...toolPages, ...sitePages].find((page) => page.route === name)?.title || '工具导航';
  // The same deep link can be opened again deliberately. Only the history
  // entry that consumed its seed may restore the draft. Never persist steps.
  const recipeVisit =
    name === 'cyberchef'
      ? (location.hash === '#' + route && history.state?.recipeVisit) ||
        performance.timeOrigin + ':' + revision
      : null;
  history.replaceState(
    recipeVisit ? { recipeVisit } : null,
    '',
    '#' + (notebookView?.route || (entry ? capabilityRoute(entry, operation, direction) : target)),
  );
  document.title =
    (notebookView && notebookView.id !== 'notes'
      ? notebookView.title + ' · 笔记本'
      : entry?.title || title) + ' · 迷雾工具箱';
  if (changed) {
    $('main').focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  if (entry) {
    currentCapability = entry;
    const selection = {
      id: entry.id,
      op: entry.open.kind === 'recipe' ? undefined : operation,
      direction,
      variant: entry.variantId,
    };
    lastTaskRoutes.set(entry.open.panel, selection);
    await capabilityWorkspace.activate(entry, { direction });
    if (revision !== routingRevision) return;
    try {
      if (puzzleCodecs.has(entry.open.panel)) {
        await puzzleCodecs.prepare(entry.open.panel);
        if (revision !== routingRevision) return;
      }
      if (entry.open.kind === 'learning') {
        knowledge.activateArticle(entry.open.articleId);
      } else if (entry.open.kind === 'operation') {
        if (
          !(await chefTools.selectCapability({
            panel: entry.open.panel,
            op: operation,
            capabilityId: entry.id,
            directions: entry.directions,
            topicKind: entry.topicKind,
            variantId: entry.variantId,
          }))
        )
          throw Error('该操作尚未就绪，请重新选择功能。');
        if (revision !== routingRevision) return;
        nativeWorkspaces.activateOperation(entry);
      } else if (
        entry.open.kind !== 'recipe' &&
        !(await nativeWorkspaces.activateNative(entry, { op: operation, direction }))
      )
        throw Error('无法切换到该功能，请重新选择。');
      if (revision !== routingRevision) return;
      if (recipeVisit) {
        let seed;
        if (entry.open.kind === 'recipe') {
          const catalogue = await getCatalogue();
          if (revision !== routingRevision) return;
          seed = [{ op: operation, args: defaults(catalogue.operations[operation]) }];
        }
        await chef.openRecipe(seed, undefined, {
          recipeVisit,
          navigate: false,
          isCurrent: () => revision === routingRevision,
        });
        if (revision !== routingRevision) return;
      }
      activateToolPreferences(destination, entry, operation);
      if (selectionReadable) rememberToolSelection(entry.id, selection);
      inputSession.adopt(entry, inputController(entry));
      referenceWorkspaces.activate(entry.route, entry);
      // The shared source owner finalizes after the real controller has mounted
      // its form/help, so a mixed topic never retains another member's footer.
      document.dispatchEvent(
        new CustomEvent('arg:tasksourceschange', {
          detail: { ...sourceDetail, implementation: implementationSelections.get(name) },
        }),
      );
    } catch (error) {
      if (revision === routingRevision) capabilityWorkspace.error(error);
    }
    if (revision === routingRevision) {
      delete destination.dataset.motionPending;
      if (changed || previousView !== currentSource().route) animatePresence(destination);
    }
  }
}

document.querySelector('.skip').addEventListener('click', (event) => {
  event.preventDefault();
  $('main').focus();
  $('main').scrollIntoView();
});

const imageTools = await mountStep(initImageTools);
await mountStep(initHuntMedia, huntUI, imageTools.getImage, audioTools.snapshot, {
  beginBarcode: imageTools.beginExternalTextResult,
  drawImage: imageTools.draw,
});
const roundTwo = await mountStep(initRoundTwo, {
  openCapability: openRegisteredCapability,
  getImage: imageTools.getImage,
  decodeImage: imageTools.decodeImage,
  getAudio: audioTools.snapshot,
  getFile: () => fileTools.snapshot(),
});
const fileTools = await mountStep(mountFileWorkspace, {
  navigate: panel,
  routeState: () => ({ revision: routingRevision, panel: state.panel }),
});
hexEditor = fileTools.editor;
nativeWorkspaces = await mountStep(mountNativeWorkspaces, {
  imageTools,
  roundTwo,
  hexEditor,
  itReference,
  getFile: fileTools.getBytes,
  getFileFile: fileTools.getFile,
  getAudioFile: audioTools.getFile,
});
chefTools.connect({
  imageTools,
  roundTwo,
  getFile: fileTools.getBytes,
  getAudioFile: audioTools.getFile,
  material: nativeWorkspaces,
});

const sourceSteps = projectSourceSteps($('main'));
while (!sourceSteps.next().done) await nextSlice();
for (const section of document.querySelectorAll('.panel'))
  decorateHeading(section.querySelector('.page-heading'), section.id.slice(6));
await mountStep(mountWorkspaceGuides, $('main'));
referenceWorkspaces = await mountStep(mountReferenceWorkspaces, $('main'), { navigate: panel });
capabilityWorkspace = await mountStep(mountCapabilityWorkspace, $('main'), {
  navigate: panel,
  openDirectory: navigation.openDirectory,
  onCategoryChange: navigation.setActive,
  searchKnowledge: () => getPreferences().searchKnowledge,
});
document.addEventListener('arg:openoperation', async (e) => {
  try {
    const registry = await loadRegistry(),
      source = registry.byOperation.get(e.detail?.op),
      { entry, op } = resolveCapability(registry, source?.id, e.detail?.op);
    if (entry && entry.listed !== false) await panel(capabilityRoute(entry, op));
  } catch (error) {
    capabilityWorkspace.error(error);
  }
});
// Navigation events carry identifiers only. A clue's text and parameters stay
// inside this direct handoff between the two mounted controllers.
async function openRegisteredCapability(target, input) {
  try {
    const registry = await loadRegistry(),
      { entry, op, direction } = resolveCapability(
        registry,
        target?.id,
        target?.op,
        target?.direction,
        target?.preferredVariant || target?.variant,
      );
    if (entry && entry.listed !== false) {
      await panel(capabilityRoute(entry, op, direction));
      if (input && currentCapability?.id === entry.id && typeof input.text === 'string')
        puzzleCodecs.controller(entry.open.panel)?.loadClue(input.text, input.options);
    }
  } catch (error) {
    capabilityWorkspace.error(error);
  }
}
document.addEventListener('arg:opencapability', (e) => openRegisteredCapability(e.detail));
// The real controller has already applied and invalidated this direction.
// Synchronize identity in place: tearing the workspace down here drops rapid
// changes while listeners are detached and can steal keyboard focus.
function syncTaskSelection({ op, direction }) {
  const entry = currentCapability;
  if (!entry) return;
  const selection = { id: entry.id, op, direction, variant: entry.variantId };
  lastTaskRoutes.set(entry.open.panel, selection);
  activateToolPreferences($('panel-' + entry.open.panel), entry, op);
  rememberToolSelection(entry.id, selection);
  history.replaceState(null, '', '#' + capabilityRoute(entry, op, direction));
  const detail = {
    name: entry.open.panel,
    taskId: entry.taskId || entry.id,
    capabilityId: entry.id,
    topicKind: entry.topicKind,
    kind: entry.open.kind,
    operation: op,
    direction,
    implementation: implementationSelections.get(entry.open.panel),
  };
  document.dispatchEvent(new CustomEvent('arg:taskselectionchange', { detail }));
  document.dispatchEvent(new CustomEvent('arg:tasksourceschange', { detail }));
}
document.addEventListener('arg:capability-native-direction', (e) => {
  if (currentCapability?.id === e.detail.id) syncTaskSelection({ direction: e.detail.direction });
});
document.addEventListener('arg:capability-direction', (e) => {
  if (currentCapability?.id === e.detail.capabilityId) syncTaskSelection({ op: e.detail.op });
});
await mountStep(mountFooter, $('main'), { navigate: panel });
await mountStep(mountFeedback, { getTask: () => currentCapability });
const launch = new URL(location.href);
if (launch.searchParams.has('editor')) {
  launch.search = '';
  launch.hash = 'cyberchef';
  history.replaceState(null, '', launch);
}
window.addEventListener('hashchange', () => panel(location.hash.slice(1)));
function homeFileTarget(files) {
  if (files.length > 1) return ['native:file-batch', 'input[type=file]:not([webkitdirectory])'];
  const file = files[0];
  if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf')
    return ['native:forensics-pdfinfo', 'input[type=file]'];
  if (['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml'].includes(file.type))
    return ['native:image', '#image-input'];
  if (file.type.startsWith('audio/')) return ['topic:audio-metadata', '#audio-input'];
  if (file.type.startsWith('video/')) return ['native:video-frames', '#video-file'];
  return ['native:file', '#file-input'];
}
mountPageFileDrop({
  activePanel: () => $('panel-' + state.panel),
  async openFromHome(files) {
    const [id, input] = homeFileTarget(files);
    const registry = await loadRegistry();
    if (state.panel !== 'home') return;
    const resolved = resolveCapability(registry, id);
    if (!resolved.entry) throw Error('未找到打开文件的工具。');
    const visit = routingRevision + 1;
    await panel(capabilityRoute(resolved.entry, resolved.op, resolved.direction));
    if (routingRevision !== visit) return;
    const root = $('panel-' + state.panel);
    const destination = root.querySelector(input);
    if (!destination) throw Error('文件入口未就绪，请重新拖入。');
    return destination;
  },
});
startupMessage('正在载入工具目录…');
export const startupReady = catalogueReady.then(async (prepared) => {
  if (!prepared) configurePreferenceTargets(createPreferenceTargets(await loadRegistry()));
  await nextSlice();
  return panel(location.hash.slice(1) || initialRoute());
});
subscribeRegistry((registry) => {
  configurePreferenceTargets(createPreferenceTargets(registry));
  if (currentCapability && registry.byId.get(currentCapability.id)?.listed === false) panel('home');
});
