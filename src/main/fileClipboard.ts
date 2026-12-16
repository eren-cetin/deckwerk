import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { clipboard } from 'electron';

/**
 * A file on the OS clipboard, as a file manager's Copy leaves it: what
 * another app pastes as the file itself. See shared/copyVideo.ts.
 */

/** One pasteboard entry: a platform format name and its bytes. */
export interface FileClipboardEntry {
  format: string;
  data: Buffer;
}

/**
 * The pasteboard entry that names `absPath` as a copied file, or null where
 * Electron's clipboard cannot express one (Windows, whose CF_HDROP is not a
 * format a name can register).
 */
export function fileClipboardEntry(absPath: string, platform: NodeJS.Platform): FileClipboardEntry | null {
  const url = pathToFileURL(absPath).href;
  if (platform === 'darwin') return { format: 'public.file-url', data: Buffer.from(url, 'utf8') };
  if (platform === 'win32') return null;
  // Electron writes one format at a time; `text/uri-list` is the one file
  // managers and office suites on both X11 and Wayland read.
  return { format: 'text/uri-list', data: Buffer.from(`${url}\r\n`, 'utf8') };
}

/** Windows: the shell's own file copy, through PowerShell. The path rides in the environment, unquoted. */
function writeFileWithPowerShell(absPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', 'Set-Clipboard -LiteralPath $env:DECKWERK_COPY_PATH'],
      { env: { ...process.env, DECKWERK_COPY_PATH: absPath }, windowsHide: true, timeout: 20_000 },
      (error, _stdout, stderr) => {
        if (error) reject(new Error(stderr.trim() || error.message));
        else resolve();
      },
    );
  });
}

/** Put `absPath` on the clipboard as a copied file, replacing what was there. */
export async function writeFileToClipboard(absPath: string): Promise<void> {
  const entry = fileClipboardEntry(absPath, process.platform);
  if (entry) {
    clipboard.writeBuffer(entry.format, entry.data);
    return;
  }

  await writeFileWithPowerShell(absPath);
}
