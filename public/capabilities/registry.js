import { getCatalogue } from '../chef-tools/catalog.js';
import { analysisAccess, isAnalysisEntry } from './analysis-access.js';
import { createRegistry } from './registry-model.js';

// Public entry point. Sync consumers can build a registry from the catalogue
// directly. The browser shares a retryable promise and updates it on unlock.
export { capabilityCategories, capabilityCategories as categories } from '../navigation.js';
export { literalSearchEvidence } from './search.js';
export { CHEF_OPERATION_PAIRS } from './operation-pairs.js';
export { representativePreferences } from './registry-index.js';
export { resolveCapability, searchEntries } from './registry-discovery.js';
export { createRegistry };

let registryPromise, loadedCatalogue;
const registryListeners = new Set();
export function isDiscoverableArticle(article) {
  return analysisAccess.unlocked() || !isAnalysisEntry(article);
}
export function subscribeRegistry(listener) {
  registryListeners.add(listener);
  return () => registryListeners.delete(listener);
}
analysisAccess.subscribe(() => {
  registryPromise?.then(
    (registry) => {
      Object.assign(
        registry,
        createRegistry(loadedCatalogue, { includeLocked: analysisAccess.unlocked() }),
      );
      for (const listener of registryListeners) listener(registry);
    },
    () => {
      /* Existing directory retry owns failed catalogue loading. */
    },
  );
});
export function loadRegistry() {
  return (registryPromise ??= getCatalogue()
    .then((catalogue) => {
      loadedCatalogue = catalogue;
      return createRegistry(catalogue, { includeLocked: analysisAccess.unlocked() });
    })
    .catch((error) => {
      registryPromise = null;
      throw error;
    }));
}
