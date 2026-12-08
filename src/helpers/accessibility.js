import getRootNode from 'helpers/getRootNode';
import core from 'core';


export function isKeyboardNav() {
  return document.documentElement.getAttribute('data-tabbing') === 'true';
}

export function findFocusableIndex(elements, toFind) {
  let index = -1;
  if (!toFind) {
    return index;
  }
  for (let i = 0; i < elements.length; i++) {
    if (elements[i] === toFind) {
      index = i;
      break;
    }
  }
  return index;
}

export function escapePressListener(event, onEscapeFunction) {
  if (event.key === 'Escape') {
    onEscapeFunction(event);
  }
}

// Takes the caller's `t` (from useTranslation) because this helper is called outside the top level of components.
export function getButtonPressedAnnouncement(buttonName, t) {
  return t('action.buttonPressed', { buttonName: t(buttonName) });
}

export function createAnnouncement(onClickAnnouncement) {
  if (onClickAnnouncement) {
    const el = document.createElement('div');
    const id = `speak-${Date.now()}`;
    el.setAttribute('id', id);
    el.setAttribute('aria-live', 'assertive');
    el.classList.add('visually-hidden');
    const parent = !window.isApryseWebViewerWebComponent ? document.body : getRootNode();
    parent.appendChild(el);

    window.setTimeout(function() {
      const node = getRootNode()?.getElementById(id);
      if (node) {
        node.innerText = onClickAnnouncement;
      }
    }, 100);

    window.setTimeout(function() {
      const node = getRootNode()?.getElementById(id);
      node?.remove();
    }, 1000);
  }
}

export function shouldEndAccessibleReadingOrderMode() {
  const accessibleReadingOrderManager = core.getDocumentViewer()?.getAccessibleReadingOrderManager();
  accessibleReadingOrderManager?.endAccessibleReadingOrderMode();
}

export function prepareAccessibleModeContent(store, pageNumber, viewer, isCurrentFallback) {
  const state = store.getState();

  if (state.viewer.shouldAddA11yContentToDOM) {
    const doc = viewer.getDocument();
    if (!doc) {
      return;
    }
    doc.loadPageText(pageNumber, async (text) => {
      // A no-structure event already settled this fallback's status. Page-complete
      // callers need to check again because the reader can restart during text extraction.
      const needsText = isCurrentFallback ? isCurrentFallback() : !await viewer.getAccessibleReadingOrderManager().isStructuredFile();
      if (!needsText || viewer.getDocument() !== doc ||
        !store.getState().viewer.shouldAddA11yContentToDOM) {
        return;
      }
      const id = `pageText${pageNumber}`;
      // Reuse a fallback inserted by another page-text callback so it keeps keyboard focus.
      const pageContainerElement = viewer.getViewerElement().querySelector(`#pageContainer${pageNumber}`);
      if (!pageContainerElement) {
        return;
      }
      const pageText = `Page ${pageNumber}.\n${text}\nEnd of page ${pageNumber}.`;
      const existingTextContainer = pageContainerElement.querySelector(`#${id}`);
      if (existingTextContainer) {
        existingTextContainer.textContent = pageText;
        return;
      }

      const textContainer = document.createElement('div');
      textContainer.tabIndex = 0;
      textContainer.textContent = pageText;
      textContainer.style = 'font-size: 5px; overflow: auto; position: absolute; z-index: -99999; top: 0; bottom: 0;';
      textContainer.id = id;
      // add pageText to the beginning of the pageContainer so that it comes first in tab order
      pageContainerElement.prepend(textContainer);
      if (pageContainerElement.getRootNode().activeElement === pageContainerElement) {
        textContainer.focus({ preventScroll: true });
      }
    });
  }
}
