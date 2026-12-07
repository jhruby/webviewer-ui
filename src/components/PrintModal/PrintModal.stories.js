import React from 'react';
import PrintModalComponent from './PrintModal';
import PrintModalContainer from './PrintModalContainer';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { userEvent, within, expect } from 'storybook/test';
import { copyMapWithDataProperties } from 'constants/map';
import { getTranslatedText } from 'src/helpers/testTranslationHelper';
const NOOP = () => { };

export default {
  title: 'Components/PrintModal',
  component: PrintModalComponent,
};

const initialState = {
  viewer: {
    disabledElements: {},
    customElementOverrides: {},
    customPanels: [],
    openElements: {
      printModal: true,
    },
    pageLabels: [],
    sortStrategy: 'position',
    colorMap: copyMapWithDataProperties('currentStyleTab', 'iconColor'),
    displayMode: 'Single',
    currentPage: 1
  },
  document: {
    printQuality: 1,
  },
  featureFlags: {
    customizableUI: false,
  },
};

const store = configureStore({
  reducer: () => initialState
});


export const PrintModal = () => (
  <Provider store={store}>
    <PrintModalContainer />
  </Provider>
);

PrintModal.play = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await userEvent.click(canvas.getByLabelText(getTranslatedText('option.print.specifyPages')));
  const customPagesInput = canvas.getByRole('textbox');
  expect(customPagesInput).toHaveAttribute('placeholder', getTranslatedText('message.customPrintPlaceholder'));
  await userEvent.type(customPagesInput, '1-2');
  expect(customPagesInput).toHaveValue('1-2');
  expect(canvas.queryByLabelText(getTranslatedText('option.print.view'))).toBeNull();
};

export const Printing = () => (
  <Provider store={store}>
    <PrintModalComponent
      isOpen
      isPrinting
      isPrintButtonDisabled
      currentPage={1}
      pageCount={9}
      printQuality={3}
      count={2}
      printTotal={9}
      closePrintModal={NOOP}
      createPagesAndPrint={NOOP}
      setIsWatermarkModalVisible={NOOP}
    />
  </Provider>
);
