'use strict';

const { createHash } = require('node:crypto');
const { stripVTControlCharacters } = require('node:util');

const BOT = 'github-actions[bot]';
const MAX_LOG_BYTES = 8 * 1024 * 1024;
const MAX_SIGNATURES = 20;
const FAILED = new Set(['failure', 'timed_out']);
const TIMESTAMP = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z)\s+/;

function stablePath(location, repositoryName) {
  const normalized = location.replaceAll('\\', '/');
  const prefix = `/${repositoryName}/`;
  const offset = normalized.lastIndexOf(prefix);
  return offset === -1 ? normalized : normalized.slice(offset + prefix.length);
}

function signalFor(line, repositoryName) {
  const compiler = line.match(/^(.+\.(?:c|cc|cpp|cxx|h|hh|hpp|hxx)):\d+(?::\d+)?:\s+(?:fatal )?error:\s+(.+)$/i);
  if (compiler) return ['compiler', stablePath(compiler[1], repositoryName), compiler[2]];

  const rosdep = line.match(/^([\w.-]+):\s+No definition of \[([^\]]+)\] for OS version \[([^\]]+)\]$/);
  if (rosdep) return ['rosdep', ...rosdep.slice(1)];

  const checkout = line.match(/^Could not checkout ref ['"]([^'"]+)['"]:\s+fatal: invalid reference:/);
  if (checkout) return ['missing-checkout-ref', checkout[1]];

  const pytest = line.match(/^FAILED\s+(\S+?\.py::\S+)\s+-\s+(\w+(?:Error|Exception):\s+.+)$/);
  if (pytest) return ['pytest', stablePath(pytest[1], repositoryName), pytest[2]];

  return null;
}

function jobFingerprint({ run, job, log, repositoryName }) {
  const failureSteps = (job.steps ?? []).filter(step => FAILED.has(step.conclusion));
  const windows = failureSteps
    .map(step => [Date.parse(step.started_at ?? ''), Date.parse(step.completed_at ?? '')])
    .filter(([start, finish]) => Number.isFinite(start) && Number.isFinite(finish));
  const signals = new Set();
  if (log && windows.length > 0 && windows.length === failureSteps.length) {
    for (const raw of log.split('\n')) {
      const text = stripVTControlCharacters(raw).replace(/\r$/, '');
      const match = text.match(TIMESTAMP);
      if (!match) continue;
      const timestamp = Date.parse(match[1]);
      if (!windows.some(([start, finish]) => timestamp >= start && timestamp < finish + 1000)) continue;
      const signal = signalFor(text.slice(match[0].length).trim(), repositoryName);
      if (signal) {
        const encoded = JSON.stringify(signal);
        if (encoded.length > 2048) return occurrenceFingerprint(run, job);
        signals.add(encoded);
        if (signals.size > MAX_SIGNATURES) return occurrenceFingerprint(run, job);
      }
    }
  }
  if (signals.size === 0) return occurrenceFingerprint(run, job);
  return fingerprint('cause', [
    run.workflow_id,
    job.name,
    job.conclusion,
    failureSteps.map(step => [step.name, step.conclusion]),
    [...signals].sort(),
  ]);
}

function fingerprint(kind, identity) {
  const digest = createHash('sha256').update(JSON.stringify([1, kind, ...identity])).digest('hex');
  return `v1:${kind}:${digest}`;
}

function occurrenceFingerprint(run, job) {
  return fingerprint('occurrence', [run.workflow_id, run.id, job.id]);
}

function issueMarker(key) {
  if (!/^v1:(?:cause|occurrence):[a-f0-9]{64}$/.test(key)) throw new Error('Invalid CI tracking key');
  return `<!-- ros-ci-failure:${key} -->`;
}

async function findTrackedIssue(github, repo, key) {
  const marker = `${issueMarker(key)}\n`;
  const pages = github.paginate.iterator(github.rest.issues.listForRepo, {
    ...repo, state: 'all', creator: BOT, per_page: 100,
  });
  for await (const { data } of pages) {
    const issue = data.find(item =>
      !item.pull_request && item.user?.login === BOT && item.body?.startsWith(marker)
    );
    if (issue) return issue;
  }
  return null;
}

async function linkRepeat(github, repo, { issueNumber, key, prNumber, headSha, runId, jobId, serverUrl }) {
  issueMarker(key);
  if (!prNumber) return false;
  const { data: pr } = await github.rest.pulls.get({ ...repo, pull_number: prNumber });
  if (pr.state !== 'open' || pr.head.sha !== headSha) return false;

  const marker = `<!-- ros-ci-repeat:${key}:${runId}:${jobId} -->`;
  const pages = github.paginate.iterator(github.rest.issues.listComments, {
    ...repo, issue_number: prNumber, per_page: 100,
  });
  for await (const { data } of pages) {
    if (data.some(comment => comment.user?.login === BOT && comment.body?.endsWith(marker))) return false;
  }

  // Recheck after paging through comments, since the contributor may have pushed another commit.
  const { data: current } = await github.rest.pulls.get({ ...repo, pull_number: prNumber });
  if (current.state !== 'open' || current.head.sha !== headSha) return false;
  const runUrl = jobUrl(serverUrl, repo, runId, jobId);
  const summary = key.startsWith('v1:cause:')
    ? `[This failed CI job](${runUrl}) matched the same failure signature tracked in #${issueNumber}.`
    : `[This failed CI job](${runUrl}) is already tracked in #${issueNumber}.`;
  await github.rest.issues.createComment({ ...repo, issue_number: prNumber, body: `${summary}\n\n${marker}` });
  return true;
}

function jobUrl(serverUrl, { owner, repo }, runId, jobId) {
  return `${serverUrl}/${owner}/${repo}/actions/runs/${runId}/job/${jobId}`;
}

async function readJobLog({ apiUrl, repo, jobId, token, fetchImpl = fetch }) {
  const route = `${apiUrl}/repos/${repo.owner}/${repo.repo}/actions/jobs/${jobId}/logs`;
  const response = await fetchImpl(route, {
    headers: { Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' },
    redirect: 'manual',
    signal: AbortSignal.timeout(30000),
  });
  if ([404, 410].includes(response.status)) return null;
  let stream = response;
  if (response.status === 302) {
    const location = response.headers.get('location');
    if (!location || new URL(location).protocol !== 'https:') throw new Error('Invalid CI log redirect');
    stream = await fetchImpl(location, { signal: AbortSignal.timeout(30000) });
  }
  if ([404, 410].includes(stream.status)) return null;
  if (!stream.ok || !stream.body) throw new Error(`Unable to fetch CI log for job ${jobId} (HTTP ${stream.status})`);

  let size = 0;
  const chunks = [];
  for await (const chunk of stream.body) {
    size += chunk.byteLength;
    if (size > MAX_LOG_BYTES) return null;
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function issueDetails({ key, jobName, report, runUrl, diagnosisUrl }) {
  const marker = issueMarker(key);
  const [, kind, digest] = key.split(':');
  const displayName = String(jobName).replace(/[^a-zA-Z0-9 ._()/-]+/g, ' ').trim().slice(0, 100) || 'CI job';
  const title = `[ROS CI failure] ${displayName} [${kind}-${digest.slice(0, 12)}]`;
  if (!report.trim() || report.length > 48000) throw new Error('CI report must contain between 1 and 48,000 characters');
  const body = `${marker}\n\n[Source CI job](${runUrl}) · [ROS CI diagnosis run](${diagnosisUrl})\n\nFailure key: \`${key}\`\n\n---\n\n${report}\n`;
  return { title, body };
}

module.exports = { FAILED, findTrackedIssue, issueDetails, jobFingerprint, jobUrl, linkRepeat, readJobLog };
