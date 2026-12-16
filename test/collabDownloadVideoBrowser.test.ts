import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { emptyDeck, type Deck } from '../src/shared/deck.js';
import { electronBinary, eventually, type Cdp } from './support/browserSession.js';
import { launchWebEditor, type WebEditorSession } from './support/webEditorSession.js';

/**
 * The browser client's stand-in for Copy as Video. A page cannot put a file
 * on the clipboard, so the canvas context menu offers Download Video: the
 * video's own file lands in the browser's downloads, from where it drags
 * into PowerPoint or Keynote.
 */

const DECK_ID = 'download-video-web';
const MP4 = join(process.cwd(), 'decks', 'demo-deck', 'assets', 'testclip.mp4');

function fixtureDeck(): Deck {
  const deck = emptyDeck('Download video');
  // Above the layout placeholders, which would otherwise take the clicks,
  // and apart, so one's open menu never covers the other.
  deck.slides[0].elements.push(
    {
      id: 'clip', type: 'video', x: 1100, y: 100, w: 640, h: 360, rot: 0, z: 101, opacity: 1,
      class: [], style: {}, src: 'assets/testclip.mp4', fit: 'fill', autoplay: false,
      loop: false, muted: true, controls: false, start: 0, end: null, poster: null, sourceBox: null,
    },
    {
      id: 'red', type: 'shape', shape: 'rect', x: 200, y: 100, w: 400, h: 200, rot: 0, z: 100, opacity: 1,
      class: [], style: {}, fill: '#ff0000', stroke: null, strokeWidth: 0, radius: 0,
      path: null, pathSize: null, arrowStart: false, arrowEnd: false,
    },
  );
  return deck;
}

let session: WebEditorSession | null = null;
let downloads = '';

beforeAll(async () => {
  if (!electronBinary) return;
  downloads = await mkdtemp(join(tmpdir(), 'collab-download-video-files-'));
  session = await launchWebEditor([{
    id: DECK_ID,
    deck: fixtureDeck(),
    files: { 'assets/testclip.mp4': await readFile(MP4) },
  }], {
    userName: 'Download Video',
    readyWhen: `Boolean(document.querySelector('#canvas [data-element-id="clip"]'))`,
    tmpPrefix: 'collab-download-video-',
  });
  await session.cdp.call('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
}, 120_000);

afterAll(async () => {
  await session?.close();
  session = null;
  if (downloads) await rm(downloads, { recursive: true, force: true });
});

function cdp(): Cdp {
  if (!session) throw new Error('the web editor is not running');
  return session.cdp;
}

const ON_CANVAS = (id: string) => `#canvas .stage [data-element-id="${id}"]`;

async function menuLabels(): Promise<string[]> {
  return cdp().evaluate<string[]>(
    `[...document.querySelectorAll('#ctx-menu button')].map((button) => button.textContent.trim())`);
}

describe.skipIf(!electronBinary)('Download Video in the browser editor', () => {
  it('offers a video its file as a download, never a clipboard copy the browser cannot make', async () => {
    // Soundness control: a shape is offered no video.
    await cdp().rightClick(ON_CANVAS('red'), 'shape context menu');
    await eventually(menuLabels, 'the shape menu never opened', (labels) => labels.includes('Copy'));
    expect(await menuLabels()).not.toContain('Download Video');

    await cdp().rightClick(ON_CANVAS('clip'), 'video context menu');
    await eventually(menuLabels, 'the video menu never opened', (labels) => labels.includes('Download Video'));
    expect(await menuLabels()).not.toContain('Copy as Video');
    await cdp().clickByText('#ctx-menu button', 'Download Video');
    await eventually(
      () => cdp().evaluate<string>(`document.getElementById('status')?.textContent ?? ''`),
      'the download never reported',
      (text) => text.includes('Downloading testclip.mp4'),
    );

    // The whole file, under its own name.
    const expected = (await stat(MP4)).size;
    await eventually(
      async () => {
        if (!(await readdir(downloads)).includes('testclip.mp4')) return -1;
        return (await stat(join(downloads, 'testclip.mp4'))).size;
      },
      'the file never reached the downloads folder',
      (size) => size === expected,
    );
  }, 60_000);

  it('lets the video be dragged out of the page as a file', async () => {
    // Keep the drag inside Chromium: it is read here, not dropped on the desk.
    await cdp().call('Input.setInterceptDrags', { enabled: true });
    await cdp().rightClick(ON_CANVAS('clip'), 'video context menu');
    await eventually(menuLabels, 'the video menu never opened',
      (labels) => labels.includes('Drag Video to Another App'));
    // The file is fetched when the menu opens, so the drag can carry it.
    await eventually(
      () => cdp().evaluate<boolean>(`performance.getEntriesByType('resource')
        .some((entry) => entry.name.endsWith('testclip.mp4?original=1') && entry.responseEnd > 0)`),
      'the video was never fetched for the drag',
      (fetched) => fetched,
    );
    // The response has arrived; let its blob settle into the File.
    await cdp().evaluate(`new Promise((resolve) => setTimeout(resolve, 100))`);
    await cdp().evaluate(`(() => {
      const row = [...document.querySelectorAll('#ctx-menu button')]
        .find((button) => button.textContent.trim() === 'Drag Video to Another App');
      row.id = 'drag-video-row';
      window.__videoDrag = null;
      document.addEventListener('dragstart', (event) => {
        window.__videoDrag = {
          downloadUrl: event.dataTransfer.getData('DownloadURL'),
          files: [...event.dataTransfer.items].filter((item) => item.kind === 'file').map((item) => {
            const file = item.getAsFile();
            return { name: file.name, type: file.type, size: file.size };
          }),
        };
      }, { once: true });
      return true;
    })()`);
    const box = await cdp().evaluate<{ x: number; y: number }>(`(() => {
      const rect = document.getElementById('drag-video-row').getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })()`);
    const intercepted = cdp().waitForEvent('Input.dragIntercepted');
    await cdp().call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
    await cdp().call('Input.dispatchMouseEvent', {
      type: 'mousePressed', x: box.x, y: box.y, button: 'left', buttons: 1, clickCount: 1,
    });
    for (const step of [10, 30, 60]) {
      await cdp().call('Input.dispatchMouseEvent', {
        type: 'mouseMoved', x: box.x + step, y: box.y + step, button: 'left', buttons: 1,
      });
    }
    await intercepted;

    const drag = await cdp().evaluate<{
      downloadUrl: string;
      files: Array<{ name: string; type: string; size: number }>;
    } | null>('window.__videoDrag');
    const url = `${session!.origin}/decks/${DECK_ID}/assets/testclip.mp4?original=1`;
    expect(drag?.downloadUrl).toBe(`video/mp4:testclip.mp4:${url}`);
    expect(drag?.files).toEqual([{ name: 'testclip.mp4', type: 'video/mp4', size: (await stat(MP4)).size }]);
    await cdp().call('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: box.x + 60, y: box.y + 60, button: 'left', buttons: 0, clickCount: 1,
    });
    await cdp().call('Input.setInterceptDrags', { enabled: false });
  }, 60_000);
});
