import React, { useState, useEffect, useRef } from 'react';
import { useSelector, useDispatch, shallowEqual } from 'react-redux';

import actions from 'actions';
import selectors from 'selectors';
import DataElements from 'constants/dataElement';
import useCore from 'hooks/useCore';
import useFocusOnClose from 'hooks/useFocusOnClose';
import { printPages } from 'helpers/print';
import { createRasterizedPrintPages, createPrintNotesSummary } from 'helpers/rasterPrint';
import getRootNode from 'helpers/getRootNode';
import { runWithInstance } from 'core/documentViewers';
import PrintModal from './PrintModal';

const PrintModalContainer = () => {
  const { core } = useCore();
  const dispatch = useDispatch();
  const isDisabled = useSelector((state) => selectors.isElementDisabled(state, DataElements.PRINT_MODAL));
  const isOpen = useSelector((state) => selectors.isElementOpen(state, DataElements.PRINT_MODAL));
  const isApplyWatermarkDisabled = useSelector((state) => selectors.isElementDisabled(state, 'applyWatermark'));
  const activeDocumentViewerKey = useSelector(selectors.getActiveDocumentViewerKey);
  const currentPage = useSelector((state) => selectors.getCurrentPage(state, activeDocumentViewerKey));
  const printQuality = useSelector(selectors.getPrintQuality);
  const defaultPrintOptions = useSelector(selectors.getDefaultPrintOptions, shallowEqual);
  const sortStrategy = useSelector(selectors.getSortStrategy);
  const colorMap = useSelector(selectors.getColorMap, shallowEqual);
  const layoutMode = useSelector(selectors.getDisplayMode, shallowEqual);
  const printedNoteDateFormat = useSelector(selectors.getPrintedNoteDateFormat);
  const language = useSelector(selectors.getCurrentLanguage);
  const watermarkModalOptions = useSelector(selectors.getWatermarkModalOptions, shallowEqual);
  const timezone = useSelector(selectors.getTimezone);
  const printPageLimit = useSelector(selectors.getPrintPageLimit);
  const disabledPrintRange = useSelector(selectors.getDisabledPrintRange);
  const validatePrint = useSelector(selectors.getPrintValidation);
  const printAnnotations = useSelector(selectors.getFeatureFlags)?.printAnnotations !== false;
  const instanceId = useSelector(selectors.getInstanceId);

  const activeDocument = core.getDocument();
  const printJobRef = useRef(null);
  const printInProgressRef = useRef(false);
  const [waitingForAfterPrint, setWaitingForAfterPrint] = useState(false);
  const [count, setCount] = useState(-1);
  const [stepNumber, setStepNumber] = useState(0);
  const [isGrayscale, setIsGrayscale] = useState(false);
  const [isWatermarkModalVisible, setIsWatermarkModalVisible] = useState(false);
  const [includeAnnotations, setIncludeAnnotations] = useState(true);
  const [includeComments, setIncludeComments] = useState(false);
  const [maintainPageOrientation, setMaintainPageOrientation] = useState(false);
  const [pagesAreProcessing, setPagesAreProcessing] = useState(false);

  useEffect(() => {
    if (defaultPrintOptions) {
      setIncludeAnnotations((value) => defaultPrintOptions.includeAnnotations ?? value);
      setIncludeComments((value) => defaultPrintOptions.includeComments ?? value);
      setMaintainPageOrientation((value) => defaultPrintOptions.maintainPageOrientation ?? value);
    }
  }, [defaultPrintOptions]);

  const cancelPrintJob = () => {
    const job = printJobRef.current;
    printJobRef.current = null;
    job?.controller.abort();
  };

  useEffect(() => cancelPrintJob, []);

  useEffect(() => {
    const onAfterPrint = () => setWaitingForAfterPrint(false);
    window.addEventListener('afterprint', onAfterPrint);
    let printParent;
    try {
      if (window.parent !== window) {
        printParent = window.parent;
        printParent.addEventListener('afterprint', onAfterPrint);
      }
    } catch (error) {
      if (error.name !== 'SecurityError') {
        throw error;
      }
      printParent = undefined;
    }
    return () => {
      window.removeEventListener('afterprint', onAfterPrint);
      printParent?.removeEventListener('afterprint', onAfterPrint);
    };
  }, []);

  const resetPrintJob = () => {
    cancelPrintJob();
    setStepNumber(0);
    setCount(-1);
    setWaitingForAfterPrint(false);
  };

  useEffect(() => {
    if (printJobRef.current && printJobRef.current.document !== activeDocument) {
      resetPrintJob();
    }
  }, [activeDocument]);

  useEffect(() => {
    if (isOpen) {
      dispatch(actions.closeElements([
        DataElements.SIGNATURE_MODAL,
        DataElements.LOADING_MODAL,
        DataElements.PROGRESS_MODAL,
        DataElements.ERROR_MODAL,
      ]));
    } else {
      resetPrintJob();
    }
  }, [isOpen, dispatch]);

  const closePrintModal = () => {
    resetPrintJob();
    dispatch(actions.closeElement(DataElements.PRINT_MODAL));
  };
  const closePrintModalAfterPrint = useFocusOnClose(closePrintModal);

  const createPagesAndPrint = async (pagesToPrint) => {
    const document = core.getDocument();
    if (printInProgressRef.current || waitingForAfterPrint || !document || pagesToPrint.length === 0) {
      return;
    }

    printInProgressRef.current = true;
    setPagesAreProcessing(true);
    const job = printJobRef.current ?? {
      document, pages: pagesToPrint, offset: 0, controller: new AbortController(),
    };
    const { signal } = job.controller;
    printJobRef.current = job;
    const isCurrentJob = () => printJobRef.current === job && core.getDocument() === document && job.document === document;
    let printHost;
    let restoreWatermark;
    try {
      if (job.offset === 0 && validatePrint && !(await validatePrint())) {
        return;
      }
      if (!isCurrentJob()) {
        return;
      }
      const batch = job.pages.slice(job.offset, job.offset + (printPageLimit || job.pages.length));
      const isLastBatch = job.offset + batch.length === job.pages.length;
      const options = {
        includeAnnotations: printAnnotations && includeAnnotations,
        includeComments: false,
        maintainPageOrientation,
        printQuality,
        sortStrategy,
        colorMap,
        dateFormat: printedNoteDateFormat,
        language,
        timezone,
        isGrayscale,
        releaseCanvas: true,
        signal,
      };
      if (validatePrint) {
        printHost = window.parent;
        printHost.loadingForPrint = true;
      }
      setCount(job.offset);

      const watermark = await core.getWatermark(activeDocumentViewerKey);
      if (!isCurrentJob()) {
        return;
      }
      if (!watermark || Object.keys(watermark).length === 0) {
        restoreWatermark = () => {
          if (core.getDocument(activeDocumentViewerKey) === document) {
            return core.setWatermark(watermark, activeDocumentViewerKey);
          }
        };
        await core.setWatermark(watermarkModalOptions, activeDocumentViewerKey);
      }
      const pages = [];
      for (const pageNumber of batch) {
        if (!isCurrentJob()) {
          return;
        }
        const [page] = await Promise.all(createRasterizedPrintPages(core, [pageNumber], options, undefined, instanceId));
        if (!isCurrentJob()) {
          return;
        }
        pages.push(page);
        setCount(job.offset + pages.length);
      }
      if (isLastBatch && printAnnotations && includeComments) {
        const notes = runWithInstance(instanceId, () => createPrintNotesSummary(core, job.pages, options));
        if (notes) {
          pages.push(notes);
        }
      }
      if (!isLastBatch) {
        setWaitingForAfterPrint(true);
      }
      const root = getRootNode(instanceId);
      runWithInstance(instanceId, () => printPages(core, pages, root));

      if (isCurrentJob()) {
        job.offset += batch.length;
        if (isLastBatch) {
          closePrintModalAfterPrint();
        } else {
          setStepNumber((step) => step + 1);
        }
      }
    } catch (error) {
      setWaitingForAfterPrint(false);
      if (!signal.aborted) {
        console.error(error);
      }
    } finally {
      try {
        await restoreWatermark?.();
      } catch (error) {
        console.error(error);
      }
      if (printHost) {
        printHost.loadingForPrint = false;
      }
      if (job.offset === 0 && printJobRef.current === job) {
        printJobRef.current = null;
      }
      printInProgressRef.current = false;
      setCount(printJobRef.current?.offset ?? -1);
      setPagesAreProcessing(false);
    }
  };

  return (
    <PrintModal
      isDisabled={isDisabled}
      isOpen={isOpen}
      isApplyWatermarkDisabled={isApplyWatermarkDisabled}
      disabledPrintRange={disabledPrintRange}
      printAnnotations={printAnnotations}
      activeDocumentViewerKey={activeDocumentViewerKey}
      currentPage={currentPage}
      pageCount={isOpen && activeDocument ? core.getTotalPages(activeDocumentViewerKey) : 0}
      layoutMode={layoutMode}
      printQuality={printQuality}
      isGrayscale={isGrayscale}
      setIsGrayscale={setIsGrayscale}
      includeAnnotations={includeAnnotations}
      setIncludeAnnotations={setIncludeAnnotations}
      includeComments={includeComments}
      setIncludeComments={setIncludeComments}
      isWatermarkModalVisible={isWatermarkModalVisible}
      setIsWatermarkModalVisible={setIsWatermarkModalVisible}
      watermarkModalOptions={watermarkModalOptions}
      closePrintModal={closePrintModal}
      createPagesAndPrint={createPagesAndPrint}
      count={count}
      stepNumber={stepNumber}
      isPrinting={pagesAreProcessing || stepNumber > 0}
      isPrintButtonDisabled={pagesAreProcessing || waitingForAfterPrint}
      printTotal={printJobRef.current?.pages.length}
    />
  );
};

export default PrintModalContainer;
