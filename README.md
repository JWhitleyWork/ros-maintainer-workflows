# ROS Maintainer Workflows

This repository hosts two reusable GitHub Actions workflows. [ROS Maintainer](.github/workflows/ros-maintainer.yml) routes automatic issue triage, advisory PR review, and CI diagnosis. [ROS2 Package CI](.github/workflows/ros2-ci.yml) builds and tests packages using prebuilt ROS images.

## Call the maintainer workflow

Register one small caller on the adopting repository's default branch. The [example caller](examples/ros-maintainer.yml) declares the local GitHub events, grants the GitHub token the scopes used by the shared workflow, and passes a single model credential for the default engine. All job logic and generated gh-aw workflows run from this repository. Pin the `uses:` reference to a release or its commit SHA.

For existing CI, list the relevant workflow **names** under the caller's `workflow_run.workflows`. Pass their repository-relative **file paths** as a JSON array in `ci_workflows`, and set `review_workflow` to one path that runs on every PR revision. For the included CI caller, both inputs already default to `.github/workflows/ros2-ci.yml`. GitHub registers `workflow_run` listeners from the default branch.

| Input | Default | Use |
|---|---|---|
| `review_workflow` | `.github/workflows/ros2-ci.yml` | Review ready PRs when this workflow completes, including for forks. A CI workflow must run on `ready_for_review` to review a draft that becomes ready without another push. |
| `ci_workflows` | `[".github/workflows/ros2-ci.yml"]` | Diagnose failed or timed-out workflows on this allowlist. |
| `labels` | `bug, enhancement, question` | Suggest only labels on this list that already exist in the caller repository. |
| `engine` | `codex` | Choose `codex`, `claude`, `gemini`, or `copilot`. |

### Configure inference

Set `ROS_MAINTAINER_ENGINE` in the caller repository to select a provider. Set `ROS_MAINTAINER_MODEL_API_KEY` to that provider's credential. The supplied caller also reads `OPENAI_API_KEY` as its default Codex credential.

| Engine | Credential |
|---|---|
| `codex` | OpenAI API key. gh-aw authentication uses separate API billing from ChatGPT subscription sign-in. |
| `claude` | Anthropic API key. |
| `gemini` | Google AI Studio API key. With the pinned gh-aw release the separate detection job uses Codex. Also provide `OPENAI_API_KEY` to the caller's `detector_api_key` secret. |
| `copilot` | A GitHub Copilot inference token configured according to the gh-aw instructions. |

[gh-aw engine and authentication guide](https://github.github.com/gh-aw/reference/auth/)

## Call the ROS package CI workflow

If a repository needs package CI, use the [CI caller](examples/ros2-ci.yml). Its defaults build and test the entire workspace against Jazzy in a published ROS Tooling `ros-base` image. To test other distros, pass a JSON `matrix` with an `include` list of `distro` and `image` pairs. The optional `packages` input accepts whitespace-separated ROS package names.

The shared CI runs [`action-ros-ci`](https://github.com/ros-tooling/action-ros-ci), resolves released dependencies with rosdep, and builds and tests the repository packages with colcon. Existing package CI can feed the maintainer workflow directly.

## Outputs and controls

- The issue agent posts one advisory comment. Maintainers own labels and issue state.
- The PR agent posts an advisory COMMENT review for the exact head SHA. The shared workflow uses run metadata to associate fork results with the PR and reads diffs through GitHub.
- CI diagnosis produces a run artifact. A fix that applies independently to the default branch can become a draft PR. For contributor-specific failures, the diagnosis explains the change in the report. The shared workflow skips runs on its own fix branches. [GitHub workflow rules for Actions-created PRs](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)

The relay reads GitHub metadata without executing fork code or loading its artifacts. Test code runs in the normal PR CI job. Scope the model credential to inference. Agent jobs use read-only GitHub access, and gh-aw's output jobs apply the bounded writes.

Set `ROS_MAINTAINER_ENABLED=false` to pause the maintainer workflow or `GH_AW_POLICY_ALLOW_CREATE_PULL_REQUEST=false` to pause draft fixes while keeping diagnosis.

## Rebuild the workflow locks

Use gh-aw v1.4.8. Edit the three Markdown sources, then compile all hosted provider variants.

```sh
python3 scripts/compile-workflows.py
```

The ROS-specific guidance draws on [ros2-agent-kit](https://github.com/fujitatomoya/ros2-agent-kit).
