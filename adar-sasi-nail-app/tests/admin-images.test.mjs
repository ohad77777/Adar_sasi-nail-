import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
const require = createRequire(import.meta.url);
const images = require('../admin/image-utils.js');

test('admin image compression limits dimensions and data URL size', () => {
  assert.deepEqual(images.scaledDimensions(3000, 2000), { width: 1200, height: 800 });
  assert.equal(images.MAX_DATA_URL_LENGTH, 350000);
  assert.equal(images.isAllowedImageUrl('assets/images/gallery/gallery-1.jpg'), true);
  assert.equal(images.isAllowedImageUrl('data:image/jpeg;base64,abc123+/='), true);
  assert.equal(images.isAllowedImageUrl('javascript:alert(1)'), false);
  assert.throws(() => images.galleryItem('data:image/jpeg;base64,' + 'a'.repeat(350001), '', 1), /גדולה/);
});

test('admin panel is separate, anonymous and claim-gated', () => {
  const html = readFileSync(new URL('../admin/index.html', import.meta.url), 'utf8')
    + readFileSync(new URL('../admin/admin.js', import.meta.url), 'utf8');
  assert.match(html, /dir="rtl"/);
  assert.match(html, /signInAnonymously/);
  assert.match(html, /claims\.admin === true/);
  assert.match(html, /public\/gallery|galleryList/);
  assert.match(html, /public\/services\//);
  assert.doesNotMatch(html, /signInWithPhoneNumber|OneSignal/);
});

test('seed contains real services/gallery with compressed local assets', () => {
  const seed = JSON.parse(readFileSync(new URL('../firebase/emulator-seed.json', import.meta.url), 'utf8'));
  assert.equal(Object.keys(seed.public.services).length, 6);
  assert.equal(Object.keys(seed.public.gallery).length, 5);
  assert.deepEqual(Object.values(seed.public.services).map(x => x.priceIls), [100,100,180,200,220,80]);
  for (const item of [...Object.values(seed.public.services), ...Object.values(seed.public.gallery)]) {
    assert.match(item.imageUrl, /^assets\/images\/.+\.jpg$/);
    const size = statSync(new URL('../www/' + item.imageUrl, import.meta.url)).size;
    assert.ok(size < 320000, `${item.imageUrl} is ${size} bytes`);
  }
});

test('rules allow public read but only admin writes public content', () => {
  const rules = JSON.parse(readFileSync(new URL('../firebase/database.rules.draft.json', import.meta.url), 'utf8')).rules;
  assert.equal(rules.public['.read'], true);
  assert.match(rules.public['.write'], /auth\.token\.admin === true/);
  assert.match(rules.public.gallery.$item.imageUrl['.validate'], /400000/);
  assert.match(rules.public.services.$service.imageUrl['.validate'], /400000/);
});
