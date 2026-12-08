import core from 'core';
import onStarted from './onAccessibleReadingOrderModeStarted';
import onNoStructure from './onAccessibleReadingOrderModeNoStructure';

jest.mock('core', () => ({
  getDocumentViewer: jest.fn(),
  getContentEditManager: jest.fn(),
  getFormFieldCreationManager: () => ({ endFormFieldCreationMode: jest.fn() }),
}));
jest.mock('actions', () => ({ openElement: jest.fn() }));
jest.mock('selectors', () => ({ isElementOpen: () => false }));
jest.mock('helpers/getRootNode', () => jest.fn());

describe('streamed PDF reading order', () => {
  let doc;
  let viewer;
  let manager;
  let page;
  let textCallbacks;
  let structured;
  let tagsAvailable;
  let modeActive;
  let dispatch;
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const emit = (target, type) => target.dispatchEvent(new Event(type));
  const noStructure = () => emit(manager, 'accessibleReadingOrderModeNoStructure');
  const downloadComplete = () => emit(doc, 'documentComplete');
  const finishText = async () => {
    await Promise.all(textCallbacks.splice(0).map((callback) => callback('Page content')));
  };

  beforeEach(() => {
    textCallbacks = [];
    structured = false;
    tagsAvailable = false;
    modeActive = true;
    doc = Object.assign(new EventTarget(), {
      getType: () => 'pdf',
      getDocumentCompletePromise: () => Promise.resolve(),
      loadPageText: jest.fn((number, callback) => textCallbacks.push(callback)),
    });
    const element = document.createElement('div');
    page = document.createElement('div');
    page.id = 'pageContainer1';
    element.appendChild(page);
    document.body.appendChild(element);
    manager = Object.assign(new EventTarget(), {
      isStructuredFile: () => Promise.resolve(structured),
      isInAccessibleReadingOrderMode: () => modeActive,
      endAccessibleReadingOrderMode: jest.fn(() => {
        modeActive = false;
        page.querySelector('#pageText1')?.remove();
        emit(manager, 'accessibleReadingOrderModeEnded');
      }),
      startAccessibleReadingOrderMode: jest.fn(() => {
        modeActive = true;
        structured = tagsAvailable;
        emit(manager, 'accessibleReadingOrderModeStarted');
        emit(manager, structured ? 'accessibleReadingOrderModeReady' : 'accessibleReadingOrderModeNoStructure');
      }),
    });
    viewer = Object.assign(new EventTarget(), {
      getDocument: () => doc,
      getAccessibleReadingOrderManager: () => manager,
      getDisplayModeManager: () => ({ getDisplayMode: () => ({ getVisiblePages: () => [1] }) }),
      getViewerElement: () => element,
    });
    core.getDocumentViewer.mockReturnValue(viewer);
    dispatch = jest.fn();
    const store = { getState: () => ({ viewer: { shouldAddA11yContentToDOM: true } }) };
    manager.addEventListener('accessibleReadingOrderModeStarted', onStarted(dispatch, store, 1));
    manager.addEventListener('accessibleReadingOrderModeNoStructure', onNoStructure(dispatch, store, 1));
    emit(manager, 'accessibleReadingOrderModeStarted');
  });

  afterEach(() => {
    document.body.replaceChildren();
  });

  it('keeps focus on the same page when tags arrive after page metadata', async () => {
    noStructure();
    noStructure();
    await finishText();
    expect(doc.loadPageText).toHaveBeenCalledTimes(1);
    page.firstChild.focus();
    await doc.getDocumentCompletePromise();
    await settle();
    expect(manager.startAccessibleReadingOrderMode).not.toHaveBeenCalled();

    tagsAvailable = true;
    downloadComplete();
    await settle();
    expect(manager.startAccessibleReadingOrderMode).toHaveBeenCalledTimes(1);
    expect(page.tabIndex).toBe(0);
    expect(document.activeElement).toBe(page);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it('restores focus to the replacement text for an untagged PDF', async () => {
    noStructure();
    await finishText();
    page.firstChild.focus();
    downloadComplete();
    await settle();
    expect(document.activeElement).toBe(page);
    await finishText();
    expect(document.activeElement).toBe(page.querySelector('#pageText1'));
    expect(manager.startAccessibleReadingOrderMode).toHaveBeenCalledTimes(1);
  });

  it('keeps focus on a control the user selected while replacement text was loading', async () => {
    noStructure();
    await finishText();
    page.firstChild.focus();
    downloadComplete();
    await settle();
    const button = document.body.appendChild(document.createElement('button'));
    button.focus();
    await finishText();
    expect(document.activeElement).toBe(button);
  });

  it('discards page text that finishes after structured reading order takes over', async () => {
    noStructure();
    tagsAvailable = true;
    downloadComplete();
    await settle();
    await finishText();
    expect(page.querySelector('#pageText1')).toBeNull();
    expect(page.tabIndex).toBe(0);
  });

  it('handles completion while the first structure check is still running', async () => {
    downloadComplete();
    await settle();
    expect(manager.startAccessibleReadingOrderMode).not.toHaveBeenCalled();
    noStructure();
    await settle();
    expect(manager.startAccessibleReadingOrderMode).toHaveBeenCalledTimes(1);
  });

  it.each(['documentUnloaded', 'accessibleReadingOrderModeEnded', 'accessibleReadingOrderModeReady'])(
    'cancels the queued retry on %s', async (event) => {
      noStructure();
      downloadComplete();
      emit(event === 'documentUnloaded' ? viewer : manager, event);
      await settle();
      expect(manager.startAccessibleReadingOrderMode).not.toHaveBeenCalled();
    },
  );
});
