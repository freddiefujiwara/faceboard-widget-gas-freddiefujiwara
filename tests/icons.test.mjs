import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';

// Icon existence, as far as CI can check without the network:
// the sample's icon URLs are pinned exactly (a typo or a dropped
// icon fails here), and every monoline icon the generator claims
// to produce exists as a distinct 128x128 PNG. Whether the
// remote URLs still answer 200 is a live check, deliberately not
// part of CI so a third-party outage cannot block merges; run it
// manually when icons change:
//   for u in <sample icon URLs>; do curl -fsI "$u" >/dev/null; done

const code = readFileSync(new URL('../src/Code.js', import.meta.url), 'utf8');
const iconDir = new URL('../assets/icons/monoline/', import.meta.url);

const SAMPLE_ICONS = [
  '1f4b3', '1f3e0', '270f', '1f697', '1f4f7', '2615', '269b', '1f4bb',
  '1f4c5', '1f4e7', '1f5fa', '26c5', '2705', '1f4ac', '2728', '1f916'
].map(codePoint =>
  'https://raw.githubusercontent.com/twitter/twemoji/v14.0.2/assets/72x72/' +
  codePoint + '.png');

test('sample icon URLs are pinned exactly, 16 distinct https URLs', () => {
  const urls = [...code.matchAll(/"icon":"(https:\/\/[^"]+)"/g)]
    .map(m => m[1]);
  assert.deepEqual(urls, SAMPLE_ICONS);
  assert.equal(new Set(urls).size, 16);
});

test('monoline icons: generator list and PNG files correspond 1:1', () => {
  const generate = readFileSync(new URL('generate.py', iconDir), 'utf8');
  const iconsLine = generate.split('\n').find(l => l.startsWith('ICONS='));
  assert.ok(iconsLine, 'ICONS table exists');
  const names = [...iconsLine.matchAll(/'([a-z-]+)':/g)].map(m => m[1]);
  assert.equal(names.length, 16);
  assert.equal(new Set(names).size, 16);
  const pngs = readdirSync(iconDir).filter(f => f.endsWith('.png')).sort();
  assert.deepEqual(pngs, names.map(n => n + '.png').sort());
});

test('monoline icons are distinct 128x128 PNGs', () => {
  const hashes = new Set();
  for (const file of readdirSync(iconDir).filter(f => f.endsWith('.png'))) {
    const bytes = readFileSync(new URL(file, iconDir));
    assert.deepEqual([...bytes.subarray(0, 8)],
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], file + ' PNG signature');
    assert.equal(bytes.toString('ascii', 12, 16), 'IHDR', file);
    assert.equal(bytes.readUInt32BE(16), 128, file + ' width');
    assert.equal(bytes.readUInt32BE(20), 128, file + ' height');
    hashes.add(createHash('sha256').update(bytes).digest('hex'));
  }
  assert.equal(hashes.size, 16, 'no duplicated icon artwork');
});
