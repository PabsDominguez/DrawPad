import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, execFileSync } from 'node:child_process';

// Everything that differs between macOS, Windows and Linux, in one place. macOS is the tested platform;
// Windows and Linux use the same code with these swaps (no sips, no native app, no iOS Simulator).
// DRAWPAD_NOT_MAC=1 (development): run the Windows/Linux code paths on a Mac, to test them here
// (set DRAWPAD_CHROME too, since Chrome isn't on the PATH there).
export const IS_MAC = process.platform === 'darwin' && !process.env.DRAWPAD_NOT_MAC, IS_WIN = process.platform === 'win32';

// Per-user DrawPad data (board list, render profiles, no-app flag).
export const DATA_DIR = IS_MAC ? path.join(os.homedir(), 'Library', 'Application Support', 'DrawPad')
  : IS_WIN ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'DrawPad')
  : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'drawpad');

// Throwaway folders (tests in temp dirs): no board list entry, throwaway render profile.
export function isTemp(dir: string): boolean {
  const real = fs.realpathSync(dir);
  if (/^\/(private\/)?(tmp|var\/folders)\//.test(real)) return true;
  const tmp = fs.realpathSync(os.tmpdir());
  return real.toLowerCase().startsWith(tmp.toLowerCase() + path.sep);
}

// A URL in the default browser (macOS: optionally in the given app).
export function openUrl(url: string, app?: string) {
  if (IS_MAC) execFileSync('open', app ? ['-a', app, url] : [url]);
  else spawn(IS_WIN ? 'cmd' : 'xdg-open', IS_WIN ? ['/c', 'start', '', url] : [url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

// Where Chromium browsers live on this OS, most likely first.
function chromeCandidates(): string[] {
  if (IS_MAC) return ['Google Chrome', 'Google Chrome Canary', 'Chromium', 'Brave Browser', 'Microsoft Edge']
    .flatMap(n => [`/Applications/${n}.app/Contents/MacOS/${n}`, path.join(os.homedir(), `Applications/${n}.app/Contents/MacOS/${n}`)]);
  if (IS_WIN) {
    const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean) as string[];
    return ['Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe',
      'BraveSoftware\\Brave-Browser\\Application\\brave.exe', 'Chromium\\Application\\chrome.exe']
      .flatMap(rel => roots.map(r => path.join(r, rel)));
  }
  const dirs = (process.env.PATH || '/usr/bin:/usr/local/bin').split(path.delimiter);
  return ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable', 'brave-browser']
    .flatMap(n => dirs.map(d => path.join(d, n)));
}
export function findChrome(): string {
  const all = chromeCandidates();
  return all.find(p => fs.existsSync(p)) || all[0];
}
