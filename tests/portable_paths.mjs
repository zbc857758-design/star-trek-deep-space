import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { PORTABLE_MARKER, portableDataPath, preparePortableData } from '../src/main/portablePaths.js';

test('only a packaged Windows executable with a marker opts into portable data', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trek portable 中文 '));
  try {
    const execPath = path.join(root, 'Enterprise-D Flight.exe');
    const opts = { platform: 'win32', isPackaged: true, execPath };
    assert.equal(portableDataPath(opts), null);
    fs.mkdirSync(path.join(root, PORTABLE_MARKER));
    assert.equal(portableDataPath(opts), null);
    fs.rmdirSync(path.join(root, PORTABLE_MARKER));
    fs.writeFileSync(path.join(root, PORTABLE_MARKER), '');
    assert.equal(portableDataPath({ ...opts, platform: 'linux' }), null);
    assert.equal(portableDataPath({ ...opts, isPackaged: false }), null);
    assert.equal(portableDataPath(opts), path.join(root, 'PortableData'));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('profile and Chromium state use the portable folder; an invalid path fails loudly', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trek-profile-'));
  try {
    const calls = [];
    const data = path.join(root, 'PortableData');
    const app = { setPath: (...pair) => calls.push(pair) };
    preparePortableData(data, app);
    assert.ok(fs.statSync(data).isDirectory());
    assert.deepEqual(calls, [['userData', data], ['sessionData', data]]);
    const file = path.join(root, 'not-a-directory');
    fs.writeFileSync(file, '');
    assert.throws(() => preparePortableData(file, app));
    assert.equal(calls.length, 2);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
