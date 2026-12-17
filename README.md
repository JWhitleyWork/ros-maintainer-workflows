# ROS Maintainer Workflows

This repository hosts independent reusable GitHub Actions workflows for ROS maintainers. Enable the repository actions you need. Each action has its own event caller and passes through to the implementation hosted here.

| Action | Reusable workflow | Caller example | Trigger |
|---|---|---|---|
| Issue triage | [issue-triage.yml](.github/workflows/issue-triage.yml) | [Caller](examples/issue-triage.yml) | A new issue opens. |
| PR review | [pr-review.yml](.github/workflows/pr-review.yml) | [Caller](examples/pr-review.yml) | One selected CI workflow completes for a PR, including a fork PR. |
| CI failure diagnosis | [ci-failures.yml](.github/workflows/ci-failures.yml) | [Caller](examples/ci-failures.yml) | A selected CI workflow fails or times out. |
| ROS 2 package CI | [ros2-ci.yml](.github/workflows/ros2-ci.yml) | [Caller](examples/ros2-ci.yml) | A push or pull request starts a build and test against a prebuilt ROS image. |

## Install the actions you need

Put the event callers you want in the adopting repository's default branch. The caller declares its local events, token permissions, inputs, and credential. Pin each `uses:` reference to a release or commit SHA. The gh-aw instructions, provider implementations, and the ROS build and test jobs stay here.

- **Issue triage.** The optional `labels` input is a comma-separated allowlist of existing repository labels the agent can suggest. The default is `bug, enhancement, question`.
- **PR review.** Set `workflow_run.workflows` to one CI workflow name and `review_workflow` to that workflow's repository-relative path. Choose a check that runs on every PR revision. To cover a draft becoming ready without a new push, configure the chosen CI workflow to run on `ready_for_review`.
- **CI failures.** Set `workflow_run.workflows` to the CI workflow names you want to monitor. Pass the corresponding repository-relative paths as a JSON array in `ci_workflows`. Diagnosis supports default-branch and pull-request runs, including forks.
- **ROS 2 package CI.** If you need package CI, use its separate caller. By default it builds and tests the workspace against Jazzy in a published ROS Tooling `ros-base` image. Pass a JSON `matrix` with an `include` list of `distro` and `image` pairs for other distributions. The optional `packages` input accepts whitespace-separated ROS package names.

The PR review and CI failure inputs match the included package CI caller by default. Repositories that already have CI can point those two callers at their existing checks.

## Configure inference

Set `ROS_MAINTAINER_ENGINE` in the caller repository to select a provider. Set `ROS_MAINTAINER_MODEL_API_KEY` to that provider's credential. The supplied caller also reads `OPENAI_API_KEY` as its default Codex credential.

| Engine | Credential |
|---|---|
| `codex` | OpenAI API key. gh-aw authentication uses separate API billing from ChatGPT subscription sign-in. |
| `claude` | Anthropic API key. |
| `gemini` | Google AI Studio API key. With the pinned gh-aw release the separate detection job uses Codex. Also provide `OPENAI_API_KEY` to the caller's `detector_api_key` secret. |
| `copilot` | A GitHub Copilot inference token configured according to the gh-aw instructions. |

[gh-aw engine and authentication guide](https://github.github.com/gh-aw/reference/auth/)

For Codex, set the caller repository's Actions variable `GH_AW_MODEL_AGENT_CODEX` to override the main agent's model. Use `gpt-6.2-sol` to select GPT-6.2 Sol with an OpenAI API key that has access to it. [gh-aw model routing](https://github.github.com/gh-aw/reference/model-routing/)

The shared package CI uses [action-ros-ci](https://github.com/ros-tooling/action-ros-ci) and rosdep to install binary dependencies and runs colcon for the repository packages.

## Outputs and controls

- The issue agent posts one advisory comment. Maintainers own labels and issue state.
- The PR agent posts one COMMENT review for the exact head SHA. It reports findings or explicitly says when missing evidence prevented a complete review. Closed, stale, and already-reviewed revisions can be skipped without posting. The shared workflow uses run metadata to associate fork results with the PR. Its read-only GitHub tools can read untrusted patches in the calling repository. The publication job requires successful threat detection.
- CI diagnosis checks each failed job against open and closed bot-created tracking issues before invoking the model. The versioned key combines the CI workflow, job name (including matrix values), failed steps, and recognizable log errors. Keep the `<!-- ros-ci-failure:... -->` marker at the start of the issue body to preserve tracking. When the logs lack a reliable signature, the workflow uses a key for that individual job run.
- A match skips the model and adds one comment per failed job on its current open PR, with links to the job and tracking issue. A new diagnosis opens a tracking issue after successful threat detection and puts the full `ros-ci-report.md` in its body. The report is also available as a run artifact.
- A fix that applies independently to the default branch can become a draft PR after successful threat detection. For contributor-specific failures, the diagnosis explains the change in the report. The shared workflow skips runs on its own fix branches. [GitHub workflow rules for Actions-created PRs](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)

The relay reads GitHub metadata without executing fork code or loading its artifacts. Test code runs in the normal PR CI job. Scope the model credential to inference. Agent jobs use read-only GitHub access, and gh-aw's output jobs apply the bounded writes.

Set `ROS_MAINTAINER_ENABLED=false` to pause the three maintainer actions or `GH_AW_POLICY_ALLOW_CREATE_PULL_REQUEST=false` to pause draft fixes while keeping diagnosis.

## Rebuild the workflow locks

Use gh-aw v1.4.8. Edit the three Markdown sources, then compile all hosted provider variants. The sources use `inlined-imports: true` so a caller can render each prompt from the compiled workflow without a local copy of the Markdown.

```sh
python3 scripts/compile-workflows.py
```

The ROS-specific guidance draws on [ros2-agent-kit](https://github.com/fujitatomoya/ros2-agent-kit).
