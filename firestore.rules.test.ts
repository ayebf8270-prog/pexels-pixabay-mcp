import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rules = fs.readFileSync(new URL('./firestore.rules', import.meta.url), 'utf8');

test('firestore.rules starts with rules_version 2 and default-deny safety net', () => {
  assert.match(rules, /rules_version = '2';/);
  assert.match(rules, /match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/);
});

test('firestore.rules enforces email_verified, id regex, strict keys, and terminal lock', () => {
  assert.match(rules, /email_verified == true/);
  assert.match(rules, /isValidId\(id\)/);
  assert.match(rules, /data\.keys\(\)\.hasOnly\(/);
  assert.match(rules, /existing\(\)\.status != 'evaluated'/);
  assert.match(rules, /probSum >= 0\.98 && probSum <= 1\.02/);
  assert.match(rules, /resource\.data\.userId == request\.auth\.uid/);
});
