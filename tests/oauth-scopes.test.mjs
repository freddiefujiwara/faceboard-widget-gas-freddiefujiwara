import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('oauthScopes allow SpreadsheetApp.openById', () => {
  const manifest = JSON.parse(
    readFileSync(new URL('../src/appsscript.json', import.meta.url), 'utf8'),
  );
  // SpreadsheetApp.openById requires the spreadsheets scope; the
  // readonly variant is not sufficient and fails at runtime even
  // though the code only reads.
  assert.ok(
    manifest.oauthScopes.includes(
      'https://www.googleapis.com/auth/spreadsheets',
    ),
  );
  assert.ok(
    !manifest.oauthScopes.includes(
      'https://www.googleapis.com/auth/spreadsheets.readonly',
    ),
  );
  assert.deepEqual(manifest.oauthScopes, [
    'https://www.googleapis.com/auth/drive.readonly',
    'https://www.googleapis.com/auth/script.external_request',
    'https://www.googleapis.com/auth/spreadsheets',
  ]);
});
