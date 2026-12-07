import { createRasterizedPrintPages, createPrintNotesSummary, cancelPrint } from './rasterPrint';
import { registerInstance, resetInstances, runWithInstance, setCurrentInstanceId, setDocumentViewer } from 'core/documentViewers';

const createPrintingViewer = (canvasId) => {
  const document = {
    loadCanvas: jest.fn(() => canvasId),
    cancelLoadCanvas: jest.fn(),
    getPageInfo: () => ({ width: 100, height: 100 }),
  };
  const core = {
    getDocument: () => document,
    getCompleteRotation: () => 0,
    getRotation: () => 0,
    getPageInfo: () => ({ width: 100, height: 100 }),
    getAnnotationsList: () => [],
    getDocumentViewer: () => ({ isAlwaysPrintAnnotationsInColorEnabled: () => false }),
    drawAnnotations: jest.fn(() => Promise.resolve()),
  };
  return { document, core, documentViewer: { getDocument: () => document } };
};

describe('raster print with two WebViewer instances', () => {
  beforeEach(() => {
    registerInstance(1);
    registerInstance(2);
  });

  afterEach(() => {
    resetInstances();
  });

  it('should cancel only the pending pages of the instance that cancels the print', () => {
    const first = createPrintingViewer('first-canvas');
    const second = createPrintingViewer('second-canvas');
    setDocumentViewer(1, first.documentViewer, 1);
    setDocumentViewer(1, second.documentViewer, 2);

    runWithInstance(1, () => createRasterizedPrintPages(first.core, [1], {}));
    runWithInstance(2, () => createRasterizedPrintPages(second.core, [1], {}));
    runWithInstance(1, cancelPrint);

    expect(first.document.cancelLoadCanvas).toHaveBeenCalledWith('first-canvas');
    expect(first.document.cancelLoadCanvas).not.toHaveBeenCalledWith('second-canvas');
    expect(second.document.cancelLoadCanvas).not.toHaveBeenCalled();
  });

  it('should track the print job in the instance it was started for when another instance is current', () => {
    const first = createPrintingViewer('first-canvas');
    const second = createPrintingViewer('second-canvas');
    setDocumentViewer(1, first.documentViewer, 1);
    setDocumentViewer(1, second.documentViewer, 2);

    setCurrentInstanceId(2);
    createRasterizedPrintPages(first.core, [1], {}, undefined, 1);
    runWithInstance(2, cancelPrint);
    expect(first.document.cancelLoadCanvas).not.toHaveBeenCalled();

    runWithInstance(1, cancelPrint);
    expect(first.document.cancelLoadCanvas).toHaveBeenCalledWith('first-canvas');
  });

  it('cancels the pending canvas for a dialog job and settles its page promise', async () => {
    const first = createPrintingViewer('first-canvas');
    const second = createPrintingViewer('second-canvas');
    const controller = new AbortController();
    const [page] = createRasterizedPrintPages(first.core, [1], { signal: controller.signal }, undefined, 1);
    createRasterizedPrintPages(second.core, [1], {}, undefined, 2);

    controller.abort();

    await expect(page).resolves.toBeNull();
    expect(first.document.cancelLoadCanvas).toHaveBeenCalledWith('first-canvas');
    expect(second.document.cancelLoadCanvas).not.toHaveBeenCalled();
  });

  it('should stop tracking a finished page only in the instance that printed it', async () => {
    const first = createPrintingViewer('first-canvas');
    const second = createPrintingViewer('second-canvas');
    setDocumentViewer(1, first.documentViewer, 1);
    setDocumentViewer(1, second.documentViewer, 2);

    const [firstPage] = createRasterizedPrintPages(first.core, [1], { includeAnnotations: false, createCanvases: true }, undefined, 1);
    createRasterizedPrintPages(second.core, [1], {}, undefined, 2);
    setCurrentInstanceId(2);
    const canvas = document.createElement('canvas');
    canvas.toDataURL = () => 'data:image/png;base64,';
    first.document.loadCanvas.mock.calls[0][0].drawComplete(canvas);
    await firstPage;
    runWithInstance(1, cancelPrint);
    runWithInstance(2, cancelPrint);

    expect(first.document.cancelLoadCanvas).not.toHaveBeenCalled();
    expect(second.document.cancelLoadCanvas).toHaveBeenCalledWith('second-canvas');
  });
});

it('renders printed comments with the deployed table and reply list markup', () => {
  const comment = {
    PageNumber: 2,
    Listable: true,
    Printable: true,
    Icon: 'Comment',
    isReply: () => false,
    isGrouped: () => false,
    getContents: () => '<b>Comment</b>',
    getReplies: () => [{ getContents: () => '<i>Reply</i>' }],
  };
  const core = { getAnnotationsList: () => [comment] };
  const summary = createPrintNotesSummary(core, [2], { sortStrategy: 'position' });
  const cells = summary.querySelectorAll('.print__table td');

  expect(cells[0].textContent).toBe('2');
  expect(cells[1].querySelector('b').textContent).toBe('Comment');
  expect(cells[1].querySelector('ul li i').textContent).toBe('Reply');
  expect(createPrintNotesSummary(core, [1], { sortStrategy: 'position' })).toBeNull();
});
