import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { transform } from 'esbuild';

const source = await readFile(new URL('../mobile/src/featured.ts', import.meta.url), 'utf8');
const { code } = await transform(source, { loader: 'ts', format: 'esm' });
const { HOUR, isNewApp, pickFeatured } = await import(`data:text/javascript,${encodeURIComponent(code)}`);

const hour = 500_000;
const old = (id, extra) => ({ id, update: false, installed: true, publishedAt: 1, firstPublishedAt: 1, ...extra });
const day = apps => Array.from({ length: 24 }, (_, index) => pickFeatured(apps, hour + index));
const changesHourly = picks => picks.every((id, index) => !index || id !== picks[index - 1]);

test('the featured app changes every hour and reaches the whole library', () => {
  for (const apps of [
    [old('a'), old('b'), old('c')],
    [old('a', { update: true }), old('b'), old('c')],
    [old('a', { update: true }), old('b', { update: true })],
    [old('a', { update: true }), old('b', { update: true }), old('c'), old('d'), old('e')],
  ]) {
    const picks = day(apps);
    assert.ok(changesHourly(picks), picks.join());
    assert.deepEqual([...new Set(picks)].sort(), apps.map(app => app.id));
  }
});

test('a fresh release leads immediately, then joins the rotation', () => {
  const publishedAt = hour * HOUR + 60_000;
  const apps = [old('a'), old('b', { update: true }),
    { id: 'new', update: false, installed: false, publishedAt, firstPublishedAt: publishedAt }];
  assert.equal(pickFeatured(apps, hour), 'new');
  assert.equal(pickFeatured(apps, hour + 1), 'new');
  assert.ok(new Set(day(apps).slice(2)).size === 3);
  assert.equal(pickFeatured([old('a'), old('b', { update: true, publishedAt })], hour), 'b');
  // Once installed, a release is no longer news.
  assert.ok(new Set(day([old('a'), old('b', { publishedAt })])).size === 2);
});

test('missing publish dates and small libraries still work', () => {
  const plain = { id: 'a', update: false, installed: false };
  assert.equal(isNewApp(plain, hour * HOUR), false);
  assert.equal(pickFeatured([], hour), undefined);
  assert.equal(pickFeatured([plain], hour), 'a');
  assert.ok(changesHourly(day([plain, { ...plain, id: 'b' }])));
});
