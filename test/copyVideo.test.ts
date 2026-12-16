import { describe, expect, it } from 'vitest';
import type { SlideElement, VideoEl } from '../src/shared/deck.js';
import {
  copyableVideo,
  downloadUrlDragData,
  videoFileName,
  videoHasDeckOnlyEdits,
  videoMimeType,
} from '../src/shared/copyVideo.js';
import { fileClipboardEntry } from '../src/main/fileClipboard.js';

const video = (over: Partial<VideoEl> = {}): VideoEl => ({
  id: 'clip', type: 'video', x: 0, y: 0, w: 640, h: 360, rot: 0, z: 1, opacity: 1,
  class: [], style: {}, src: 'assets/My clip.1a2b3c4d.mp4', fit: 'contain', autoplay: true,
  loop: true, muted: true, controls: false, start: 0, end: null, poster: null, sourceBox: null,
  ...over,
});

const words: SlideElement = {
  id: 'words', type: 'text', x: 0, y: 0, w: 100, h: 100, rot: 0, z: 2, opacity: 1,
  class: [], style: {}, html: 'Words', align: 'left', valign: 'top',
};

describe('Copy as Video', () => {
  it('acts on a selection that is exactly one video', () => {
    const clip = video();
    expect(copyableVideo([clip])).toBe(clip);
    expect(copyableVideo([])).toBeNull();
    expect(copyableVideo([words])).toBeNull();
    expect(copyableVideo([clip, words])).toBeNull();
    expect(copyableVideo([clip, video({ id: 'other' })])).toBeNull();
  });

  it('knows when the deck shows a video differently from its file', () => {
    expect(videoHasDeckOnlyEdits(video())).toBe(false);
    expect(videoHasDeckOnlyEdits(video({ start: 1.5 }))).toBe(true);
    expect(videoHasDeckOnlyEdits(video({ end: 4 }))).toBe(true);
    expect(videoHasDeckOnlyEdits(video({ sourceBox: { x: -10, y: 0, w: 700, h: 360 } }))).toBe(true);
    expect(videoHasDeckOnlyEdits(video({ maskShape: 'circle' }))).toBe(true);
    expect(videoHasDeckOnlyEdits(video({ effects: [{ type: 'grayscale', amount: 1 }] }))).toBe(true);
  });

  it('names the file by the last segment of its path', () => {
    expect(videoFileName('assets/My clip.1a2b3c4d.mp4')).toBe('My clip.1a2b3c4d.mp4');
    expect(videoFileName('assets/sub/clip.webm')).toBe('clip.webm');
  });

  it('describes a drag out of the browser as mime:name:url', () => {
    expect(videoMimeType('assets/clip.MP4')).toBe('video/mp4');
    expect(videoMimeType('assets/clip.webm')).toBe('video/webm');
    expect(videoMimeType('assets/clip')).toBe('application/octet-stream');
    expect(downloadUrlDragData('assets/clip.mov', 'https://host/decks/talk/assets/clip.mov?original=1'))
      .toBe('video/quicktime:clip.mov:https://host/decks/talk/assets/clip.mov?original=1');
    // A colon in the name would end the name field early.
    expect(downloadUrlDragData('assets/a:b.mp4', 'https://host/x')).toBe('video/mp4:a_b.mp4:https://host/x');
  });

  it('writes the file reference each platform pastes', () => {
    const path = '/talks/my deck/assets/My clip.mp4';
    const url = 'file:///talks/my%20deck/assets/My%20clip.mp4';
    const mac = fileClipboardEntry(path, 'darwin');
    expect(mac?.format).toBe('public.file-url');
    expect(mac?.data.toString('utf8')).toBe(url);
    const linux = fileClipboardEntry(path, 'linux');
    expect(linux?.format).toBe('text/uri-list');
    expect(linux?.data.toString('utf8')).toBe(`${url}\r\n`);
    // Windows has no format Electron can name; the copy goes through the shell.
    expect(fileClipboardEntry(path, 'win32')).toBeNull();
  });
});
