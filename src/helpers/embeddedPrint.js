import getRootNode from './getRootNode';
import { isIOS, isSafari } from 'helpers/device';
import { workerTypes } from 'constants/types';
import {
  prepareAnnotations,
  applyWatermark,
  getPageArray,
  createCleanDocumentCopy,
  processStandardDocument,
  processColorAnnotations,
  createLayerDocument,
} from './embeddedPrintHelper';

const hasGroupedAnnotationRepliesInXFDF = (xfdfString = '') => {
  return /\binreplyto\s*=\s*['"][^'"]+['"]/i.test(xfdfString);
};

/**
 * Handle different process of embedded print for iOS Safari
 * @returns {boolean} true if the current browser is iOS Safari
 * @ignore
 */
export const iosWindowOpen = () => {
  return (isIOS && isSafari) ? window.open() : null;
};

/**
 * Helper function to check if embedded print is supported
 * @param {object} core - core object
 * @param {boolean} isEmbedPrintSupported a check if useEmbeddedPrint is toggled and not an Android device
 * @returns {boolean} true if embedded print is supported
 * @ignore
 */
export const canEmbedPrint = (core, isEmbedPrintSupported) => {
  const supportedFileTypes = [
    workerTypes.PDF,
  ];
  const embeddedFileTypeSupport = supportedFileTypes.includes(core.getDocument().getType());
  return isEmbedPrintSupported && embeddedFileTypeSupport;
};

/**
 * Print API has optional parameters that are not supported in embedded printing,
 * if passed we console.warn the user
 * @param {object} options - options object passed to the print API
 * @ignore
 */
export const embeddedPrintNoneSupportedOptions = (options) => {
  const unsupportedOptions = {
    maintainPageOrientation: 'Embedded Printing does not support maintaining page orientation.',
    onProgress: 'Embedded Printing does not support a callback function for printing',
  };
  Object.entries(unsupportedOptions).forEach(([key, message]) => {
    if (options[key]) {
      console.warn(message);
    }
  });
};

/**
 * Creates an embedded PDF document for printing with the specified pages and options.
 * @param {object} core Core object
 * @param {object} options print options
 * @param {window.Core.Document} document document to print
 * @param {window.Core.AnnotationManager} annotationManager annotation manager object
 * @returns {window.Core.Document} pdf
 * @ignore
 */
export const processEmbeddedPrintOptions = async (core, options, document, annotationManager) => {
  const {
    includeAnnotations,
    includeComments,
    isCurrentView,
    isGrayscale = false,
    watermarkModalOptions,
    pagesToPrint,
    isAlwaysPrintAnnotationsInColorEnabled,
  } = options;
  const pagesToPrintArray = pagesToPrint ?? getPageArray(document.getPageCount());
  const printingOptions = {
    includeAnnotations,
    includeComments,
    isCurrentView,
    isGrayscale,
    isAlwaysPrintAnnotationsInColorEnabled
  };
  try {
    const pdf = await createEmbeddedPrintPages(
      core,
      document,
      annotationManager,
      pagesToPrintArray,
      printingOptions,
      watermarkModalOptions
    );
    return pdf;
  } catch (error) {
    console.error('Error processing embedded print options:', error);
    throw error;
  }
};

/**
 * Creates am embedded PDF document for printing with the specified pages and options.
 * @param {object} core Core object
 * @param {window.Core.Document} document document to print
 * @param {window.Core.AnnotationManager} annotationManager Manage document annotations
 * @param {number[]} pagesToPrint array of page numbers to print
 * @param {object} printingOptions object with printing options
 * @param {object} watermarkModalOptions object with watermark options
 * @returns {Promise<window.Core.Document>} pdf
 * @ignore
 */
export const createEmbeddedPrintPages = async (
  core,
  document,
  annotationManager,
  pagesToPrint,
  printingOptions,
  watermarkModalOptions
) => {
  try {
    const { isAlwaysPrintAnnotationsInColorEnabled } = printingOptions;
    const isClientSideDocument = !document.isWebViewerServerDocument();

    const cleanDocument = await createCleanDocumentCopy(document);
    const processedBaseDoc = isClientSideDocument
      ? await createLayerDocument(document, cleanDocument, pagesToPrint)
      : cleanDocument;

    const watermarkedDocument = await applyWatermark(processedBaseDoc, watermarkModalOptions);
    const xfdfString = await prepareAnnotations(annotationManager, pagesToPrint, printingOptions);
    const printProcessingOptions = {
      ...printingOptions,
      preserveGroupedAnnotationReplies:
        !!printingOptions.includeAnnotations && hasGroupedAnnotationRepliesInXFDF(xfdfString),
    };
    return isAlwaysPrintAnnotationsInColorEnabled
      ? await processColorAnnotations(core, document, watermarkedDocument, xfdfString, printProcessingOptions, pagesToPrint)
      : await processStandardDocument(core, document, watermarkedDocument, xfdfString, printProcessingOptions, pagesToPrint);
  } catch (error) {
    console.error('Error creating embedded print pages:', error);
    throw error;
  }
};

/**
 * Retrieves file data from the document and sends it to a print handler
 * @param {window.Core.Document} pdfDocument document to print
 * @param {Document|ShadowRoot} [root] Viewer root containing the print iframe
 * @param {AbortSignal} [signal] Cancels sending a pending job to the browser
 * @returns {Promise<void>} Promise that resolves when the print job is complete
 * @ignore
 */
export const printEmbeddedPDF = async (pdfDocument, root = getRootNode(), signal) => {
  if (signal?.aborted) {
    return;
  }
  const windowRef = iosWindowOpen();
  const closePrintWindow = () => windowRef?.close();
  signal?.addEventListener('abort', closePrintWindow, { once: true });
  try {
    const data = await pdfDocument.getFileData({ printDocument: true });
    if (!signal?.aborted) {
      await printDocumentArrayBuffer(new Uint8Array(data), windowRef, root, signal);
    }
  } catch (error) {
    closePrintWindow();
    throw error;
  } finally {
    signal?.removeEventListener('abort', closePrintWindow);
  }
};

const printDocumentArrayBuffer = (arrayBuffer, windowRef, root, signal) => new Promise((resolve, reject) => {
  const printHandler = root.getElementById('print-handler');
  const url = URL.createObjectURL(new Blob([arrayBuffer], { type: 'application/pdf' }));
  let printTimer;
  const cleanup = () => {
    clearTimeout(printTimer);
    printHandler.removeEventListener('load', print);
    signal?.removeEventListener('abort', cancel);
    URL.revokeObjectURL(url);
  };
  const cancel = () => {
    cleanup();
    resolve();
  };
  const print = () => {
    signal?.removeEventListener('abort', cancel);
    try {
      (windowRef || printHandler.contentWindow).print();
      resolve();
    } catch (error) {
      reject(error);
    } finally {
      cleanup();
    }
  };
  signal?.addEventListener('abort', cancel, { once: true });
  if (windowRef) {
    windowRef.location.href = url;
    printTimer = setTimeout(print, 100);
  } else {
    printHandler.addEventListener('load', print, { once: true });
    printHandler.src = url;
  }
});
