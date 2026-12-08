import { workerTypes } from 'constants/types';

const refreshingViewers = new WeakSet();

export const isRefreshingReadingOrder = (viewer) => refreshingViewers.has(viewer);

export function watchForReadingOrderRetry(viewer) {
  const doc = viewer.getDocument();
  if (doc?.getType() !== workerTypes.PDF) {
    return;
  }

  const manager = viewer.getAccessibleReadingOrderManager();
  let downloadComplete = false;
  let missingStructure = false;
  let timer;

  const stop = () => {
    clearTimeout(timer);
    doc.removeEventListener('documentComplete', onDownloadComplete);
    viewer.removeEventListener('documentUnloaded', stop);
    manager.removeEventListener('accessibleReadingOrderModeNoStructure', onNoStructure);
    manager.removeEventListener('accessibleReadingOrderModeReady', stop);
    manager.removeEventListener('accessibleReadingOrderModeEnded', stop);
  };

  const retry = async () => {
    stop();
    if (viewer.getDocument() !== doc || !manager.isInAccessibleReadingOrderMode()) {
      return;
    }

    const element = viewer.getViewerElement();
    const renderedPages = new Set(viewer.getDisplayModeManager().getDisplayMode().getVisiblePages());
    for (const fallback of element.querySelectorAll('[id^="pageText"]')) {
      const match = /^pageText(\d+)$/.exec(fallback.id);
      if (match) {
        renderedPages.add(Number(match[1]));
      }
    }
    const focused = element.getRootNode().activeElement;
    if (focused && element.contains(focused) && /^pageText\d+$/.test(focused.id)) {
      // Core removes pageText when the mode ends. Keep focus on the same page throughout.
      const page = focused.parentElement;
      if (!page.hasAttribute('tabindex')) {
        page.tabIndex = -1;
      }
      page.focus({ preventScroll: true });
    }

    let started;
    refreshingViewers.add(viewer);
    try {
      manager.endAccessibleReadingOrderMode();
      started = manager.startAccessibleReadingOrderMode();
    } finally {
      refreshingViewers.delete(viewer);
    }
    await started;
    if (viewer.getDocument() === doc && await manager.isStructuredFile() &&
      viewer.getDocument() === doc && manager.isInAccessibleReadingOrderMode()) {
      for (const pageNumber of renderedPages) {
        const page = element.querySelector(`#pageContainer${pageNumber}`);
        if (page) {
          page.tabIndex = 0;
        }
      }
    }
  };

  const scheduleIfReady = () => {
    if (downloadComplete && missingStructure && timer === undefined) {
      // Core can emit noStructure twice while finishing its initial mode startup.
      timer = setTimeout(() => retry().catch((error) => console.warn('Could not refresh the PDF reading order.', error)), 0);
    }
  };
  const onDownloadComplete = () => {
    downloadComplete = true;
    scheduleIfReady();
  };
  const onNoStructure = () => {
    missingStructure = true;
    scheduleIfReady();
  };

  // The public Document forwards the downloader's completion event. Its page-info
  // promise can resolve earlier, while the tag tree is still in transit.
  doc.addEventListener('documentComplete', onDownloadComplete);
  viewer.addEventListener('documentUnloaded', stop);
  manager.addEventListener('accessibleReadingOrderModeNoStructure', onNoStructure);
  manager.addEventListener('accessibleReadingOrderModeReady', stop);
  manager.addEventListener('accessibleReadingOrderModeEnded', stop);
}
