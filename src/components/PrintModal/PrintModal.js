import React, { useEffect, useMemo, useState } from 'react';
import { useDispatch } from 'react-redux';
import { useTranslation } from 'react-i18next';
import PropTypes from 'prop-types';

import actions from 'actions';
import Choice from 'components/Choice';
import DataElementWrapper from 'components/DataElementWrapper';
import ModalWrapper from 'components/ModalWrapper';
import WatermarkModal from 'components/PrintModal/WatermarkModal';
import DataElements from 'constants/dataElement';
import LayoutMode from 'constants/layoutMode';
import getClassName from 'helpers/getClassName';
import getPageArrayFromString from 'helpers/getPageArrayFromString';
import useFocusHandler from 'hooks/useFocusHandler';
import useFocusOnClose from 'hooks/useFocusOnClose';
import { PAGE_RANGES } from 'src/hooks/usePageRanges';
import './PrintModal.scss';

const getCurrentPages = (currentPage, pageCount, layoutMode, currentPageOnly) => {
  if (!Number.isInteger(currentPage) || currentPage < 1 || currentPage > pageCount) {
    return [];
  }
  if (currentPageOnly) {
    return [currentPage];
  }
  switch (layoutMode) {
    case LayoutMode.FacingCover:
    case LayoutMode.FacingCoverContinuous:
      if (currentPage === 1 || (currentPage === pageCount && pageCount % 2 === 0)) {
        return [currentPage];
      }
      return currentPage % 2 ? [currentPage - 1, currentPage] : [currentPage, currentPage + 1];
    case LayoutMode.Facing:
    case LayoutMode.FacingContinuous:
      if (currentPage === pageCount && pageCount % 2 === 1) {
        return [currentPage];
      }
      return currentPage % 2 ? [currentPage, currentPage + 1] : [currentPage - 1, currentPage];
    default:
      return [currentPage];
  }
};

const PrintModal = ({
  isDisabled,
  isOpen,
  isApplyWatermarkDisabled,
  disabledPrintRange,
  printAnnotations = true,
  activeDocumentViewerKey,
  currentPage,
  pageCount,
  layoutMode,
  printQuality,
  isGrayscale,
  setIsGrayscale,
  includeAnnotations,
  setIncludeAnnotations,
  includeComments,
  setIncludeComments,
  isWatermarkModalVisible,
  setIsWatermarkModalVisible,
  watermarkModalOptions,
  closePrintModal,
  createPagesAndPrint,
  count,
  printTotal,
  stepNumber,
  isPrinting,
  isPrintButtonDisabled,
}) => {
  const dispatch = useDispatch();
  const [t] = useTranslation();
  const [selectedRange, setSelectedRange] = useState(PAGE_RANGES.ALL);
  const [customRange, setCustomRange] = useState('');
  const pageRange = disabledPrintRange ? PAGE_RANGES.CURRENT_PAGE : selectedRange;
  const pages = useMemo(() => {
    if (!isOpen) {
      return [];
    }
    if (pageRange === PAGE_RANGES.CURRENT_PAGE) {
      return getCurrentPages(currentPage, pageCount, layoutMode, disabledPrintRange);
    }
    const input = pageRange === PAGE_RANGES.SPECIFY ? customRange.replace(/\s+/g, '') : '';
    return getPageArrayFromString(input, [], pageCount);
  }, [isOpen, pageRange, currentPage, pageCount, layoutMode, customRange, disabledPrintRange]);
  const total = printTotal || pages.length;
  const openWatermarkModal = useFocusHandler(() => setIsWatermarkModalVisible(true));
  const submitWatermark = useFocusOnClose((value) => dispatch(actions.setWatermarkModalOptions(value)), 'applyWatermark');
  const onPrint = (event) => {
    event.preventDefault();
    createPagesAndPrint(pages);
  };

  useEffect(() => {
    if (!isOpen) {
      setIsWatermarkModalVisible(false);
    }
  }, [isOpen, setIsWatermarkModalVisible]);

  if (isDisabled || !isOpen) {
    return null;
  }

  return (
    <>
      <WatermarkModal
        isVisible={isWatermarkModalVisible}
        activeDocumentViewerKey={activeDocumentViewerKey}
        pageIndexToView={currentPage - 1}
        modalClosed={setIsWatermarkModalVisible}
        formSubmitted={submitWatermark}
        watermarkLocations={watermarkModalOptions}
      />
      <div className={getClassName('Modal PrintModal', { isOpen })} data-element={DataElements.PRINT_MODAL}>
        <ModalWrapper
          isOpen={!isWatermarkModalVisible}
          title="option.print.printSettings"
          modalDataElement={DataElements.PRINT_MODAL}
          containerOnClick={(event) => event.stopPropagation()}
          onCloseClick={closePrintModal}
          closeButtonDataElement="printModalCloseButton"
        >
          <div className="settings">
            <div className="section">
              {disabledPrintRange ? (
                <span className="disabledPrintRangeWarning">{t('warning.print.current')}</span>
              ) : (
                <div className="section-label">{t('option.print.pages')}:</div>
              )}
              <form className="settings-form" onSubmit={onPrint}>
                {!disabledPrintRange && (
                  <>
                    <Choice
                      dataElement="allPagesPrintOption"
                      id="all-pages"
                      name="pages"
                      radio
                      label={t('option.print.all')}
                      checked={pageRange === PAGE_RANGES.ALL}
                      onChange={() => setSelectedRange(PAGE_RANGES.ALL)}
                      disabled={isPrinting}
                      center
                    />
                    <Choice
                      dataElement="currentPagePrintOption"
                      id="current-page"
                      name="pages"
                      radio
                      label={t('option.print.current')}
                      checked={pageRange === PAGE_RANGES.CURRENT_PAGE}
                      onChange={() => setSelectedRange(PAGE_RANGES.CURRENT_PAGE)}
                      disabled={isPrinting}
                      center
                    />
                    <Choice
                      dataElement="customPagesPrintOption"
                      id="custom-pages"
                      name="pages"
                      className="specify-pages-choice"
                      radio
                      checked={pageRange === PAGE_RANGES.SPECIFY}
                      onChange={() => setSelectedRange(PAGE_RANGES.SPECIFY)}
                      label={
                        <>
                          {t('option.print.specifyPages')}
                          <input
                            id="specifyPagesInput"
                            hidden={pageRange !== PAGE_RANGES.SPECIFY}
                            type="text"
                            value={customRange}
                            placeholder={t('message.customPrintPlaceholder')}
                            aria-label={t('message.customPrintPlaceholder')}
                            onChange={(event) => setCustomRange(event.target.value)}
                            disabled={isPrinting}
                          />
                        </>
                      }
                      disabled={isPrinting}
                      center
                    />
                  </>
                )}
                {printAnnotations && (
                  <>
                    <Choice
                      dataElement="commentsPrintOption"
                      id="include-comments"
                      name="comments"
                      label={t('option.print.includeComments')}
                      onChange={() => setIncludeComments((value) => !value)}
                      checked={includeComments}
                      disabled={isPrinting}
                      center
                    />
                    <Choice
                      dataElement="annotationsPrintOption"
                      id="include-annotations"
                      name="annotations"
                      label={t('option.print.includeAnnotations')}
                      onChange={() => setIncludeAnnotations((value) => !value)}
                      checked={includeAnnotations}
                      disabled={isPrinting}
                      center
                    />
                  </>
                )}
                <Choice
                  dataElement="grayscalePrintOption"
                  id="print-grayscale"
                  name="grayscale"
                  label={t('option.print.printGrayscale')}
                  onChange={() => setIsGrayscale((value) => !value)}
                  checked={isGrayscale}
                  disabled={isPrinting}
                  center
                />
              </form>
            </div>
            <DataElementWrapper className="section" dataElement={DataElements.PRINT_QUALITY}>
              <label className="section-label" htmlFor="printQualitySelect">{t('option.print.pageQuality')}:</label>
              <div className="printQualitySelectLabel">
                <select
                  id="printQualitySelect"
                  className="printQualitySelect"
                  onChange={(event) => dispatch(actions.setPrintQuality(Number(event.target.value)))}
                  value={printQuality === 1 ? 3 : printQuality}
                >
                  <option value="5">{t('option.print.qualityHigh')}</option>
                  <option value="3">{t('option.print.qualityNormal')}</option>
                  <option value="2">{t('option.print.qualityMobile')}</option>
                </select>
              </div>
              <div className="total">
                {isPrinting ? (
                  <div className="print-progress-container">
                    <div><b>{t('message.processing')} {Math.max(count, 0)}/{total}</b></div>
                    <div
                      className="progress-bar"
                      role="progressbar"
                      aria-label={t('message.processing')}
                      aria-valuemax={total || 1}
                      aria-valuenow={Math.max(count, 0)}
                    >
                      <div css={{ width: total ? String(Math.round(Math.max(count, 0) / total * 100)).concat('%') : '0%' }} />
                    </div>
                  </div>
                ) : (
                  <div>{t('message.printTotalPageCount', { count: total })}</div>
                )}
              </div>
            </DataElementWrapper>
            {!isApplyWatermarkDisabled && (
              <DataElementWrapper className="section watermark-section" dataElement={DataElements.PRINT_WATERMARK}>
                <div className="section-label">{t('option.watermark.title')}</div>
                <button type="button" data-element="applyWatermark" className="apply-watermark" disabled={isPrinting} onClick={openWatermarkModal}>
                  {t('option.watermark.addNew')}
                </button>
              </DataElementWrapper>
            )}
          </div>
          <div className="divider" />
          <div className="buttons">
            <button type="button" className="button cancel-button" name="cancel-button" onClick={closePrintModal}>{t('action.cancel')}</button>
            <button type="button" className="button" name="print-button" data-step={stepNumber} onClick={onPrint} disabled={isPrintButtonDisabled}>
              {t(stepNumber ? 'action.continue' : 'action.print')}
            </button>
          </div>
        </ModalWrapper>
      </div>
    </>
  );
};

PrintModal.propTypes = {
  isDisabled: PropTypes.bool,
  isOpen: PropTypes.bool,
  isApplyWatermarkDisabled: PropTypes.bool,
  disabledPrintRange: PropTypes.bool,
  printAnnotations: PropTypes.bool,
  activeDocumentViewerKey: PropTypes.number,
  currentPage: PropTypes.number,
  pageCount: PropTypes.number,
  layoutMode: PropTypes.string,
  printQuality: PropTypes.number,
  isGrayscale: PropTypes.bool,
  setIsGrayscale: PropTypes.func,
  includeAnnotations: PropTypes.bool,
  setIncludeAnnotations: PropTypes.func,
  includeComments: PropTypes.bool,
  setIncludeComments: PropTypes.func,
  isWatermarkModalVisible: PropTypes.bool,
  setIsWatermarkModalVisible: PropTypes.func,
  watermarkModalOptions: PropTypes.object,
  closePrintModal: PropTypes.func,
  createPagesAndPrint: PropTypes.func,
  count: PropTypes.number,
  printTotal: PropTypes.number,
  stepNumber: PropTypes.number,
  isPrinting: PropTypes.bool,
  isPrintButtonDisabled: PropTypes.bool,
};

export default PrintModal;
