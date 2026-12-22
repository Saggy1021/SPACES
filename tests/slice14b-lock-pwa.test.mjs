import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import manifest from '../app/manifest.ts';

test('Slice 14B: PWA manifest uses standalone mode, Liquid Mercury colours & maskable icon', () => {
  const m = manifest();
  assert.equal(m.display, 'standalone');
  assert.equal(m.background_color, '#050506');
  assert.equal(m.theme_color, '#24272C');
  assert.ok(m.icons?.some(i => i.purpose === 'maskable'));
  assert.ok(m.icons?.some(i => i.sizes === '192x192'));
  assert.ok(m.icons?.some(i => i.sizes === '512x512'));
});

test('Slice 14B: service worker never caches private pages or APIs', async () => {
  const sw = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
  assert.doesNotMatch(sw, /caches\.open/);
  assert.doesNotMatch(sw, /cache\.put/);
  assert.match(sw, /push/);
  assert.match(sw, /notificationclick/);
});

test('Slice 14B: requireSpace enforces Personal Space lock via server unlock session', async () => {
  const src = await readFile(new URL('../lib/space-guard.ts', import.meta.url), 'utf8');
  assert.match(src, /srv_verify_unlock_session/);
  assert.match(src, /redirect\('\/personal\/unlock'\)/);
});
