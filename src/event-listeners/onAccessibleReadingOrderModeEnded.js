import selectors from 'selectors';
import core from 'core';
import { isRefreshingReadingOrder } from 'helpers/streamedPdfReadingOrder';
import defaultTool from 'constants/defaultTool';

export default (dispatch, store, documentViewerKey) => () => {
  const viewer = core.getDocumentViewer(documentViewerKey);
  if (isRefreshingReadingOrder(viewer)) {
    return;
  }

  const featureFlags = selectors.getFeatureFlags(store.getState());
  const { customizableUI } = featureFlags;

  if (customizableUI) {
    core.setToolMode(defaultTool);
  }
};
