import type { SlideElement, VideoEl } from './deck.js';

/**
 * Copy as Video: the selected video's own file on the OS clipboard, the way
 * a file manager copies a file, so PowerPoint, Keynote and mail clients
 * paste a video that plays rather than a picture of one frame.
 *
 * No pasteboard format carries video the way one carries a bitmap; a file
 * reference is what every desktop app that accepts video pastes. A browser
 * cannot write one, so the collab client downloads the file instead.
 *
 * The file travels as it is on disk: trim, crop, mask, border and effects
 * belong to the deck's element, not to the file.
 */

export interface CopyVideoRequest {
  /** Deck-relative path of the video's file. */
  src: string;
}

export interface CopyVideoResult {
  /** The file's name, for the status line. */
  name: string;
}

/** The video a Copy as Video acts on: the selection when it is exactly one video. */
export function copyableVideo(selected: readonly SlideElement[]): VideoEl | null {
  return selected.length === 1 && selected[0].type === 'video' ? selected[0] : null;
}

/** Whether the deck shows `video` differently from how its file plays on its own. */
export function videoHasDeckOnlyEdits(video: VideoEl): boolean {
  return video.start > 0
    || video.end !== null
    || video.sourceBox !== null
    || video.maskShape === 'circle'
    || (video.effects?.length ?? 0) > 0;
}

/** MIME types of the video containers a deck holds, by extension. */
const VIDEO_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  qt: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
};

/** The MIME type a video's file is offered under when it leaves the deck. */
export function videoMimeType(src: string): string {
  const extension = /\.([^./\\]+)$/.exec(src)?.[1].toLowerCase() ?? '';
  return VIDEO_MIME[extension] ?? 'application/octet-stream';
}

/**
 * Chromium's `DownloadURL` drag payload: dropped on the desktop or on another
 * app, the browser downloads `url` and hands over the finished file. The
 * format is `mime:name:url`, so a colon in the name would cut it short.
 */
export function downloadUrlDragData(src: string, url: string): string {
  return `${videoMimeType(src)}:${videoFileName(src).replace(/:/g, '_')}:${url}`;
}

/** The name a video's file goes by outside the deck. */
export function videoFileName(src: string): string {
  return src.split(/[\\/]/).pop() || 'video';
}
