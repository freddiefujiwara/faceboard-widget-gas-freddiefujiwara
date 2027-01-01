import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, writeFileSync, chmodSync, existsSync}
  from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

// Execute the deploy job's shell (extracted verbatim from the
// workflow, which itself is not modified) with a stubbed clasp.
// This covers the branches regex wiring tests cannot: disabled
// deploy, first-deploy conflicts, deployment checks, push and
// deploy failures, and the success paths. All values are dummy.

const workflow = readFileSync(
  new URL('../.github/workflows/apps-script.yml', import.meta.url), 'utf8');

function deployScript() {
  const lines = workflow.split('\n');
  const start = lines.findIndex(l => l.trim() === 'run: |');
  assert.ok(start > 0, 'deploy run block exists');
  const body = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('          ')) body.push(line.slice(10));
    else if (line.trim() === '') body.push('');
    else break;
  }
  const script = body.join('\n');
  assert.match(script, /clasp push --force/);
  return script;
}

const STUB = `#!/usr/bin/env bash
echo "clasp $*" >> "$STUB_LOG"
case "$*" in
  *"list-deployments"*)
    [ -f .clasp.json ] && cat .clasp.json >> "$STUB_LOG"
    [ -f "$HOME/.clasprc.json" ] && cat "$HOME/.clasprc.json" >> "$STUB_LOG"
    if [ "\${STUB_LIST_EXIT:-0}" != 0 ]; then exit "$STUB_LIST_EXIT"; fi
    printf '%s' "\${STUB_LIST:-[]}" ;;
  "push --force") exit "\${STUB_PUSH_EXIT:-0}" ;;
  *"create-deployment"*|*"update-deployment"*)
    if [ "\${STUB_DEPLOY_EXIT:-0}" != 0 ]; then exit "$STUB_DEPLOY_EXIT"; fi
    printf '%s' "\${STUB_DEPLOY_RESULT:-}" ;;
  *) echo "unexpected clasp args: $*" >&2; exit 9 ;;
esac
`;

function runDeploy(env = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'deploy-shell-'));
  const bin = join(dir, 'bin');
  spawnSync('mkdir', ['-p', bin]);
  writeFileSync(join(bin, 'clasp'), STUB);
  chmodSync(join(bin, 'clasp'), 0o755);
  const log = join(dir, 'clasp.log');
  const result = spawnSync('bash', ['-c', deployScript()], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      PATH: bin + ':' + process.env.PATH,
      HOME: dir,
      GITHUB_SHA: '0123456789abcdef',
      STUB_LOG: log,
      CLASPRC_JSON: '{"dummy":true}',
      SCRIPT_ID: 'dummy-script-id',
      DEPLOYMENT_ID: 'dummy-deployment-id',
      DEPLOY_ENABLED: 'true',
      FIRST_DEPLOY: 'false',
      STUB_LIST: '[{"deploymentId":"dummy-deployment-id","versionNumber":3}]',
      STUB_DEPLOY_RESULT: '{"versionNumber":7}',
      ...env
    }
  });
  return {...result, dir,
    calls: existsSync(log) ? readFileSync(log, 'utf8') : '',
    claspJsonLeft: existsSync(join(dir, '.clasp.json'))};
}

test('deploy shell: disabled or unconfigured deploy fails before clasp', () => {
  for (const env of [{DEPLOY_ENABLED: 'false'}, {DEPLOY_ENABLED: ''},
      {CLASPRC_JSON: ''}, {SCRIPT_ID: ''}, {SCRIPT_ID: 'bad id!'}]) {
    const r = runDeploy(env);
    assert.equal(r.status, 1, JSON.stringify(env));
    assert.match(r.stderr, /Enable deployment/);
    assert.equal(r.calls, '', JSON.stringify(env));
  }
});

test('deploy shell: first/update mode conflicts fail before clasp', () => {
  let r = runDeploy({FIRST_DEPLOY: 'true'}); // DEPLOYMENT_ID still set
  assert.equal(r.status, 1);
  assert.match(r.stderr, /already configured/);
  assert.equal(r.calls, '');
  r = runDeploy({DEPLOYMENT_ID: ''});
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Set the deployment ID/);
  assert.equal(r.calls, '');
  r = runDeploy({DEPLOYMENT_ID: 'bad id!'});
  assert.equal(r.status, 1);
  assert.equal(r.calls, '');
});

test('deploy shell: list-deployments failure stops before push', () => {
  const r = runDeploy({STUB_LIST_EXIT: '1'});
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Cannot list target deployments/);
  assert.ok(!r.calls.includes('push'), r.calls);
  assert.equal(r.claspJsonLeft, false, 'trap removes .clasp.json');
});

test('deploy shell: first deploy refuses an existing versioned deployment', () => {
  const r = runDeploy({FIRST_DEPLOY: 'true', DEPLOYMENT_ID: '',
    STUB_LIST: '[{"deploymentId":"x","versionNumber":2}]'});
  assert.equal(r.status, 1);
  assert.match(r.stderr, /versioned deployment exists/);
  assert.ok(!r.calls.includes('push'), r.calls);
});

test('deploy shell: update refuses an unversioned or unknown deployment', () => {
  for (const list of ['[]',
      '[{"deploymentId":"dummy-deployment-id","versionNumber":0}]',
      '[{"deploymentId":"other","versionNumber":2}]', 'not-json']) {
    const r = runDeploy({STUB_LIST: list});
    assert.equal(r.status, 1, list);
    assert.match(r.stderr, /not versioned/);
    assert.ok(!r.calls.includes('push'), r.calls);
  }
});

test('deploy shell: push failure stops before deploying', () => {
  const r = runDeploy({STUB_PUSH_EXIT: '1'});
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Apps Script push failed/);
  assert.ok(r.calls.includes('push --force'), r.calls);
  assert.ok(!r.calls.includes('update-deployment'), r.calls);
});

test('deploy shell: update success deploys and reports the version', () => {
  const r = runDeploy();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Deployed Apps Script version 7/);
  const order = ['list-deployments', 'push --force', 'update-deployment']
    .map(s => r.calls.indexOf(s));
  assert.ok(order[0] < order[1] && order[1] < order[2], r.calls);
  assert.ok(r.calls.includes(
    'update-deployment --json dummy-deployment-id --description GitHub 0123456789ab'),
    r.calls);
  // Credentials and project config are written for clasp, then the
  // trap removes .clasp.json from the workspace.
  assert.ok(r.calls.includes('{"scriptId":"dummy-script-id","rootDir":"src"}'),
    r.calls);
  assert.ok(r.calls.includes('{"dummy":true}'), r.calls);
  assert.equal(r.claspJsonLeft, false);
});

test('deploy shell: first deploy success creates the deployment', () => {
  const r = runDeploy({FIRST_DEPLOY: 'true', DEPLOYMENT_ID: '',
    STUB_LIST: '[{"deploymentId":"head","versionNumber":0}]',
    STUB_DEPLOY_RESULT: '{"versionNumber":1}'});
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Deployed Apps Script version 1/);
  assert.ok(r.calls.includes(
    'create-deployment --description GitHub 0123456789ab'), r.calls);
});

test('deploy shell: deploy command failure and bad version fail the job', () => {
  let r = runDeploy({STUB_DEPLOY_EXIT: '1'});
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Deployment update failed/);
  r = runDeploy({FIRST_DEPLOY: 'true', DEPLOYMENT_ID: '', STUB_LIST: '[]',
    STUB_DEPLOY_EXIT: '1'});
  assert.equal(r.status, 1);
  assert.match(r.stderr, /First deployment failed/);
  for (const bad of ['{"versionNumber":0}', '{"versionNumber":"7"}', '{}']) {
    r = runDeploy({STUB_DEPLOY_RESULT: bad});
    assert.notEqual(r.status, 0, bad);
    assert.ok(!/Deployed/.test(r.stdout), bad);
  }
});
