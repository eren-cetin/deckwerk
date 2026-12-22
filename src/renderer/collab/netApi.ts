import type { Deck } from '@shared/deck.js';
import type { DeckTemplate } from '@shared/deckTemplates.js';
import type {
  AssetImportProgress, ImportedAsset, MediaInfo, TemplateSaveResult, TemplateSummary,
} from '@shared/ipc.js';
import { clipboardImageName, type ClipboardImageSource } from '@shared/clipboardImages.js';
import type { CopyImageRequest, CopyImageResult, CopySvgRequest, CopySvgResult } from '@shared/copyImage.js';
import {
  downloadUrlDragData,
  videoFileName,
  videoMimeType,
  type CopyVideoRequest,
  type CopyVideoResult,
} from '@shared/copyVideo.js';
import { canWriteClipboardImage, writeClipboardImage, writeClipboardSvg } from './copyImageClipboard.js';

/**
 * The browser collab client's stand-in for the Electron preload bridge.
 *
 * Only the surface the reused editor components actually touch is real:
 * assets resolve to the collab server's deck-scoped HTTP routes, drops upload
 * bytes, and theme saves go to the WebSocket (injected by the shell).
 * Everything else on the full Api type is desktop-only and intentionally
 * absent — the collab shell never calls it, and shared code paths feature-test
 * with optional chaining.
 */
export interface NetApiOptions {
  /** The open deck's id, read on every call: a live rename changes it. */
  deckId: () => string;
  saveTheme: (css: string) => void;
}

const progressListeners = new Set<(p: AssetImportProgress) => void>();

function emitProgress(p: AssetImportProgress): void {
  for (const fn of progressListeners) fn(p);
}

/**
 * XHR rather than fetch: only XHR exposes upload progress. Once the bytes are
 * up, the server hashes/copies/transcodes before responding — that stretch is
 * reported as an indeterminate 'processing' phase.
 */
function uploadFile(deck: string, file: File, token?: string): Promise<ImportedAsset> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/upload?deck=${deck}&name=${encodeURIComponent(file.name)}`);
    xhr.responseType = 'json';
    if (token) {
      xhr.upload.addEventListener('progress', (e) => {
        emitProgress({
          token,
          phase: 'upload',
          ratio: e.lengthComputable ? e.loaded / e.total : null,
        });
      });
      xhr.upload.addEventListener('load', () =>
        emitProgress({ token, phase: 'processing', ratio: null }),
      );
    }
    xhr.addEventListener('load', () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(xhr.response as ImportedAsset);
      } else {
        const body = xhr.response as { error?: string } | null;
        reject(new Error(body?.error ?? `upload failed (${xhr.status})`));
      }
    });
    xhr.addEventListener('error', () => reject(new Error('upload failed (network)')));
    xhr.send(file);
  });
}

/** Largest video fetched ahead of a drag so the drag can carry its bytes. */
const DRAG_FILE_LIMIT = 256 * 1024 * 1024;

/** Videos fetched for a drag, by URL: a drag must be filled before anything can be awaited. */
const dragFiles = new Map<string, File>();
const dragFetches = new Set<string>();

export function installNetApi(options: NetApiOptions): void {
  const deck = (): string => encodeURIComponent(options.deckId());
  const api = {
    assetUrl: (src: string): string =>
      `/decks/${deck()}/${src.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/')}`,

    importAssetFiles: async (files: File[], progressToken?: string): Promise<ImportedAsset[]> => {
      const imported: ImportedAsset[] = [];
      for (const file of files) {
        imported.push(await uploadFile(deck(), file, progressToken));
      }
      return imported;
    },

    /**
     * Import an image a drag only pointed at. A `data:` payload is already
     * bytes and uploads like any drop; a remote URL is fetched by the server,
     * which is both the only party that can reach it without CORS and the one
     * that guards against a client aiming the fetcher at its own network.
     */
    importImageUrl: async (source: ClipboardImageSource): Promise<ImportedAsset | null> => {
      try {
        if (source.kind === 'data') {
          const binary = atob(source.base64);
          const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
          const name = clipboardImageName(source.mime) ?? 'Pasted image.png';
          return await uploadFile(deck(), new File([bytes], name, { type: source.mime }));
        }
        const response = await fetch(`/api/import-url?deck=${deck()}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ url: source.url }),
        });
        if (!response.ok) return null;
        return await response.json() as ImportedAsset;
      } catch (err) {
        console.error('Could not import the dropped image:', err);
        return null;
      }
    },

    onAssetImportProgress: (fn: (p: AssetImportProgress) => void): (() => void) => {
      progressListeners.add(fn);
      return () => progressListeners.delete(fn);
    },

    // The drop handler prefers importAssetFiles; these exist so shared code
    // that feature-tests them degrades quietly.
    importAssets: async (): Promise<ImportedAsset[]> => [],
    pathForFile: (): string => '',

    probeAsset: async (src: string): Promise<MediaInfo> => {
      const response = await fetch(`/api/probe?deck=${deck()}&src=${encodeURIComponent(src)}`);
      if (!response.ok) return { width: null, height: null, duration: null };
      return response.json() as Promise<MediaInfo>;
    },

    loadTheme: async (): Promise<string> => {
      const response = await fetch(`/api/theme?deck=${deck()}`);
      return response.ok ? response.text() : '';
    },
    saveTheme: async (css: string): Promise<void> => {
      options.saveTheme(css);
    },

    // Persistence belongs to the server; edits reach it as transactions.
    saveDeck: async (): Promise<void> => {},

    // Copy as Image. Left absent where the clipboard cannot take a picture
    // (plain http off localhost), which hides the command altogether.
    writeClipboardImage: canWriteClipboardImage()
      ? (request: CopyImageRequest): Promise<CopyImageResult> =>
        writeClipboardImage(request, { assetUrl: api.assetUrl, loadTheme: api.loadTheme })
      : undefined,
    // Copy as SVG: the file alone, for drawing apps that would take the PNG.
    writeClipboardSvg: canWriteClipboardImage()
      ? (request: CopySvgRequest): Promise<CopySvgResult> => writeClipboardSvg(request, { assetUrl: api.assetUrl })
      : undefined,

    // The browser's stand-in for Copy as Video: no browser lets a page put a
    // file on the clipboard, so the video is saved to the user's downloads,
    // from where it drags into any app. See shared/copyVideo.ts.
    downloadVideo: async (request: CopyVideoRequest): Promise<CopyVideoResult> => {
      const name = videoFileName(request.src);
      // The file as imported, not the screen-sized rendition slides stream.
      const url = `${api.assetUrl(request.src)}?original=1`;
      // Settle a missing file here: a download that fails says nothing to
      // the page. One byte, so the probe does not move the video twice.
      const probe = await fetch(url, { headers: { range: 'bytes=0-0' } });
      if (!probe.ok) throw new Error(`${name} is not on the server (HTTP ${probe.status})`);
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.click();
      return { name };
    },

    // Drag the video out of the page. Chromium turns `DownloadURL` into a
    // real file for the desktop and for native apps; the File, when it was
    // fetched in time, is what another web page's drop receives.
    prepareVideoDrag: (request: CopyVideoRequest): void => {
      const url = new URL(`${api.assetUrl(request.src)}?original=1`, location.href).href;
      if (dragFiles.has(url) || dragFetches.has(url)) return;
      dragFetches.add(url);
      void (async () => {
        try {
          const response = await fetch(url);
          const length = Number(response.headers.get('content-length') ?? Infinity);
          if (!response.ok || length > DRAG_FILE_LIMIT) return;
          const type = videoMimeType(request.src);
          // One video at a time: these are large, and only the next drag needs one.
          dragFiles.clear();
          dragFiles.set(url, new File([await response.blob()], videoFileName(request.src), { type }));
        } catch {
          // The drag still carries the download reference.
        } finally {
          dragFetches.delete(url);
        }
      })();
    },
    fillVideoDrag: (request: CopyVideoRequest, transfer: DataTransfer): CopyVideoResult => {
      const url = new URL(`${api.assetUrl(request.src)}?original=1`, location.href).href;
      transfer.effectAllowed = 'copy';
      transfer.setData('DownloadURL', downloadUrlDragData(request.src, url));
      const file = dragFiles.get(url);
      if (file) transfer.items.add(file);
      return { name: videoFileName(request.src) };
    },
  };

  (window as unknown as { api: typeof api }).api = api;
}

async function templateRequest<T>(path: string, method = 'GET'): Promise<T> {
  const response = await fetch(path, { method });
  const body = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (!response.ok || body === null) throw new Error(body?.error ?? `template request failed (${response.status})`);
  return body;
}

/**
 * The template library, over the collab server's /api/templates routes, in
 * the shape the desktop preload gives it — so the shared template dialogs and
 * flows (templateDialogs.ts, templateActions.ts) run unchanged. Installed once
 * the server's config says it keeps templates, which a hosted session does
 * not. Without a deck (the picker page) only listing is offered, and
 * `deleteTemplate` exists only for someone allowed to change the library:
 * the shared code feature-tests it to decide whether to offer Delete.
 */
export function installTemplateApi(options: { deckId: (() => string) | null; canManage: boolean }): void {
  const target = ((window as unknown as { api?: Record<string, unknown> }).api ??= {});
  target.listTemplates = (): Promise<TemplateSummary[]> => templateRequest('/api/templates');
  const deckId = options.deckId;
  if (deckId !== null) {
    // Read per call: a live rename moves the open deck to another id.
    const deck = (): string => encodeURIComponent(deckId());
    // The server saves from its live room, which holds everyone's edits, so
    // the deck and stylesheet this side would send are not needed.
    target.saveTemplate = (name: string, _deck: Deck, _css: string, replace = false): Promise<TemplateSaveResult> =>
      templateRequest(
        `/api/templates?deck=${deck()}&name=${encodeURIComponent(name)}${replace ? '&replace=1' : ''}`,
        'POST',
      );
    target.takeTemplate = (id: string): Promise<DeckTemplate> =>
      templateRequest(`/api/templates/take?deck=${deck()}&id=${encodeURIComponent(id)}`, 'POST');
  }
  if (options.canManage) {
    target.deleteTemplate = async (id: string): Promise<void> => {
      await templateRequest(`/api/templates?id=${encodeURIComponent(id)}`, 'DELETE');
    };
  }
}
