import { useEffect } from 'react';
import selectors from 'selectors';
import { useSelector } from 'react-redux';
import { focusableElementDomString } from 'constants/focusableElementDomString';
import getRootNode from 'helpers/getRootNode';
import { useInstanceCore } from 'hooks/useCore/useCore';

export default function useTabFocus(enabled = true) {
  const core = useInstanceCore();
  const pageNumber = useSelector(selectors.getCurrentPage);

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }

    const getNextFocusableElement = (currentElement, direction) => {
      const focusable = getRootNode().querySelectorAll(focusableElementDomString);
      const focusableArray = Array.from(focusable);
      const currentIndex = focusableArray.indexOf(currentElement);
      const arrayLength = focusableArray.length;

      let index = currentIndex === -1 && direction === -1 ? arrayLength : currentIndex;
      for (let count = 0; count < arrayLength; count++) {
        index = (index + direction + arrayLength) % arrayLength;
        const candidate = focusableArray[index];
        if (candidate !== currentElement && isElementVisible(candidate)) {
          return candidate;
        }
      }

      return null;
    };

    const isElementVisible = (element) => {
      const computedStyle = window.getComputedStyle(element);
      return element && (element.offsetParent !== null || computedStyle.position === 'fixed');
    };

    const keydownListener = (e) => {
      if (e.key === 'Tab') {
        const documentViewer = core.getDocumentViewer();
        const viewerElement = documentViewer.getViewerElement();
        if (!viewerElement || !viewerElement.isConnected) {
          return;
        }

        const root = getRootNode();
        const activeElement = root.activeElement;
        if (activeElement !== viewerElement) {
          const nextElement = getNextFocusableElement(activeElement, e.shiftKey ? -1 : 1);
          if (!nextElement?.id.includes('pageText')) {
            return;
          }
          const displayMode = documentViewer.getDisplayModeManager().getDisplayMode();
          const inVisiblePage = displayMode.getVisiblePages().some((page) =>
            viewerElement.querySelector(`#pageContainer${page}`)?.contains(activeElement));
          if (inVisiblePage) {
            return;
          }
        }

        const page = viewerElement.querySelector(`#pageContainer${pageNumber}`);
        const target = page?.querySelector(`#pageText${pageNumber}`) || page;
        target?.focus();
        if (target && root.activeElement === target) {
          e.preventDefault();
        }
      }
    };

    window.addEventListener('keydown', keydownListener);
    return () => window.removeEventListener('keydown', keydownListener);
  }, [enabled, pageNumber]);
}
