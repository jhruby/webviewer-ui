import { prepareAccessibleModeContent } from 'helpers/accessibility';
import core from 'core';

export default (store, documentViewerKey) => async (pageNumber) => {
  const state = store.getState();
  if (!state.viewer.shouldAddA11yContentToDOM) {
    return;
  }

  const viewer = core.getDocumentViewer(documentViewerKey ?? state.viewer.activeDocumentViewerKey);
  const doc = viewer.getDocument();
  const aroModeManager = viewer.getAccessibleReadingOrderManager();
  const isStructuredFile = await aroModeManager.isStructuredFile();

  if (!doc || viewer.getDocument() !== doc || !store.getState().viewer.shouldAddA11yContentToDOM) {
    return;
  }

  if (isStructuredFile) {
    const pageContainerElement = viewer.getViewerElement().querySelector(`#pageContainer${pageNumber}`);
    if (pageContainerElement) {
      pageContainerElement.tabIndex = 0;
    }
    return;
  }

  prepareAccessibleModeContent(store, pageNumber, viewer);
};
