'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  findTrackedIssue, issueDetails, jobFingerprint, linkRepeat, readJobLog,
} = require('../scripts/ci-failure-tracking.cjs');

const repo = { owner: 'ros-drivers', repo: 'joystick_drivers' };
const bot = { login: 'github-actions[bot]' };
const runUrl = 'https://github.com/ros-drivers/joystick_drivers/actions/runs/12/job/45';
const step = {
  name: 'Run Tests', conclusion: 'failure',
  started_at: '2026-12-17T04:58:50Z', completed_at: '2026-12-17T04:59:43Z',
};
const run = { id: 12, workflow_id: 8 };
const job = { id: 45, name: 'build (rolling)', conclusion: 'failure', steps: [step] };
const compilerError = 'error: ‘fabs’ was not declared in this scope; did you mean ‘uabs’?';
const errorLine = (path, line, error = compilerError) =>
  `2026-12-17T04:59:30.0948798Z /__w/joystick_drivers/joystick_drivers/ros_ws/src/${path}/joystick_drivers/spacenav/src/spacenav.cpp:${line}:14: ${error}`;
const fingerprint = (log, sourceRun = run, failedJob = job) =>
  jobFingerprint({ run: sourceRun, job: failedJob, log, repositoryName: repo.repo });
const key = fingerprint(errorLine('first', 224));

test('the same failed workflow job and diagnostic match across runs and clones', () => {
  const repeated = [errorLine('second', 230), errorLine('second', 242)].join('\n');
  assert.match(key, /^v1:cause:[a-f0-9]{64}$/);
  assert.equal(fingerprint(repeated, { ...run, id: 13 }, { ...job, id: 46 }), key);
  assert.notEqual(fingerprint(repeated, { ...run, workflow_id: 9 }), key);
  assert.notEqual(fingerprint(repeated, run, { ...job, name: 'build (jazzy)' }), key);
  assert.notEqual(fingerprint(errorLine('first', 224, 'error: missing return statement')), key);
});

test('ambiguous output and logs outside failed steps get a job-specific key', () => {
  const generic = '2026-12-17T04:59:40.000Z Process completed with exit code 1.';
  const unknown = fingerprint(generic);
  assert.match(unknown, /^v1:occurrence:[a-f0-9]{64}$/);
  assert.equal(fingerprint(null), unknown);
  assert.equal(fingerprint(errorLine('first', 224).replace('04:59:30', '04:57:30')), unknown);
  assert.notEqual(fingerprint(generic, run, { ...job, id: 46 }), unknown);
});

test('the issue contains the complete report and lookup matches only bot-created issues', async () => {
  const report = '# Diagnosis\n\n```text\nexample diagnostic\n```\n\n## Next steps\nCheck the build.';
  const { body } = issueDetails({ key, jobName: job.name, report, runUrl, diagnosisUrl: 'https://github.com/ros-drivers/joystick_drivers/actions/runs/55' });
  assert.ok(body.startsWith(`<!-- ros-ci-failure:${key} -->\n`));
  assert.ok(body.endsWith(report + '\n'));
  assert.ok(body.includes(runUrl));

  const tracked = { user: bot, body, state: 'closed', number: 23 };
  const listForRepo = () => {};
  const github = {
    rest: { issues: { listForRepo } },
    paginate: {
      async *iterator(endpoint, options) {
        assert.equal(endpoint, listForRepo);
        assert.deepEqual(options, { ...repo, state: 'all', creator: bot.login, per_page: 100 });
        yield { data: [{ ...tracked, user: { login: 'contributor' } }, { ...tracked, pull_request: {} }] };
        yield { data: [tracked] };
      },
    },
  };
  assert.equal(await findTrackedIssue(github, repo, key), tracked);
  assert.equal(await findTrackedIssue(github, repo, fingerprint(null)), null);
});

test('a repeat comments once with the CI job and issue links while the PR revision is current', async () => {
  const comments = [];
  const headSha = '1'.repeat(40);
  const pr = { state: 'open', head: { sha: headSha } };
  const github = {
    rest: {
      pulls: { get: async () => ({ data: pr }) },
      issues: {
        listComments() {},
        async createComment({ issue_number: number, body }) {
          assert.equal(number, 7);
          comments.push({ user: bot, body });
        },
      },
    },
    paginate: { async *iterator() { yield { data: comments }; } },
  };
  const options = { key, issueNumber: 23, prNumber: 7, headSha, runId: 12, jobId: 45, serverUrl: 'https://github.com' };
  assert.equal(await linkRepeat(github, repo, options), true);
  assert.ok(comments[0].body.includes(runUrl));
  assert.match(comments[0].body, /same failure signature tracked in #23/);
  assert.equal(await linkRepeat(github, repo, options), false);
  pr.head.sha = '2'.repeat(40);
  assert.equal(await linkRepeat(github, repo, { ...options, jobId: 46 }), false);
  assert.equal(comments.length, 1);
});

test('log redirects never receive the workflow token and expired or oversized logs have no signature', async () => {
  const logUrl = 'https://storage.example/temporary';
  const options = { apiUrl: 'https://api.github.com', repo, jobId: 45, token: 'example-token' };
  const log = await readJobLog({
    ...options,
    async fetchImpl(url, init) {
      if (url === logUrl) {
        assert.equal(init.headers, undefined);
        return new Response('test log');
      }
      assert.equal(url, 'https://api.github.com/repos/ros-drivers/joystick_drivers/actions/jobs/45/logs');
      assert.equal(init.headers.Authorization, 'Bearer example-token');
      assert.equal(init.redirect, 'manual');
      return Response.redirect(logUrl, 302);
    },
  });
  assert.equal(log, 'test log');
  assert.equal(await readJobLog({ ...options, fetchImpl: async () => new Response(null, { status: 404 }) }), null);
  assert.equal(await readJobLog({ ...options, fetchImpl: async () => new Response(new Uint8Array(8 * 1024 * 1024 + 1)) }), null);
});
