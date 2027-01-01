import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// Pin the whole Apps Script manifest, not just oauthScopes: a
// drift in timeZone breaks the Asia/Tokyo time patterns, a drift
// in webapp access/executeAs breaks anonymous delivery, and a
// runtime change is a deliberate decision, never a side effect.
test('appsscript.json manifest is exactly the deployed shape', () => {
  const manifest = JSON.parse(
    readFileSync(new URL('../src/appsscript.json', import.meta.url), 'utf8'));
  assert.deepEqual(manifest, {
    dependencies: {},
    exceptionLogging: 'STACKDRIVER',
    runtimeVersion: 'V8',
    timeZone: 'Asia/Tokyo',
    webapp: {access: 'ANYONE_ANONYMOUS', executeAs: 'USER_DEPLOYING'},
    oauthScopes: [
      'https://www.googleapis.com/auth/drive.readonly',
      'https://www.googleapis.com/auth/script.external_request',
      // SpreadsheetApp.openById needs this; spreadsheets.readonly
      // fails at runtime even though the code only reads.
      'https://www.googleapis.com/auth/spreadsheets'
    ]
  });
});
