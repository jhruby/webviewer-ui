/**
 * Searches the full document for the texts matching searchValue.
 * @method UI.searchTextFull
 * @param {string} searchValue The text value to look for
 * @param {object} [options] Search options
 * @param {boolean} [options.caseSensitive=false] Whether the search is case sensitive
 * @param {boolean} [options.wholeWord=false] Whether to search for whole words only
 * @param {boolean} [options.wildcard=false] Whether to search with wildcard characters. For example, *viewer
 * @param {boolean} [options.regex=false] Whether to search using regular expressions. For example, www(.*)com
 * @returns {Promise<void>} Returns a promise that resolves when the search is complete
 * @example
WebViewer(...)
  .then(function(instance) {
    const docViewer = instance.Core.documentViewer;

    // you must have a document loaded when calling this api
    docViewer.addEventListener('documentLoaded', async function() {
      await instance.UI.searchTextFull('test', {
        wholeWord: true
      });
    });
  });
 */

import actions from 'actions';
import core from 'core';
import { getSearchListeners } from 'helpers/search';
import selectors from 'selectors';
import { bindToInstance, getCurrentInstanceId, runWithInstance } from '../core/documentViewers';

const onResultThrottleTimeout = 100;

const activeSearches = new WeakMap();

function buildSearchModeFlag(options = {}) {
  const SearchMode = core.getSearchMode();
  const searchMode = [SearchMode.PAGE_STOP, SearchMode.HIGHLIGHT];

  if (options.caseSensitive) {
    searchMode.push(SearchMode.CASE_SENSITIVE);
  }
  if (options.wholeWord) {
    searchMode.push(SearchMode.WHOLE_WORD);
  }
  if (options.wildcard) {
    searchMode.push(SearchMode.WILD_CARD);
  }
  if (options.regex) {
    searchMode.push(SearchMode.REGEX);
  }

  searchMode.push(SearchMode.AMBIENT_STRING);

  return searchMode;
}

const searchTextFullFactory = (store) => (searchValue, options, isUserTriggered = true, config = {}) => {
  // The debounce timer may run after the user has switched to another instance.
  const searchInstanceId = store ? selectors.getInstanceId(store.getState()) : getCurrentInstanceId();
  return runWithInstance(searchInstanceId, () => searchInInstance(store, searchInstanceId, searchValue, options, isUserTriggered, config));
};

const searchInInstance = async (store, searchInstanceId, searchValue, options, isUserTriggered, config) => {
  const { shouldDispatchUIActions = true } = config;
  const dispatch = shouldDispatchUIActions ? store?.dispatch : undefined;
  const viewerKey = store ? selectors.getActiveDocumentViewerKey(store.getState()) : 1;
  const viewer = core.getDocumentViewer(viewerKey);
  const searchMode = buildSearchModeFlag(options);
  let canceled = false;
  let streamFinished = false;
  let firstResultDisplayed = false;
  let resultTimeout;
  let pendingResults = [];

  const cleanup = () => {
    viewer.removeEventListener('searchInProgress', onSearchStatus);
    viewer.removeEventListener('beforeDocumentLoaded', cancel);
    viewer.removeEventListener('documentUnloaded', cancel);
    activeSearches.delete(viewer);
  };
  const cancel = () => {
    canceled = true;
    clearTimeout(resultTimeout);
    cleanup();
  };
  const onSearchStatus = (isSearching) => {
    if (isSearching === undefined) {
      cancel();
    }
  };

  const notifyCompletion = () => {
    cleanup();
    const results = viewer.getPageSearchResults();
    const searchOptions = {
      caseSensitive: false,
      wholeWord: false,
      wildcard: false,
      regex: false,
      searchUp: false,
      ambientString: true,
      ...options,
    };
    const nextResult = results[store?.getState().search?.nextResultIndex];
    if (nextResult) {
      viewer.setActiveSearchResult(nextResult);
    }
    for (const listener of getSearchListeners() || []) {
      try {
        listener(searchValue, searchOptions, results);
      } catch (error) {
        console.error(error);
      }
    }
  };

  const flushResults = bindToInstance(searchInstanceId, () => {
    resultTimeout = undefined;
    const batch = pendingResults;
    pendingResults = [];
    viewer.displayAdditionalSearchResults(batch);
    if (!firstResultDisplayed) {
      viewer.setActiveSearchResult(batch[0]);
      firstResultDisplayed = true;
    }
    if (streamFinished && !canceled) {
      notifyCompletion();
    }
  });

  activeSearches.get(viewer)?.();
  viewer.clearSearchResults();
  activeSearches.set(viewer, cancel);
  // Hosts can temporarily intercept completion listeners during the UI call.
  // Register this reset listener after the host has restored the native event API.
  Promise.resolve().then(() => {
    if (!canceled && activeSearches.get(viewer) === cancel) {
      viewer.addEventListener('searchInProgress', onSearchStatus);
    }
  });
  viewer.addEventListener('beforeDocumentLoaded', cancel);
  viewer.addEventListener('documentUnloaded', cancel);

  if (dispatch) {
    isUserTriggered && dispatch(actions.openElement('searchPanel'));
    dispatch(actions.searchTextFull(searchValue, options));
  }

  try {
    const searchStream = viewer.search(options?.rightToLeft ? reverse(searchValue) : searchValue, searchMode);
    for await (const result of searchStream) {
      if (canceled) {
        return;
      }
      pendingResults.push(result);
      if (resultTimeout === undefined) {
        resultTimeout = setTimeout(flushResults, onResultThrottleTimeout);
      }
    }
    streamFinished = true;
    // The host can wrap the Core stream to filter its results after the native completion event.
    if (!canceled && resultTimeout === undefined) {
      runWithInstance(searchInstanceId, notifyCompletion);
    }
  } catch (error) {
    if (!canceled) {
      cancel();
      dispatch?.(actions.setProcessingSearchResults(false));
      console.error(error);
    }
  }
};

const reverse = (text) => {
  const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text);
  return Array.from(segments, ({ segment }) => segment).reverse().join('');
};

export default searchTextFullFactory;
