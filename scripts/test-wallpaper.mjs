import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const src = readFileSync(new URL('../src/wallpaper.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const exports = {};
new Function('exports', js)(exports);
const { MAX_WALLPAPER_BYTES, describeWallpaperError, prepareWallpaper, readWallpaperFile, unpackWallpaper } = exports;

test('wallpaper IPC preserves raw buffers and accepts only byte-valued fallback arrays', () => {
  const raw = new Uint8Array([0, 137, 255]).buffer;
  assert.equal(unpackWallpaper(raw), raw);
  assert.deepEqual(new Uint8Array(unpackWallpaper([0, 137, 255])), new Uint8Array(raw));
  assert.equal(unpackWallpaper([]).byteLength, 0);
  for (const malformed of [null, [256], [-1], [1.5], ['1']]) {
    assert.throws(() => unpackWallpaper(malformed), { code: 'read' });
  }
});

test('wallpaper size is checked before opening the file, and unreadable files get an actionable error', async () => {
  let accessed = false;
  const oversized = { size: MAX_WALLPAPER_BYTES + 1, arrayBuffer() { accessed = true; } };
  await assert.rejects(readWallpaperFile(oversized), { code: 'size' });
  assert.equal(accessed, false);
  const missing = { size: 8, arrayBuffer() { throw new Error('missing file'); } };
  await assert.rejects(readWallpaperFile(missing), err => err.code === 'read' && /available locally/.test(describeWallpaperError(err, true)));
});

test('invalid signatures are rejected before decode rather than being interpreted as WebP', async () => {
  for (const bytes of [[0x89], [0xff, 0xd8], [...Buffer.from('RIFF0000WAVE')], [...Buffer.from('<svg/>')]]) {
    await assert.rejects(prepareWallpaper(Uint8Array.from(bytes).buffer), { code: 'format' });
  }
});
