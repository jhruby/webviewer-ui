import React from 'react';
import { act, render } from '@testing-library/react';
import { Provider } from 'react-redux';
import { createStore } from 'redux';
import useCore from 'hooks/useCore';
import { isRefreshingReadingOrder } from 'helpers/streamedPdfReadingOrder';
import Accessibility from './Accessibility';

jest.mock('hooks/useCore', () => jest.fn());
jest.mock('helpers/getRootNode', () => jest.fn());
jest.mock('helpers/streamedPdfReadingOrder', () => ({ isRefreshingReadingOrder: jest.fn() }));
jest.mock('actions', () => ({
  setShouldAddA11yContentToDOM: (visible) => ({ type: 'visibility', visible }),
}));
jest.mock('selectors', () => ({
  shouldAddA11yContentToDOM: (visible) => visible,
  getCurrentPage: () => 1,
  isElementOpen: () => false,
  isElementDisabled: () => false,
}));
jest.mock('react-i18next', () => ({ useTranslation: () => [(key) => key] }));

it('keeps the focused document shortcut mounted during a retry and removes it on exit', () => {
  const manager = new EventTarget();
  const viewer = { getAccessibleReadingOrderManager: () => manager };
  useCore.mockReturnValue({ core: {
    getDocumentViewer: () => viewer,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  } });
  const store = createStore((visible = true, action) => action.type === 'visibility' ? action.visible : visible);
  const { getByRole, queryByRole } = render(<Provider store={store}><Accessibility /></Provider>);
  const name = { name: 'accessibility.document' };
  const shortcut = getByRole('link', name);
  act(() => shortcut.focus());

  isRefreshingReadingOrder.mockImplementation((candidate) => candidate === viewer);
  const emit = (event) => act(() => {
    manager.dispatchEvent(new Event(event));
  });
  emit('accessibleReadingOrderModeEnded');
  emit('accessibleReadingOrderModeStarted');
  expect(shortcut.isConnected).toBe(true);
  expect(document.activeElement).toBe(shortcut);

  isRefreshingReadingOrder.mockReturnValue(false);
  emit('accessibleReadingOrderModeEnded');
  expect(queryByRole('link', name)).toBeNull();
});
