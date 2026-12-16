import { type ChildProcess } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { saveDeck } from '../src/main/deckStore.js';
import { fileClipboardEntry } from '../src/main/fileClipboard.js';
import { emptyDeck } from '../src/shared/deck.js';
import {
  Cdp,
  electronBinary,
  eventually,
  findTarget,
  freePort,
  stopBrowser,
} from './support/browserSession.js';
import {
  isEditorTarget,
  launchDesktopApp,
  materializeDesktopApp,
  NEEDS_VISIBLE_WINDOW_ON_CI,
} from './support/desktopApp.js';

/**
 * Copy as Video in the real desktop app: the canvas context menu puts the
 * selected video's file on the OS pasteboard as a copied file, which is what
 * PowerPoint and Keynote paste as a video. The pasteboard is read in the
 * main process, the way another app would read it.
 */

const MP4 = join(process.cwd(), 'decks', 'demo-deck', 'assets', 'testclip.mp4');

let workDir = '';
let appProcess: ChildProcess | null = null;
let editor: Cdp | null = null;
let main: Cdp | null = null;

afterEach(async () => {
  editor?.close();
  editor = null;
  main?.close();
  main = null;
  await stopBrowser(appProcess);
  appProcess = null;
  if (workDir) await rm(workDir, { recursive: true, force: true });
  workDir = '';
});

/** Evaluate in the main process, where `require` reaches Electron's clipboard. */
async function inMain<T>(expression: string): Promise<T> {
  const result = await main!.call('Runtime.evaluate', {
    expression, includeCommandLineAPI: true, awaitPromise: true, returnByValue: true,
  });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? 'main evaluation failed');
  return result.result?.value as T;
}

async function menuLabels(): Promise<string[]> {
  return editor!.evaluate<string[]>(
    `[...document.querySelectorAll('#ctx-menu button')].map((button) => button.textContent.trim())`);
}

async function status(): Promise<string> {
  return editor!.evaluate<string>(`document.getElementById('status')?.textContent ?? ''`);
}

// Windows copies through PowerShell into CF_HDROP, which Electron cannot read back.
describe.skipIf(!electronBinary || process.platform === 'win32')('Copy as Video in the desktop app', () => {
  it('puts the video file on the pasteboard from the context menu, for a video only', {
    retry: 2,
    timeout: 120_000,
  }, async () => {
    workDir = await realpath(await mkdtemp(join(tmpdir(), 'deckwerk-copy-video-')));
    const appDir = join(workDir, 'app');
    const deckDir = join(workDir, 'deck');
    const profileDir = join(workDir, 'electron-profile');
    await mkdir(appDir, { recursive: true });
    await mkdir(profileDir, { recursive: true });
    await mkdir(join(deckDir, 'assets'), { recursive: true });
    await copyFile(MP4, join(deckDir, 'assets', 'testclip.mp4'));
    await materializeDesktopApp(appDir, 'deckwerk-copy-video-test');

    const deck = emptyDeck('Copy video');
    // Above the empty slide's layout placeholders, which would take the click,
    // and apart, so one's open menu never covers the other.
    deck.slides[0].elements.push(
      {
        id: 'clip', type: 'video', x: 1100, y: 100, w: 640, h: 360, rot: 0, z: 101, opacity: 1,
        class: [], style: {}, src: 'assets/testclip.mp4', fit: 'fill', autoplay: false,
        loop: false, muted: true, controls: false, start: 0.5, end: null, poster: null, sourceBox: null,
      },
      {
        id: 'red', type: 'shape', shape: 'rect', x: 200, y: 100, w: 400, h: 200, rot: 0, z: 100, opacity: 1,
        class: [], style: {}, fill: '#ff0000', stroke: null, strokeWidth: 0, radius: 0,
        path: null, pathSize: null, arrowStart: false, arrowEnd: false,
      },
    );
    await saveDeck(deckDir, deck);

    const inspectPort = await freePort();
    const app = await launchDesktopApp(appDir, [`--inspect=${inspectPort}`, deckDir], {
      profileDir, visible: NEEDS_VISIBLE_WINDOW_ON_CI,
    });
    appProcess = app.process;
    const target = await findTarget(app.debugPort, isEditorTarget, app.log, 20_000);
    editor = await Cdp.connect(target.webSocketDebuggerUrl!);
    const inspector = await eventually(async () => {
      const list = await (await fetch(`http://127.0.0.1:${inspectPort}/json/list`)).json() as Array<{ webSocketDebuggerUrl: string }>;
      return list[0]?.webSocketDebuggerUrl ?? null;
    }, 'the main process inspector never came up', (url) => url !== null);
    main = await Cdp.connect(inspector!);
    await eventually(async () => editor!.evaluate<boolean>(
      `Boolean(document.querySelector('#canvas .stage [data-element-id="clip"]'))`), 'the editor never loaded');
    await editor.call('Page.bringToFront');
    await editor.evaluate('window.focus()');

    // Soundness control: a shape is offered a picture, never a video.
    await editor.rightClick('#canvas .stage [data-element-id="red"]', 'shape context menu');
    await eventually(menuLabels, 'the shape menu never opened', (labels) => labels.includes('Copy as Image'));
    expect(await menuLabels()).not.toContain('Copy as Video');

    await inMain(`require('electron').clipboard.writeText('before'), true`);
    await editor.rightClick('#canvas .stage [data-element-id="clip"]', 'video context menu');
    await editor.clickByText('#ctx-menu button', 'Copy as Video');
    await eventually(status, 'the copy never reported',
      (text) => text.includes('Copied testclip.mp4 as a video file'));
    // The element is trimmed; the file is not, and the status says so.
    expect(await status()).toContain('trim, crop, mask and effects stay in DeckWerk');

    const file = join(deckDir, 'assets', 'testclip.mp4');
    const entry = fileClipboardEntry(file, process.platform)!;
    const copied = await inMain<string>(
      `require('electron').clipboard.readBuffer(${JSON.stringify(entry.format)}).toString('utf8')`);
    expect(copied.trim()).toBe(pathToFileURL(file).href);
    // The file reference replaced what was there, as any copy does.
    expect(await inMain<string>(`require('electron').clipboard.readText()`)).not.toBe('before');
  });
});
