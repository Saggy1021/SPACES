import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('Web Push integration: cron uses sendWebPush and cleans expired subscriptions', async () => {
  const cronSrc = await readFile(new URL('../app/api/notifications/cron/route.ts', import.meta.url), 'utf8');
  assert.match(cronSrc, /sendWebPush/);
  assert.match(cronSrc, /push_subscriptions/);
  assert.match(cronSrc, /res\.expired/);
  assert.doesNotMatch(cronSrc, /VAPID push sender not configured yet/);
});

test('Web Push integration: test endpoint requires authenticated user', async () => {
  const testSrc = await readFile(new URL('../app/api/notifications/test/route.ts', import.meta.url), 'utf8');
  assert.match(testSrc, /status:\s*401/);
  assert.match(testSrc, /sendWebPush/);
  assert.match(testSrc, /res\.expired/);
});
