import type { SlideElement } from '@shared/deck.js';
import { applyListStyleToHtml } from '@shared/paragraphs.js';
import { elementFollowsLayout, layoutGeometryFor, realignElementToLayout } from '@shared/layoutMasters.js';
import { EditorCanvas } from './canvas.js';
import { setCircularMask } from '@shared/mediaMask.js';
import { mediaNaturalSize } from './mediaNatural.js';
import { Inspector } from './inspector.js';
import { SlideRail } from './slideRail.js';
import {
  EditorStore,
  copySelectionToClipboard,
  copySlidesToClipboard,
  cutSelectionToClipboard,
  pasteImageFilesFromClipboard,
  pasteFromClipboard,
  inAppClipboardToken,
  isInAppClipboardToken,
  pasteInAppClipboard,
} from './store.js';
import {
  setWholeTextFormat,
  wholeTextFormatState,
  type TextFormat,
} from './textFormatting.js';
import { showPasteThemeDialog } from './pasteThemeDialog.js';
import { copyableSvg, copyImageSlide, imageHasDeckOnlyEdits, SVG_MIME } from '@shared/copyImage.js';
import { CLIPBOARD_SVG_NAME, clipboardSvgDocument } from '@shared/clipboardImages.js';
import {
  copyableVideo,
  videoHasDeckOnlyEdits,
  type CopyVideoRequest,
  type CopyVideoResult,
} from '@shared/copyVideo.js';

/**
 * Shell-independent wiring shared by the Electron editor and the browser
 * collab client: the canvas↔inspector callback lattice, the keyboard map,
 * clipboard actions, and the canvas context menu. Anything only one shell can
 * do (ffmpeg trim, presenting, agent workflows) arrives as an optional dep and
 * simply doesn't exist in shells that can't provide it.
 */

type VideoElement = Extract<SlideElement, { type: 'video' }>;
type ImageElement = Extract<SlideElement, { type: 'image' }>;

export interface ShellDeps {
  store: EditorStore;
  canvas: EditorCanvas;
  rail: SlideRail;
  save: () => Promise<void>;
  setStatusMessage: (text: string) => void;
  /** Delayed shared activity chrome for work that may cross the 500 ms mark. */
  runOperation?: <T>(message: string, action: () => Promise<T>) => Promise<T>;
  /** The stylesheet currently resolving semantic theme roles. */
  currentThemeCss?: () => string;
  /** Desktop only: open the destructive ffmpeg trim/crop window. */
  openTrim?: (element: VideoElement) => void;
  /** Desktop only: open the destructive raster paint window. */
  openRaster?: (element: ImageElement) => void;
  /**
   * Undo/redo overrides. The Electron shell uses the store's snapshot stacks;
   * the collab shell substitutes op-based selective undo, because restoring a
   * whole-deck snapshot would also revert other people's concurrent edits.
   */
  undo?: () => void;
  redo?: () => void;
  /** Cmd/Ctrl+F: open the find bar. */
  openFind?: () => void;
  /** Show or hide the slide list or the sidebar (⌥⌘1, ⌥⌘2); see panelToggles.ts. */
  togglePanel?: (panel: 'rail' | 'side') => void;
}

export function wireCanvasInspector(
  canvas: EditorCanvas,
  inspector: Inspector,
  openTrim?: (element: VideoElement) => void,
  openRaster?: (element: ImageElement) => void,
): void {
  if (openTrim) {
    canvas.onTrimRequest = openTrim;
    inspector.onTrimRequest = openTrim;
  }
  if (openRaster) inspector.onRasterRequest = openRaster;
  inspector.onTogglePlay = (id) => canvas.toggleVideo(id);
  inspector.onToggleWebLive = (id) => canvas.toggleWebLive(id);
  inspector.isWebLive = (id) => canvas.isWebLive(id);
  canvas.onWebLiveChange = () => inspector.render();
  inspector.onEditText = (id) => canvas.beginTextEdit(id);
  inspector.editingText = () => canvas.isEditing();
  const targetsTableCells = () => Boolean(canvas.tableSelectionInfo())
    && !canvas.hasExpandedTextSelection();
  inspector.textStyleTargetsSelection = () => canvas.hasExpandedTextSelection()
    || Boolean(canvas.tableSelectionInfo());
  inspector.onApplyTextSelectionWeight = (weight) =>
    targetsTableCells()
      ? canvas.applyTableCellTextStyle('fontWeight', String(weight))
      : canvas.applyTextSelectionWeight(weight);
  inspector.onToggleTextSelectionFormat = (format) =>
    targetsTableCells()
      ? canvas.toggleTableCellTextFormat(format)
      : canvas.toggleTextSelectionFormat(format);
  inspector.textSelectionFormatState = (format) =>
    targetsTableCells()
      ? canvas.tableCellTextFormatState(format)
      : canvas.textSelectionFormatState(format);
  inspector.onApplyTextSelectionFontFamily = (value) =>
    targetsTableCells()
      ? canvas.applyTableCellTextStyle('fontFamily', value || null)
      : canvas.applyTextSelectionFontFamily(value);
  inspector.onApplyTextSelectionFontSize = (value) =>
    targetsTableCells()
      ? canvas.applyTableCellTextStyle(
        'fontSize', `${Math.round(Math.max(6, Math.min(400, value)) * 10) / 10}px`,
      )
      : canvas.applyTextSelectionFontSize(value);
  inspector.onApplyTextSelectionParagraphSpacing = (value) =>
    canvas.applyTextSelectionParagraphSpacing(value);
  inspector.textSelectionParagraphSpacing = () => canvas.textSelectionParagraphSpacing();
  inspector.onApplyTextSelectionColor = (value) => {
    if (targetsTableCells()) {
      canvas.applyTableCellColor('color', value);
      return true;
    }
    if (canvas.applyTextSelectionColor(value)) return true;
    return false;
  };
  // Alignment belongs to a cell, never to the words highlighted in it. Left
  // to the text selection, which declines inside a table, it fell through to
  // aligning the whole table.
  inspector.onApplyTextSelectionAlignment = (value) =>
    canvas.tableSelectionInfo()
      ? canvas.applyTableCellTextStyle('textAlign', value)
      : canvas.applyTextSelectionAlignment(value);
  inspector.onApplyTextSelectionListStyle = (style) =>
    canvas.applyTextSelectionListStyle(style);
  inspector.textSelectionListStyle = () => canvas.textSelectionListStyle();
  inspector.onApplyTextSelectionMarkerColor = (value) =>
    canvas.applyTextSelectionMarkerColor(value);
  inspector.textSelectionMarkerColor = () => canvas.textSelectionMarkerColor();
  inspector.tableSelection = () => canvas.tableSelectionInfo();
  inspector.tableBorderSettings = () => canvas.tableBorderSettings();
  inspector.onSetTableBorderColor = (color) =>
    canvas.setTableBorderSettings(color, canvas.tableBorderSettings().width);
  inspector.onSetTableBorderWidth = (width) =>
    canvas.setTableBorderSettings(canvas.tableBorderSettings().color, width);
  inspector.onApplyTableBorderPreset = (preset) => canvas.applyTableBorderPreset(preset);
  inspector.onSetTableBorderDrawing = (active, erasing) => canvas.setTableBorderDrawing(active, erasing);
  inspector.onApplyTableCellColor = (property, value) => canvas.applyTableCellColor(property, value);
  inspector.onApplyTableCellTextStyle = (property, value) =>
    canvas.applyTableCellTextStyle(property, value);
  inspector.onInsertTableColumn = (after) => canvas.insertTableColumn(after);
  inspector.onDeleteTableColumn = () => canvas.deleteTableColumn();
  inspector.textComputedTypography = (elementId) => canvas.textComputedTypography(elementId);
  inspector.onToggleMask = (id) => canvas.toggleMaskMode(id);
  inspector.maskingElement = () => canvas.maskingElement();
  inspector.onSeekPreview = (id, t) => canvas.seekVideo(id, t);
  inspector.videoDuration = (id) => canvas.videoDuration(id);
  canvas.onMaskModeChange = () => inspector.render();
  canvas.onTextEditModeChange = () => inspector.render();
  canvas.onTextFormatStateChange = () => inspector.render();
  canvas.onTableSelectionChange = () => inspector.render();
  canvas.onTableBorderPaintModeChange = () => inspector.render();
}

export interface ClipboardActions {
  copyToClipboard: (verb: 'Copied' | 'Cut') => Promise<'elements' | 'slides' | null>;
  cutToClipboard: () => Promise<void>;
  pasteClipboard: () => Promise<void>;
  pasteClipboardData?: (html: string, text: string) => Promise<void>;
  pasteClipboardFiles?: (files: File[]) => Promise<void>;
  /** Paste the in-window copy when the native paste event holds nothing of ours. */
  pasteInAppClipboard?: () => Promise<void>;
  /** A picture of the selection on the OS clipboard, for other apps; absent where it cannot be written. */
  copyAsImage?: () => Promise<void>;
  /** Present where the client can put an SVG file on the clipboard by itself. */
  copyAsSvg?: () => Promise<void>;
  /** The selected video's file on the OS clipboard, for other apps; desktop only. */
  copyAsVideo?: () => Promise<void>;
  /** The selected video's file as a download: the browser's stand-in for `copyAsVideo`. */
  downloadVideo?: () => Promise<void>;
  /** Dragging the selected video's file out of a browser page; absent on the desktop. */
  videoDrag?: {
    /** Get ready for a drag that may follow: a drag cannot wait for anything. */
    prepare: () => void;
    /** Fill a drag that has just started. */
    fill: (transfer: DataTransfer) => void;
    /** What to say when the row is clicked instead of dragged. */
    explain: () => void;
  };
}

/**
 * Copy targets whatever the user has selected: canvas elements when any are
 * selected, otherwise the slides picked in the rail.
 */
export function createClipboardActions(deps: ShellDeps): ClipboardActions {
  const { store, rail, setStatusMessage } = deps;

  const copyToClipboard = async (verb: 'Copied' | 'Cut') => {
    if (store.get().selection.size > 0) {
      const n = await copySelectionToClipboard(store);
      if (n) setStatusMessage(`${verb} ${n} element${n > 1 ? 's' : ''}.`);
      return n ? ('elements' as const) : null;
    }
    const n = await copySlidesToClipboard(store, deps.currentThemeCss?.());
    if (n) setStatusMessage(`${verb} ${n} slide${n > 1 ? 's' : ''}.`);
    return n ? ('slides' as const) : null;
  };

  const cutToClipboard = async () => {
    const copied = await copyToClipboard('Cut');
    if (copied === 'elements') store.deleteSelection();
    else if (copied === 'slides') rail.deleteSlide();
  };

  const pasteAndReport = async (paste: () => ReturnType<typeof pasteFromClipboard>) => {
    const pasted = deps.runOperation
      ? await deps.runOperation('Pasting clipboard content', paste)
      : await paste();
    if (pasted) {
      const noun = pasted.kind === 'slides' ? 'slide' : 'element';
      setStatusMessage(`Pasted ${pasted.count} ${noun}${pasted.count > 1 ? 's' : ''}.`);
    }
  };
  const pasteOptions = () => ({
    destinationThemeCss: deps.currentThemeCss?.(),
    chooseSlideTheme: ({ count }: { count: number }) => showPasteThemeDialog(count),
  });
  const pasteClipboard = () => pasteAndReport(() => pasteFromClipboard(store, undefined, pasteOptions()));
  const pasteInApp = () => pasteAndReport(() => pasteInAppClipboard(store, pasteOptions()));
  const pasteClipboardData = (html: string, text: string) =>
    pasteAndReport(() => pasteFromClipboard(store, { kind: 'external-html', html, text }));

  const pasteClipboardFiles = async (files: File[]) => {
    const paste = () => pasteImageFilesFromClipboard(store, files);
    const pasted = deps.runOperation
      ? await deps.runOperation('Uploading clipboard image', paste)
      : await paste();
    if (pasted) setStatusMessage('Pasted 1 element.');
  };

  const writeImage = (window.api as Partial<Window['api']>).writeClipboardImage;
  const copyAsImage = writeImage && (async () => {
    const selected = store.selectedElements();
    const slide = store.slide;
    if (!slide || selected.length === 0) {
      setStatusMessage('Select the objects to copy as an image.');
      return;
    }
    const n = selected.length;
    const noun = `${n} object${n > 1 ? 's' : ''}`;
    const vector = copyableSvg(selected);
    const copy = () => writeImage({
      slide: copyImageSlide(slide, selected),
      canvas: store.get().deck.canvas,
      ...(vector ? { svgSrc: vector.src } : {}),
    });
    try {
      const { width, height, skipped = 0, svg = false } = deps.runOperation
        ? await deps.runOperation(`Rendering ${noun} as an image`, copy)
        : await copy();
      const left = skipped > 0
        ? ` ${skipped} ${skipped > 1 ? 'parts' : 'part'} (PDF or web page) could not be drawn and ${skipped > 1 ? 'were' : 'was'} left out.`
        : '';
      if (svg && vector) {
        const asFiled = imageHasDeckOnlyEdits(vector)
          ? ' The SVG is the whole file: crop, mask, border and effects show only in the PNG.'
          : '';
        setStatusMessage(`Copied the SVG, with a ${width} × ${height} px image for apps that cannot take one.${asFiled}`);
        return;
      }

      setStatusMessage(`Copied ${noun} as a ${width} × ${height} px image.${left}`);
    } catch (err) {
      console.error('Copy as Image failed:', err);
      setStatusMessage(`Could not copy as an image: ${err instanceof Error ? err.message : String(err)}`);
    }
  });

  const writeSvg = (window.api as Partial<Window['api']>).writeClipboardSvg;
  const copyAsSvg = writeSvg && (async () => {
    const vector = copyableSvg(store.selectedElements());
    if (!vector) {
      setStatusMessage('Select a single SVG picture first.');
      return;
    }

    const copy = () => writeSvg({ src: vector.src });
    try {
      const { name } = deps.runOperation ? await deps.runOperation('Copying the SVG file', copy) : await copy();
      const asFiled = imageHasDeckOnlyEdits(vector)
        ? ' It is the whole file: crop, mask, border and effects stay in DeckWerk.'
        : '';
      setStatusMessage(`Copied ${name} as an SVG; paste it into a drawing app.${asFiled}`);
    } catch (err) {
      console.error('Copy as SVG failed:', err);
      setStatusMessage(`Could not copy the SVG: ${err instanceof Error ? err.message : String(err)}`);
    }
  });

  // The desktop app copies the file; a browser, which cannot put a file on
  // the clipboard, downloads it. Each client's api carries its own of the two.
  const videoApi = window.api as Partial<Window['api']> & {
    downloadVideo?: (request: CopyVideoRequest) => Promise<CopyVideoResult>;
    prepareVideoDrag?: (request: CopyVideoRequest) => void;
    fillVideoDrag?: (request: CopyVideoRequest, transfer: DataTransfer) => CopyVideoResult;
  };
  const withSelectedVideo = (
    send: (request: CopyVideoRequest) => Promise<CopyVideoResult>,
    busy: string,
    done: (name: string) => string,
    failed: string,
  ) => async () => {
    const video = copyableVideo(store.selectedElements());
    if (!video) {
      setStatusMessage('Select a single video first.');
      return;
    }

    const run = () => send({ src: video.src });
    try {
      const { name } = deps.runOperation ? await deps.runOperation(busy, run) : await run();
      const asFiled = videoHasDeckOnlyEdits(video)
        ? ' It is the whole file: trim, crop, mask and effects stay in DeckWerk.'
        : '';
      setStatusMessage(`${done(name)}${asFiled}`);
    } catch (err) {
      console.error(`${failed}:`, err);
      setStatusMessage(`${failed}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  const copyAsVideo = videoApi.writeClipboardVideo && withSelectedVideo(
    videoApi.writeClipboardVideo,
    'Copying the video file',
    (name) => `Copied ${name} as a video file; paste it into another app.`,
    'Could not copy the video',
  );
  const downloadVideo = videoApi.downloadVideo && withSelectedVideo(
    videoApi.downloadVideo,
    'Downloading the video file',
    (name) => `Downloading ${name}: a browser cannot put a video on the clipboard, so drag the file into the other app.`,
    'Could not download the video',
  );

  const { prepareVideoDrag, fillVideoDrag } = videoApi;
  const videoDrag = prepareVideoDrag && fillVideoDrag && {
    prepare: () => {
      const video = copyableVideo(store.selectedElements());
      if (video) prepareVideoDrag({ src: video.src });
    },
    fill: (transfer: DataTransfer) => {
      const video = copyableVideo(store.selectedElements());
      if (!video) return;
      const { name } = fillVideoDrag({ src: video.src }, transfer);
      setStatusMessage(`Dragging ${name}: drop it on the desktop or into another app.`);
    },
    explain: () => setStatusMessage(
      'Press and drag that menu row out of the window, onto the desktop or into another app.'),
  };

  return {
    copyToClipboard,
    cutToClipboard,
    pasteClipboard,
    pasteClipboardData,
    pasteClipboardFiles,
    pasteInAppClipboard: pasteInApp,
    copyAsImage,
    copyAsSvg,
    copyAsVideo,
    downloadVideo,
    videoDrag: videoDrag || undefined,
  };
}

export function duplicateSelection(store: EditorStore): void {
  store.duplicateSelection();
}

/** Let Chromium copy selected chrome text instead of copying deck objects. */
export function hasNativeCopySelection(selection = window.getSelection()): boolean {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false;
  const common = selection.getRangeAt(0).commonAncestorContainer;
  const element = common.nodeType === Node.ELEMENT_NODE
    ? common as Element
    : common.parentElement;
  return element?.closest('[data-native-copy]') !== null;
}

export function bindEditorKeys(deps: ShellDeps, clipboard: ClipboardActions): void {
  const { store, canvas, rail, save } = deps;
  // The contenteditable text surface stops keyboard events before they reach
  // the window. Give it the same shell-aware undo path used below (including
  // collaboration's selective undo implementation).
  canvas.onUndoRequest = (redo) => {
    if (redo) (deps.redo ?? (() => store.redo()))();
    else (deps.undo ?? (() => store.undo()))();
  };
  window.addEventListener('copy', (event) => {
    // The Web UI's in-app copy (Cmd/Ctrl+C below leaves the key to Chromium
    // so this event fires) stamps the OS clipboard with its token, so the
    // paste handler can tell a slide copied just now from an image copied an
    // hour ago. See writeSystemClipboard.
    const nativeClipboard = (window.api as Partial<Window['api']>).readClipboard;
    if (nativeClipboard || canvas.isEditing() || hasNativeCopySelection()) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target?.isContentEditable || target?.matches('input, textarea, select')) return;
    const token = inAppClipboardToken();
    if (!token || !event.clipboardData) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', token);
  });
  window.addEventListener('paste', (event) => {
    // Desktop Electron has a richer native-image bridge and intercepts the
    // shortcut below. The Web UI relies on this native event, which works on
    // plain HTTP origins where navigator.clipboard is intentionally absent.
    const nativeClipboard = (window.api as Partial<Window['api']>).readClipboard;
    if (nativeClipboard || canvas.isEditing()) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target?.isContentEditable || target?.matches('input, textarea, select')) return;
    const html = event.clipboardData?.getData('text/html') ?? '';
    const text = event.clipboardData?.getData('text/plain') ?? '';
    // The newest copy was made in the app: paste that, whatever else (an
    // older screenshot, say) is still on the OS clipboard beside it.
    if (isInAppClipboardToken(text) && clipboard.pasteInAppClipboard) {
      event.preventDefault();
      void clipboard.pasteInAppClipboard();
      return;
    }
    // A drawing app's copy carries the vectors beside a bitmap of them; take
    // the vectors. Before the table check: SVG source is often tab-indented.
    const svg = clipboardSvgDocument(event.clipboardData?.getData(SVG_MIME) ?? '', text);
    if (svg) {
      event.preventDefault();
      void clipboard.pasteClipboardFiles?.([new File([svg], CLIPBOARD_SVG_NAME, { type: SVG_MIME })]);
      return;
    }

    if (/<table\b/i.test(html) || text.includes('\t')) {
      event.preventDefault();
      void clipboard.pasteClipboardData?.(html, text);
      return;
    }
    // Any image the importer accepts, not just a PNG screenshot: the paste
    // handler below picks the first one it can name.
    const files = [...(event.clipboardData?.items ?? [])]
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter((file): file is File => file !== null);
    if (files.length > 0) {
      event.preventDefault();
      // The paste event shows a drawing app's copy as its bitmap alone; the
      // async clipboard also sees the vectors beside it. The files were taken
      // from the event above, so they outlive it as the fallback.
      void readAsyncClipboardSvg().then((vectors) => clipboard.pasteClipboardFiles?.(
        vectors ? [new File([vectors], CLIPBOARD_SVG_NAME, { type: SVG_MIME })] : files,
      ));
      return;
    }
    // Nothing foreign we can use: this is Cmd+V after an in-app Cmd+C, whose
    // payload never reached the OS clipboard (no pasteboard bridge here).
    if (!clipboard.pasteInAppClipboard) return;
    event.preventDefault();
    void clipboard.pasteInAppClipboard();
  });
  // Find works from anywhere, mid-edit included. It listens in the capture
  // phase because a live text edit stops every key from bubbling past the
  // box; the browser client would otherwise open the browser's own find bar.
  // Cmd/Ctrl+' shows or hides the placement grid (View › Show Grid), from
  // anywhere, text editing included, like find.
  window.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.code !== 'Quote') return;
    if (document.querySelector('[aria-modal="true"]')) return;
    e.preventDefault();
    e.stopPropagation();
    canvas.toggleGrid();
  }, true);
  // ⌥⌘1 / ⌥⌘2 hide or show the slide list and the sidebar from anywhere,
  // text editing included, like the grid. Option changes `key` on macOS, so
  // the physical key is read.
  window.addEventListener('keydown', (e) => {
    if (!deps.togglePanel || !(e.metaKey || e.ctrlKey) || !e.altKey || e.shiftKey) return;
    if (e.code !== 'Digit1' && e.code !== 'Digit2') return;
    if (document.querySelector('[aria-modal="true"]')) return;
    e.preventDefault();
    e.stopPropagation();
    deps.togglePanel(e.code === 'Digit1' ? 'rail' : 'side');
  }, true);
  // ⇧⌘V pastes the clipboard's plain text in the style at the caret, in a
  // text box, the notes or any field. Capture phase, like find, because a
  // live text edit stops keys from bubbling. Elsewhere it is an ordinary paste.
  window.addEventListener('keydown', (e) => {
    const pasteAndMatchStyle = (window.api as Partial<Window['api']>).pasteAndMatchStyle;
    if (!pasteAndMatchStyle || !(e.metaKey || e.ctrlKey) || !e.shiftKey || e.altKey) return;
    if (e.code !== 'KeyV') return;
    const t = e.target instanceof HTMLElement ? e.target : null;
    if (!canvas.isEditing() && !t?.isContentEditable && !t?.matches('input, textarea')) return;
    e.preventDefault();
    e.stopPropagation();
    canvas.expectPlainPaste();
    void pasteAndMatchStyle();
  }, true);
  window.addEventListener('keydown', (e) => {
    if (!deps.openFind || document.querySelector('[aria-modal="true"]')) return;
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'f') return;
    e.preventDefault();
    e.stopPropagation();
    deps.openFind();
  }, true);
  window.addEventListener('keydown', (e) => {
    // `window` and `document` are event targets too, and neither answers the
    // element questions below.
    const t = e.target instanceof HTMLElement ? e.target : null;
    // Modal workflows own their keyboard input; a second Cmd+V must not start
    // another paste behind the theme-choice dialog.
    if (document.querySelector('[aria-modal="true"]')) return;
    const typing =
      t &&
      (t.isContentEditable ||
        /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) ||
        t.closest('.cm-editor') !== null);
    const mod = e.metaKey || e.ctrlKey;
    // Undo is the one shortcut that must work wherever focus happens to be.
    // Clicking an inspector control while editing text leaves focus in that
    // panel: the canvas's own handler no longer sees the key, and the bail
    // below would drop it, so Ctrl/Cmd+Z did nothing at all. Finish the edit
    // and undo the change the author actually made.
    if (
      mod && e.key.toLowerCase() === 'z'
      && canvas.isEditing()
      && !t?.isContentEditable
      && !t?.closest('.cm-editor')
    ) {
      e.preventDefault();
      // The selection the author was formatting must survive the undo, the
      // way it does when Ctrl/Cmd+Z is pressed inside the text itself.
      const offsets = canvas.editingSelectionOffsets();
      const edited = canvas.endTextEditing(true);
      if (e.shiftKey) (deps.redo ?? (() => store.redo()))();
      else (deps.undo ?? (() => store.undo()))();
      // Undo does not mean "stop editing": go back into the same box, the way
      // Ctrl/Cmd+Z inside the text does.
      if (edited && store.slide?.elements.some((element) => element.id === edited)) {
        canvas.beginTextEdit(edited);
        canvas.restoreEditingSelection(offsets);
      }
      return;
    }
    // Also bail while a canvas text edit is live, so Delete edits the text
    // rather than deleting the element being typed into.
    if (typing || canvas.isEditing()) return;

    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) (deps.redo ?? (() => store.redo()))();
      else (deps.undo ?? (() => store.undo()))();
      return;
    }
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      void save();
      return;
    }
    if (mod && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      duplicateSelection(store);
      return;
    }
    // ⌘G groups the selection, ⇧⌘G takes the selected groups apart.
    if (mod && !e.altKey && e.code === 'KeyG') {
      e.preventDefault();
      if (e.shiftKey) store.ungroupSelected();
      else store.groupSelected();
      return;
    }
    // Cmd/Ctrl+Shift+7 / 8 on selected text boxes: their top-level list, the
    // same as the List control. Inside the text the canvas handles them per level.
    if (mod && e.shiftKey && !e.altKey && (e.code === 'Digit7' || e.code === 'Digit8')) {
      const texts = store.selectedElements()
        .filter((element) => element.type === 'text' && !/<table\b/i.test(element.html));
      if (texts.length > 0) {
        e.preventDefault();
        const style = e.code === 'Digit7' ? 'Numbered' : 'Bulleted';
        store.updateSelected((element) => {
          if (element.type === 'text' && !/<table\b/i.test(element.html)) {
            element.html = applyListStyleToHtml(element.html, style);
          }
        }, { label: `Change list style to ${style.toLowerCase()}` });
      }
      return;
    }
    if (mod && ['b', 'i', 'u'].includes(e.key.toLowerCase())) {
      const texts = store.selectedElements()
        .filter((element): element is Extract<SlideElement, { type: 'text' }> => element.type === 'text');
      if (texts.length > 0) {
        e.preventDefault();
        const format: TextFormat = e.key.toLowerCase() === 'b'
          ? 'bold' : e.key.toLowerCase() === 'i' ? 'italic' : 'underline';
        const active = texts.every((element) => wholeTextFormatState(element, format));
        store.updateSelected((element) => {
          if (element.type === 'text') setWholeTextFormat(element, format, !active);
        }, { label: `${active ? 'Remove' : 'Apply'} ${format}` });
      }
      return;
    }
    if (mod && e.key.toLowerCase() === 'a') {
      // Chromium's own select-all reaches for the whole document: it lit up
      // toolbar labels, panel headings and rail captions as a text selection,
      // which is never what "select all" means in a slide editor. Which
      // selection is meant depends on what has focus -- the rail selects
      // slides, everything else selects the current slide's objects.
      e.preventDefault();
      const focus = document.activeElement;
      const inRail = t?.closest('#rail')
        ?? (focus instanceof Element ? focus.closest('#rail') : null);
      if (inRail) store.selectAllSlides();
      else store.selectAllElements();
      return;
    }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'c' && clipboard.copyAsImage) {
      if (hasNativeCopySelection()) return;
      e.preventDefault();
      void clipboard.copyAsImage();
      return;
    }
    if (mod && e.key.toLowerCase() === 'c') {
      if (hasNativeCopySelection()) return;
      // In the Web UI the key is left to Chromium so that its `copy` event
      // fires and stamps the OS clipboard (above); the in-app payload is
      // recorded synchronously before that event arrives.
      if ((window.api as Partial<Window['api']>).readClipboard) e.preventDefault();
      void clipboard.copyToClipboard('Copied');
      return;
    }
    if (mod && e.key.toLowerCase() === 'x') {
      e.preventDefault();
      void clipboard.cutToClipboard();
      return;
    }
    if (mod && e.key.toLowerCase() === 'v') {
      // In the Web UI, leave Command/Ctrl+V to Chromium so it emits a native
      // ClipboardEvent. That path also works on non-secure LAN HTTP origins.
      if (!(window.api as Partial<Window['api']>).readClipboard) return;
      e.preventDefault();
      void clipboard.pasteClipboard();
      return;
    }

    switch (e.key) {
      case 'Backspace':
      case 'Delete': {
        e.preventDefault();
        store.deleteSelection();
        break;
      }
      case 'Escape':
        // Inside a group, Escape steps out to the group before it deselects.
        if (!store.stepOutOfGroup()) store.clearSelection();
        break;
      case 'PageUp':
      case 'PageDown':
        e.preventDefault();
        stepSlide(store, e.key === 'PageDown' ? 1 : -1);
        break;
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        e.preventDefault();
        // With nothing selected on the slide, the arrows page through the
        // deck: back with Left/Up, on with Right/Down.
        if (store.get().selection.size === 0) {
          if (!mod && !e.altKey && !e.shiftKey) {
            stepSlide(store, e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1);
          }
          break;
        }
        // Shift for a coarse nudge; plain arrows for pixel-accurate placement.
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        store.updateSelected((el) => {
          el.x += dx;
          el.y += dy;
          if (el.type === 'shape' && el.control) {
            el.control.x += dx;
            el.control.y += dy;
          }
        });
        break;
      }
      case 'n':
        if (!mod) rail.addSlide();
        break;
    }
  });
}

/**
 * Go to the next (`1`) or previous (`-1`) slide, stepping over hidden ones
 * as the slide rail's own arrow keys do. Nothing happens at either end.
 */
export function stepSlide(store: ShellDeps['store'], step: 1 | -1): void {
  const { deck, slideIndex } = store.get();
  let next = slideIndex + step;
  while (next >= 0 && next < deck.slides.length && deck.slides[next].skipped) next += step;
  if (next < 0 || next >= deck.slides.length) return;
  store.selectSlide(next);
}

type ContextItems = Array<{
  label: string;
  action: () => void;
  /** Makes the row draggable out of the window: fills the drag as it starts. */
  drag?: (transfer: DataTransfer) => void;
} | 'separator'>;

/**
 * The SVG beside a bitmap on the clipboard, read through the async Clipboard
 * API, or null. Only where the browser reads that type (Chromium): elsewhere
 * the call would cost a permission prompt for nothing. A refusal is not an
 * error, since the bitmap is still a paste.
 */
async function readAsyncClipboardSvg(): Promise<string | null> {
  if (typeof ClipboardItem === 'undefined' || !ClipboardItem.supports?.(SVG_MIME)) return null;
  if (typeof navigator.clipboard?.read !== 'function') return null;

  try {
    for (const item of await navigator.clipboard.read()) {
      if (!item.types.includes(SVG_MIME)) continue;

      return clipboardSvgDocument(await (await item.getType(SVG_MIME)).text(), '');
    }
  } catch {
    return null;
  }

  return null;
}

export function makeContextActions(
  deps: ShellDeps,
  clipboard: ClipboardActions,
): (el: SlideElement | null) => ContextItems {
  const { store, canvas, openTrim, openRaster } = deps;
  return (el) => {
    const sel = store.get().selection.size;
    const items: ContextItems = [];
    if (el) {
      items.push(
        { label: 'Cut', action: () => void cutSelectionToClipboard(store) },
        { label: 'Copy', action: () => void copySelectionToClipboard(store) },
      );
      if (clipboard.copyAsImage) {
        const copyAsImage = clipboard.copyAsImage;
        items.push({ label: 'Copy as Image', action: () => void copyAsImage() });
      }

      if (clipboard.copyAsSvg && copyableSvg(store.selectedElements())) {
        const copyAsSvg = clipboard.copyAsSvg;
        items.push({ label: 'Copy as SVG', action: () => void copyAsSvg() });
      }

      if (copyableVideo(store.selectedElements())) {
        const { copyAsVideo, downloadVideo } = clipboard;
        if (copyAsVideo) items.push({ label: 'Copy as Video', action: () => void copyAsVideo() });
        else if (downloadVideo) items.push({ label: 'Download Video', action: () => void downloadVideo() });

        const { videoDrag } = clipboard;
        if (videoDrag) {
          videoDrag.prepare();
          items.push({ label: 'Drag Video to Another App', action: videoDrag.explain, drag: videoDrag.fill });
        }
      }
    }
    items.push({ label: 'Paste', action: () => void clipboard.pasteClipboard() });
    if (el) {
      items.push(
        { label: 'Duplicate', action: () => duplicateSelection(store) },
        { label: 'Delete', action: () => store.deleteSelection() },
      );
      if (store.canGroupSelection() || store.canUngroupSelection()) items.push('separator');
      if (store.canGroupSelection()) items.push({ label: 'Group', action: () => store.groupSelected() });
      if (store.canUngroupSelection()) items.push({ label: 'Ungroup', action: () => store.ungroupSelected() });
      items.push(
        'separator',
        {
          label: (el.comments?.length ?? 0) > 0 ? 'Comments…' : 'Add comment…',
          action: () => canvas.openElementComments(el.id),
        },
        { label: 'Bring to front', action: () => store.updateSelected((e) => (e.z += 1000)) },
        { label: 'Send to back', action: () => store.updateSelected((e) => (e.z -= 1000)) },
      );
      if (el.type === 'text' && store.slide
        && layoutGeometryFor(store.slide, el, store.get().deck.layoutMasters, store.get().deck.customLayouts)
        && !elementFollowsLayout(store.slide, el, store.get().deck.layoutMasters, store.get().deck.customLayouts)) {
        items.push('separator', {
          label: 'Reset to layout position',
          action: () => store.commit((deck) => {
            const slide = deck.slides.find((candidate) => candidate.elements.some((e) => e.id === el.id));
            if (slide) realignElementToLayout(slide, el.id, deck.layoutMasters, deck.customLayouts);
          }, { label: 'Reset to layout position' }),
        });
      }
      if (el.type === 'image' || el.type === 'video') {
        items.push('separator', {
          label: canvas.maskingElement() === el.id ? 'Done editing mask' : 'Edit mask (crop)',
          action: () => canvas.toggleMaskMode(el.id),
        });
      }
      if (el.type === 'image' || el.type === 'video') {
        items.push({
          label: el.maskShape === 'circle' ? 'Rectangular mask' : 'Circular mask',
          action: () => store.updateSelected((target) => {
            if (target.type === 'image' || target.type === 'video') {
              setCircularMask(
                target,
                target.maskShape !== 'circle',
                mediaNaturalSize(target.id),
              );
            }
          }, { label: 'Mask shape' }),
        });
      }
      if (el.type === 'video') {
        items.push({
          label: canvas.isPlaying(el.id) ? 'Pause' : 'Play',
          action: () => void canvas.toggleVideo(el.id),
        });
        if (openTrim) {
          items.push({ label: 'Edit w/ ffmpeg…', action: () => openTrim(el) });
        }
      }
      if (el.type === 'web') {
        items.push({
          label: canvas.isWebLive(el.id) ? 'Back to editing' : 'Interact with page',
          action: () => void canvas.toggleWebLive(el.id),
        });
      }
      if (el.type === 'image' && openRaster && !/\.pdf(?:$|[?#])/i.test(el.src)) {
        items.push({ label: 'Rasterize & paint…', action: () => openRaster(el) });
      }
      if (el.type === 'text' && sel === 1) {
        items.unshift({ label: 'Edit text', action: () => canvas.beginTextEdit(el.id) }, 'separator');
      }
    }
    return items;
  };
}

export function barButton(label: string, onClick: () => void, variant = ''): HTMLButtonElement {
  const b = document.createElement('button');
  b.textContent = label;
  if (variant) b.className = variant;
  b.addEventListener('click', onClick);
  return b;
}

/** Bar button with a small leading SVG icon. */
export function barIconButton(label: string, iconSvg: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.className = 'bar-icon-button';
  b.innerHTML = `${iconSvg}<span>${label}</span>`;
  // The label hides on a narrow toolbar; the name stays reachable.
  b.title = label;
  b.setAttribute('aria-label', label);
  b.addEventListener('click', onClick);
  return b;
}

export const TEXT_ICON =
  '<svg class="bar-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">' +
  '<path d="M3 3.5V2.5h10v1M8 2.5v11M6 13.5h4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
