import fs from 'node:fs';
import path from 'node:path';

export const PORTABLE_MARKER = 'portable.flag';
export const PORTABLE_DATA_DIR = 'PortableData';

/** Opt in only for an extracted Windows portable distribution. */
export function portableDataPath({ platform = process.platform, isPackaged, execPath = process.execPath }) {
  if (platform !== 'win32' || !isPackaged) return null;
  const root = path.dirname(execPath);
  try {
    if (!fs.statSync(path.join(root, PORTABLE_MARKER)).isFile()) return null;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  return path.join(root, PORTABLE_DATA_DIR);
}

export function preparePortableData(dir, app) {
  fs.mkdirSync(dir, { recursive: true });
  fs.accessSync(dir, fs.constants.W_OK);
  // Electron requires these paths to be assigned before its ready event.
  app.setPath('userData', dir);
  app.setPath('sessionData', dir);
}
