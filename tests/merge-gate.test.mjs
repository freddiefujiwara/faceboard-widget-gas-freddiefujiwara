import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// Merge gate: the test suite only protects main if CI runs it on
// every pull request, coverage thresholds stay at 100% for the
// code under test (src/Code.js, loaded by the tests), and deploy
// can only follow a green test job. Pin that wiring here so a
// workflow edit cannot quietly drop the gate. Requiring the
// "test" check before merge is a branch-protection setting on
// GitHub (Settings > Branches / Rulesets); this test keeps the
// check itself present and named "test".

const workflow = readFileSync(
  new URL('../.github/workflows/apps-script.yml', import.meta.url), 'utf8');
const pkg = JSON.parse(readFileSync(
  new URL('../package.json', import.meta.url), 'utf8'));

test('CI runs the full test suite on pull requests and main pushes', () => {
  assert.match(workflow, /^on:\n  pull_request:/m);
  assert.match(workflow, /push:\n    branches: \[main\]/);
  assert.match(workflow, /^  test:\n    runs-on:/m);
  assert.match(workflow, /- run: npm install --ignore-scripts/);
  assert.match(workflow, /- run: npm test/);
});

test('coverage thresholds stay at 100% lines, functions and branches', () => {
  for (const flag of ['--test-coverage-lines=100',
      '--test-coverage-functions=100', '--test-coverage-branches=100'])
    assert.ok(pkg.scripts.test.includes(flag), flag);
  assert.match(pkg.scripts.test, /tests\/\*\.test\.mjs/);
});

test('deploy needs the test job and never runs for pull requests', () => {
  assert.match(workflow, /^  deploy:\n    needs: test$/m);
  const deployIf = workflow.slice(workflow.indexOf('  deploy:'));
  assert.match(deployIf, /github\.ref == 'refs\/heads\/main'/);
  assert.match(deployIf, /github\.event_name == 'push'/);
  assert.ok(!/pull_request/.test(deployIf.split('environment:')[0]),
    'deploy condition must not mention pull_request');
});
