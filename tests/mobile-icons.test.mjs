import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

function checkPng(path, size) {
  const icon = readFileSync(new URL(path, import.meta.url));
  assert.equal(icon.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(icon.subarray(12, 16).toString('ascii'), 'IHDR');
  assert.equal(icon.readUInt32BE(16), size);
  assert.equal(icon.readUInt32BE(20), size);
  const chunks = [];
  let end = false;
  for (let offset = 8; offset + 12 <= icon.length;) {
    const length = icon.readUInt32BE(offset);
    const kind = icon.subarray(offset + 4, offset + 8).toString('ascii');
    assert.ok(offset + length + 12 <= icon.length);
    if (kind === 'IDAT') chunks.push(icon.subarray(offset + 8, offset + 8 + length));
    offset += length + 12;
    if (kind === 'IEND') { end = true; assert.equal(offset, icon.length); break; }
  }
  assert.ok(end);
  assert.ok(inflateSync(Buffer.concat(chunks)).length > 0);
}

test('Apple touch icon is a valid 180px square PNG', () => {
  checkPng('../src/app/apple-icon.png', 180);
});

test('Web manifest provides same-origin Android icons and opens the portal root', () => {
  const manifest = JSON.parse(readFileSync(new URL('../src/app/manifest.webmanifest', import.meta.url), 'utf8'));
  assert.equal(manifest.short_name, 'AI-XForce');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.deepEqual(manifest.icons.map(icon => [icon.sizes, icon.purpose]), [['192x192', 'any'], ['512x512', 'any'], ['512x512', 'maskable']]);
  for (const icon of manifest.icons) {
    assert.equal(icon.type, 'image/png');
    assert.match(icon.src, /^\/icons\/home-galaxy-\d+\.png$/);
    checkPng('../public' + icon.src, Number(icon.sizes.split('x')[0]));
  }
});

test('Push-Mitteilungen tragen das App-Icon, das Portal überall denselben X-Ausschnitt', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  assert.match(read('public/push-sw.js'), /icon: "\/icons\/home-galaxy-192\.png"/);
  assert.match(read('src/components/brand-mark.tsx'), /@\/components\/portal-brand\.png/);
  for (const [path, size] of [['src/components/auth-brand.tsx', 56], ['src/components/mobile-home.tsx', 32], ['src/app/dashboard/layout.tsx', 32]])
    assert.ok(read(path).includes(`<BrandMark size={${size}} />`), path);
  assert.match(read('src/components/setup-wizard.tsx'), /<AuthBrand label="ERSTEINRICHTUNG" \/>/);
  checkPng('../src/components/portal-brand.png', 192);
});
