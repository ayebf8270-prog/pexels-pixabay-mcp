import test from 'node:test';
import assert from 'node:assert/strict';
import { HttpResponseError, parseJsonResponseText } from './http.ts';

test('parseJsonResponseText parses valid 200 JSON payload', () => {
  const out = parseJsonResponseText<{ ok: boolean; count: number }>(
    '{"ok":true,"count":42}',
    200,
    'application/json; charset=utf-8',
  );
  assert.equal(out.ok, true);
  assert.equal(out.count, 42);
});

test('parseJsonResponseText turns HTML gateway 502 page into clean readable error instead of SyntaxError', () => {
  assert.throws(
    () =>
      parseJsonResponseText(
        '<!doctype html><html><body>502 Bad Gateway</body></html>',
        502,
        'text/html; charset=utf-8',
        'ar',
      ),
    (err: unknown) => {
      assert.ok(err instanceof HttpResponseError);
      assert.equal(err.status, 502);
      assert.ok(!err.message.includes('Unexpected token'));
      assert.ok(err.message.includes('HTML'));
      return true;
    },
  );
});

test('parseJsonResponseText extracts server JSON error field on 4xx/5xx responses', () => {
  assert.throws(
    () =>
      parseJsonResponseText(
        JSON.stringify({ error: 'Query must be a non-empty string' }),
        400,
        'application/json',
        'en',
      ),
    (err: unknown) => {
      assert.ok(err instanceof HttpResponseError);
      assert.equal(err.status, 400);
      assert.equal(err.message, 'Query must be a non-empty string');
      return true;
    },
  );
});
