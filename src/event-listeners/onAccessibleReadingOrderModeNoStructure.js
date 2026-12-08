import actions from 'actions';
import selectors from 'selectors';
import core from 'core';
import { prepareAccessibleModeContent } from 'helpers/accessibility';

const activeFallbacks = new WeakSet();

export default (dispatch, store, documentViewerKey) => () => {
  const isLoadingModalOpen = selectors.isElementOpen(store.getState(), 'loadingModal');
  const documentViewer = core.getDocumentViewer(documentViewerKey);
  const doc = documentViewer.getDocument();
  const manager = documentViewer.getAccessibleReadingOrderManager();
  if (!doc || activeFallbacks.has(documentViewer)) {
    return;
  }
  activeFallbacks.add(documentViewer);
  const displayMode = documentViewer.getDisplayModeManager().getDisplayMode();
  const visiblePages = displayMode.getVisiblePages();

  if (isLoadingModalOpen) {
    dispatch(actions.closeElement('loadingModal'));
  }

  let active = true;
  const isCurrentFallback = () => active;
  const addAccessibleContentToPageContainer = (visiblePages) => {
    if (!active) {
      return;
    }
    for (const pageNumber of visiblePages) {
      const pageContainer = documentViewer.getViewerElement().querySelector(`#pageContainer${pageNumber}`);
      const pageText = pageContainer?.querySelector(`#pageText${pageNumber}`);

      if (!pageText) {
        prepareAccessibleModeContent(store, pageNumber, documentViewer, isCurrentFallback);
      }
    }
  };

  // Adding accessible content to the visible pages if it's not already there
  addAccessibleContentToPageContainer(visiblePages);

  const stopFallback = () => {
    active = false;
    activeFallbacks.delete(documentViewer);
    documentViewer.removeEventListener('visiblePagesChanged', addAccessibleContentToPageContainer);
    documentViewer.removeEventListener('documentUnloaded', stopFallback);
    manager.removeEventListener('accessibleReadingOrderModeEnded', stopFallback);
  };

  documentViewer.addEventListener('visiblePagesChanged', addAccessibleContentToPageContainer);
  documentViewer.addEventListener('documentUnloaded', stopFallback);
  manager.addEventListener('accessibleReadingOrderModeEnded', stopFallback);
};
