import getCurrentT from 'helpers/getCurrentT';
import DOMPurify from 'dompurify';

import dayjs from 'dayjs';
import LocalizedFormat from 'dayjs/plugin/localizedFormat';

import core from 'core';
import { createInstanceScopedState } from 'core/documentViewers';

import { adjustListBoxForPrint } from './printHTMLToCanvasHelper';
import { mapAnnotationToKey, getDataWithKey } from 'constants/map';
import { getGrayscaleDarknessFactor } from './grayScaleHelper';
import { getCurrentViewRect, doesCurrentViewContainEntirePage } from './printCurrentViewHelper';
import { getSortStrategies } from 'constants/sortStrategies';
import { hideRequiredWidgetStyling, showRequiredWidgetStyling } from './widgetPrintHelpers';

// One print job per instance at a time; a sibling instance printing concurrently must not cancel or restyle this one.
const printJobState = createInstanceScopedState(() => ({ pendingCanvases: [], colorMap: undefined, printQuality: 1, grayscaleDarknessFactor: 1 }));

dayjs.extend(LocalizedFormat);

const calculatePageZoom = (core, pageNumber) => {
  let zoom = 1;

  // cap the size that we render the page at when printing
  const pageInfo = core.getDocument().getPageInfo(pageNumber);
  const pageSize = Math.sqrt(pageInfo.width * pageInfo.height);
  const pageSizeTarget = 2500;

  if (pageSize > pageSizeTarget) {
    zoom = pageSizeTarget / pageSize;
  }

  return zoom;
};

const getNote = (core, annotation, dateFormat, language, timezone, colorMap) => {
  const note = document.createElement('div');
  note.className = 'note';

  const noteRoot = document.createElement('div');
  noteRoot.className = 'note__root';

  const noteRootInfo = document.createElement('div');
  noteRootInfo.className = 'note__info--with-icon';

  const noteIcon = getNoteIcon(annotation, colorMap);

  noteRootInfo.appendChild(noteIcon);
  noteRootInfo.appendChild(getNoteInfo(core, annotation, dateFormat, language, timezone));
  noteRoot.appendChild(noteRootInfo);
  noteRoot.appendChild(getNoteContent(annotation));

  note.appendChild(noteRoot);
  annotation.getReplies().forEach((reply) => {
    const noteReply = document.createElement('div');
    noteReply.className = 'note__reply';
    noteReply.appendChild(getNoteInfo(core, reply, dateFormat, language, timezone));
    noteReply.appendChild(getNoteContent(reply));

    note.appendChild(noteReply);
  });

  return note;
};

const getNoteInfo = (core, annotation, dateFormat, language, timezone) => {
  let dateCreated;
  if (timezone) {
    const datetimeStr = annotation.DateCreated.toLocaleString('en-US', { timeZone: timezone });
    dateCreated = new Date(datetimeStr);
  } else {
    dateCreated = annotation.DateCreated;
  }
  const info = document.createElement('div');
  let date = dayjs(dateCreated).format(dateFormat);

  if (language) {
    date = dayjs(dateCreated).locale(language).format(dateFormat);
  }

  info.className = 'note__info';
  const t = getCurrentT();
  if (annotation.Subject === '' || annotation.Subject === null || annotation.Subject === undefined) {
    info.textContent = `
      ${t('option.printInfo.author')}: ${core.getDisplayAuthor(annotation['Author']) || ''}
      ${t('option.printInfo.date')}: ${date}
    `;
  } else {
    info.textContent = `
      ${t('option.printInfo.author')}: ${core.getDisplayAuthor(annotation['Author']) || ''}
      ${t('option.printInfo.subject')}: ${annotation.Subject}
      ${t('option.printInfo.date')}: ${date}
    `;
  }

  return info;
};

const getNoteContent = (annotation) => {
  const contentElement = document.createElement('div');
  const contentText = annotation.getContents();

  contentElement.className = 'note__content';
  if (contentText) {
    // ensure that new lines are preserved and rendered properly
    contentElement.style.whiteSpace = 'pre-wrap';
    contentElement.textContent = `${contentText}`;
  }
  return contentElement;
};

const getNoteIcon = (annotation, colorMap) => {
  const key = mapAnnotationToKey(annotation);
  const iconColor = colorMap[key] && colorMap[key].iconColor;
  const icon = getDataWithKey(key).icon;
  const isBase64 = icon && icon.trim().indexOf('data:') === 0;

  let noteIcon;
  if (isBase64) {
    noteIcon = document.createElement('img');
    noteIcon.src = icon;
  } else {
    let innerHTML;
    if (icon) {
      const isInlineSvg = icon.indexOf('<svg') === 0;
      /* eslint-disable global-require */
      // eslint-disable-next-line import/no-dynamic-require
      const iconResult = isInlineSvg ? icon : require(`../../assets/icons/${icon}.svg`);
      // esbuild ESM wraps CJS as { default: ... }, webpack returns the string directly
      innerHTML = (iconResult && typeof iconResult === 'object' && iconResult.default) ? iconResult.default : iconResult;
    } else {
      innerHTML = annotation.Subject;
    }

    const parser = new DOMParser();
    const parsedDoc = parser.parseFromString(innerHTML, 'text/html');
    const newEle = parsedDoc.body.childNodes;

    noteIcon = document.createElement('div');
    newEle.forEach((node) => {
      noteIcon.appendChild(node);
    });
  }

  noteIcon.className = 'note__icon';
  noteIcon.style.color = iconColor && annotation[iconColor].toHexString();
  return noteIcon;
};

export const creatingNotesPage = (core, annotations, pageNumber, dateFormat, language, timezone, colorMap) => new Promise((resolve) => {
  const container = document.createElement('div');
  container.className = 'page__container';

  const header = document.createElement('div');
  header.className = 'page__header';
  header.textContent = `${getCurrentT()('option.shared.page')} ${pageNumber}`;

  container.appendChild(header);
  annotations.forEach((annotation) => {
    const note = getNote(core, annotation, dateFormat, language, timezone, colorMap);

    container.appendChild(note);
  });

  resolve(container);
});

export const createPrintNotesSummary = (core, pages, { sortStrategy }) => {
  const pageNumbers = new Set(pages);
  const notes = core.getAnnotationsList().filter((annotation) => pageNumbers.has(annotation.PageNumber) &&
    annotation.Listable && !annotation.isReply() && !annotation.isGrouped() &&
    annotation.Printable && annotation.Icon === 'Comment' && !annotation.Hidden);
  if (!notes.length) {
    return null;
  }

  const t = getCurrentT();
  const container = document.createElement('div');
  container.className = 'page__container';
  const title = document.createElement('h1');
  const hostTitle = window.parent.document.title;
  const separator = hostTitle.lastIndexOf('|');
  title.textContent = separator < 0 ? hostTitle : hostTitle.slice(0, separator).trim();
  container.appendChild(title);

  const table = document.createElement('table');
  table.className = 'print__table';
  const header = document.createElement('tr');
  for (const label of ['option.shared.pageNumber', 'option.shared.notes']) {
    const heading = document.createElement('th');
    heading.scope = 'col';
    heading.textContent = t(label);
    header.appendChild(heading);
  }
  table.appendChild(header);
  const sanitizeNote = (note) => DOMPurify.sanitize(note.getContents(), { USE_PROFILES: { html: true }, RETURN_DOM_FRAGMENT: true });
  for (const annotation of getSortStrategies()[sortStrategy].getSortedNotes(notes)) {
    const row = document.createElement('tr');
    row.insertCell().textContent = annotation.PageNumber;
    const content = row.insertCell();
    content.appendChild(sanitizeNote(annotation));
    const replies = annotation.getReplies();
    if (replies.length) {
      const list = document.createElement('ul');
      for (const reply of replies) {
        const item = document.createElement('li');
        item.appendChild(sanitizeNote(reply));
        list.appendChild(item);
      }
      content.appendChild(list);
    }
    table.appendChild(row);
  }
  container.appendChild(table);
  return container;
};

const createWidgetContainer = (core, pageIndex) => {
  const { width, height } = core.getPageInfo(pageIndex + 1);
  const widgetContainer = document.createElement('div');

  widgetContainer.id = 'printWidgetContainer';
  widgetContainer.style.width = width;
  widgetContainer.style.height = height;
  widgetContainer.style.position = 'relative';
  widgetContainer.style.top = '-10000px';

  return widgetContainer;
};

export const getPrintableAnnotationNotes = (core, pageNumber) => core
  .getAnnotationsList()
  .filter(
    (annotation) => annotation.Listable &&
      annotation.PageNumber === pageNumber &&
      !annotation.isReply() &&
      !annotation.isGrouped() &&
      annotation.Printable,
  );

export const cancelPrint = () => {
  core.getDocumentViewers().forEach((documentViewer) => {
    const doc = documentViewer.getDocument();
    printJobState.get().pendingCanvases.forEach((id) => doc.cancelLoadCanvas(id));
  });
};

const drawAnnotationsOnCanvas = async (core, canvas, pageNumber, isGrayscale) => {
  if (isGrayscale) {
    const ctx = canvas.getContext('2d');
    ctx.filter = 'grayscale(1)';
  }

  const widgetAnnotations = core
    .getAnnotationsList()
    .filter((annotation) => annotation.PageNumber === pageNumber && annotation instanceof window.Core.Annotations.WidgetAnnotation);

  const hasWidgetAnnotations = widgetAnnotations.length > 0;
  if (!hasWidgetAnnotations) {
    return core.drawAnnotations(pageNumber, canvas);
  }

  const widgetContainer = createWidgetContainer(core, pageNumber - 1);
  const requiredWidgets = hideRequiredWidgetStyling(widgetAnnotations);
  await core.drawAnnotations(pageNumber, canvas, true, widgetContainer);
  adjustListBoxForPrint(widgetContainer);
  document.body.appendChild(widgetContainer);

  const { default: html2canvas } = await import(/* webpackChunkName: 'html2canvas' */ '@pdftron/html2canvas');

  await html2canvas(widgetContainer, {
    canvas,
    backgroundColor: null,
    scale: 1,
    logging: false
  });

  showRequiredWidgetStyling(requiredWidgets);
  document.body.removeChild(widgetContainer);
};

const getDocumentRotation = (core, pageIndex) => {
  const pageNumber = pageIndex + 1;
  const completeRotation = core.getCompleteRotation(pageNumber);
  const viewerRotation = core.getRotation(pageNumber);

  return (completeRotation - viewerRotation + 4) % 4;
};

const positionCanvas = (core, canvas, pageIndex) => {
  const { width, height } = core.getPageInfo(pageIndex + 1);
  const documentRotation = getDocumentRotation(core, pageIndex);
  const ctx = canvas.getContext('2d');

  const printRotation = (4 - documentRotation) % 4;
  // To check if automatic print rotation will be applied
  const isAutoRotated = ((printRotation % 2 === 0 && width > height) || (printRotation % 2 === 1 && height > width));

  // If this is pdf js and auto rotated, apply different transform
  if (window.Core.isPdfjs && isAutoRotated) {
    switch (documentRotation) {
      case 0:
        ctx.translate(height, 0);
        ctx.rotate((90 * Math.PI) / 180);
        break;
      case 1:
      case 3:
        ctx.translate(0, height);
        ctx.rotate((270 * Math.PI) / 180);
        break;
      case 2:
        ctx.translate(height, 0);
        ctx.rotate((-270 * Math.PI) / 180);
        break;
    }
  } else if (!window.Core.isPdfjs) {
    switch (documentRotation) {
      case 1:
        ctx.translate(width, 0);
        break;
      case 2:
        ctx.translate(width, height);
        break;
      case 3:
        ctx.translate(0, height);
        break;
    }
    ctx.rotate((documentRotation * 90 * Math.PI) / 180);
  }
};

const getPrintRotation = (core, pageIndex, maintainPageOrientation) => {
  if (!maintainPageOrientation) {
    const { width, height } = core.getPageInfo(pageIndex + 1);
    const documentRotation = getDocumentRotation(core, pageIndex);
    let printRotation = (4 - documentRotation) % 4;

    // automatically rotate pages so that they fill up as much of the printed page as possible
    if (printRotation % 2 === 0 && width > height) {
      printRotation++;
    } else if (printRotation % 2 === 1 && height > width) {
      printRotation = 0;
    }
    return printRotation;
  }

  return core.getRotation(pageIndex + 1);
};

const creatingImage = (core, pageNumber, pageOptions, printJob) => new Promise((resolve, reject) => {
  const { includeAnnotations, maintainPageOrientation, isCurrentView, createCanvases = false, isGrayscale = false } = pageOptions;
  const { signal } = pageOptions;
  if (signal?.aborted) {
    resolve(null);
    return;
  }
  const doc = core.getDocument();
  const pageIndex = pageNumber - 1;
  const printRotation = getPrintRotation(core, pageIndex, maintainPageOrientation);
  const removePendingCanvas = () => {
    printJob.pendingCanvases = printJob.pendingCanvases.filter((pendingCanvas) => pendingCanvas !== id);
  };
  const cancelCanvasLoad = () => {
    removePendingCanvas();
    try {
      doc.cancelLoadCanvas(id);
    } catch (error) {
      console.warn('Unable to cancel print canvas', error);
    } finally {
      resolve(null);
    }
  };
  const onCanvasLoaded = async (canvas) => {
    signal?.removeEventListener('abort', cancelCanvasLoad);
    removePendingCanvas();
    if (signal?.aborted) {
      doc.unloadCanvasResources(id);
      resolve(null);
      return;
    }
    positionCanvas(core, canvas, pageIndex);
    let printableAnnotInfo = [];
    if (!includeAnnotations) {
      // according to Adobe, even if we exclude annotations, it will still draw widget annotations
      const annotatationsToPrint = core.getAnnotationsList().filter((annotation) => {
        return annotation.PageNumber === pageNumber && !(annotation instanceof window.Core.Annotations.WidgetAnnotation);
      });
      // store the previous Printable value so that we can set it back later
      printableAnnotInfo = annotatationsToPrint.map((annotation) => ({
        annotation, printable: annotation.Printable
      }));
      // set annotations to false so that it won't show up in the printed page
      annotatationsToPrint.forEach((annotation) => {
        annotation.Printable = false;
      });
    }

    const { grayscaleDarknessFactor } = printJob;

    if (isGrayscale && grayscaleDarknessFactor >= 1) {
      const ctx = canvas.getContext('2d');
      // Get the old transform before reset because the annotation canvas will need it
      const oldTransform = ctx.getTransform();
      // Reset underlying transforms. This seems only for DWG (WVS) but could happen elsewhere.
      ctx.resetTransform();
      ctx.globalCompositeOperation = 'color';
      ctx.fillStyle = 'white';
      ctx.globalAlpha = 1;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = 'source-over';
      ctx.setTransform(oldTransform);
    } else if (isGrayscale) {
      const ctx = canvas.getContext('2d');
      ctx.globalCompositeOperation = 'source-over';
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const { data } = imageData;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] === 255 && data[i + 1] === 255 && data[i + 2] === 255) {
          continue;
        }
        data[i] = data[i + 1] = data[i + 2] = ((data[i] + data[i + 1] + data[i + 2]) / 3) * grayscaleDarknessFactor;
      }
      ctx.putImageData(imageData, 0, 0);
    }

    const alwaysPrintAnnotationsInColor = core.getDocumentViewer().isAlwaysPrintAnnotationsInColorEnabled();
    const drawAnnotationsInGrayscale = isGrayscale && !alwaysPrintAnnotationsInColor;
    let imageData;
    try {
      await drawAnnotationsOnCanvas(core, canvas, pageNumber, drawAnnotationsInGrayscale);
      imageData = canvas.toDataURL();
    } catch (error) {
      reject(error);
      return;
    } finally {
      printableAnnotInfo.forEach(({ annotation, printable }) => {
        annotation.Printable = printable;
      });
      if (pageOptions.releaseCanvas) {
        doc.unloadCanvasResources(id);
      }
    }

    if (signal?.aborted) {
      resolve(null);
      return;
    }

    if (createCanvases) {
      resolve(imageData);
      return;
    }

    const img = document.createElement('img');
    const cancelImageLoad = () => {
      img.onload = null;
      img.onerror = null;
      resolve(null);
    };
    signal?.addEventListener('abort', cancelImageLoad, { once: true });
    img.onload = () => {
      signal?.removeEventListener('abort', cancelImageLoad);
      resolve(img);
    };
    img.onerror = () => {
      signal?.removeEventListener('abort', cancelImageLoad);
      reject(new Error('Could not render the print image'));
    };
    img.src = imageData;
  };

  let zoom = 1;
  let renderRect;
  if (isCurrentView) {
    zoom = core.getZoom();
    renderRect = getCurrentViewRect(core, pageNumber);

    const pageDimensions = core.getDocument().getPageInfo(pageNumber);
    if (doesCurrentViewContainEntirePage(renderRect, pageDimensions)) {
      renderRect = undefined;
    }
  }

  if (!renderRect) {
    zoom = calculatePageZoom(core, pageNumber);
  }

  const id = doc.loadCanvas({
    pageNumber,
    zoom,
    pageRotation: printRotation,
    drawComplete: onCanvasLoaded,
    multiplier: printJob.printQuality,
    'print': true,
    renderRect
  });

  printJob.pendingCanvases.push(id);
  signal?.addEventListener('abort', cancelCanvasLoad, { once: true });
});

// Pass `instanceId` when calling after an await, where the ambient instance may have changed.
export const createRasterizedPrintPages = (core, pagesToPrint, printOptions, onProgress, instanceId) => {
  const createdPages = [];
  const printJob = printJobState.get(instanceId);
  printJob.pendingCanvases = [];
  printJob.printQuality = printOptions?.printQuality;
  printJob.colorMap = printOptions?.colorMap;
  printJob.grayscaleDarknessFactor = getGrayscaleDarknessFactor(instanceId);

  pagesToPrint.forEach((pageNumber) => {
    createdPages.push(creatingImage(core, pageNumber, {
      includeAnnotations: printOptions?.includeAnnotations,
      maintainPageOrientation: printOptions?.maintainPageOrientation,
      isCurrentView: printOptions?.isPrintCurrentView || printOptions?.isCurrentView,
      createCanvases: printOptions?.createCanvases,
      isGrayscale: printOptions?.isGrayscale,
      releaseCanvas: printOptions?.releaseCanvas,
      signal: printOptions?.signal,
    }, printJob));

    if (onProgress) {
      createdPages[createdPages.length - 1].then((htmlElement) => {
        onProgress(pageNumber, htmlElement);
      });
    }

    const printableAnnotationNotes = getPrintableAnnotationNotes(core, pageNumber);
    if (printOptions?.includeComments && printableAnnotationNotes) {
      const sortedNotes = getSortStrategies()[printOptions?.sortStrategy].getSortedNotes(printableAnnotationNotes);
      if (sortedNotes.length) {
        createdPages.push(creatingNotesPage(core, sortedNotes, pageNumber, printOptions?.dateFormat, printOptions?.language, printOptions?.timezone, printJob.colorMap));
      }
      if (onProgress) {
        createdPages[createdPages.length - 1].then((htmlElement) => {
          onProgress(pageNumber, htmlElement);
        });
      }
    }
  });

  return createdPages;
};