# ROS Maintainer Workflows

Reusable GitHub Agentic Workflows for ROS repositories. The agents comment on new issues, review ready pull requests, and diagnose failed package CI. When a small CI fix applies to the default branch, diagnosis can open a draft pull request. Standard GitHub Actions run the ROS package checks.

## Install

1. Add a project-scoped OpenAI API key as the caller repository's Actions secret `OPENAI_API_KEY`. The checked-in workflows use gh-aw's Codex engine with OpenAI API billing. See [gh-aw Codex authentication](https://github.github.com/gh-aw/engines/codex/).
2. Copy [ros-maintainer.yml](examples/ros-maintainer.yml) and [ros-maintainer-pr-signal.yml](examples/ros-maintainer-pr-signal.yml) into the default branch's `.github/workflows/` directory. Keep the signal name and path in sync with its caller. Review the pinned release, the issue label allowlist, and the CI names and paths in both the trigger and job filter.
3. Point the caller at existing ROS package CI or install [ros2-ci.yml](examples/ros2-ci.yml). Configure each distro with a matching prebuilt image. The example uses a ROS Tooling `ros-base` image, resolves released dependencies with rosdep, and builds and tests the repository packages with [`action-ros-ci`](https://github.com/ros-tooling/action-ros-ci). For an unreleased dependency, configure an explicit source overlay.
4. Verify that the caller repository's Actions settings permit the gh-aw runtime and draft PR creation. Land the caller files on the default branch. Set the repository variable `ROS_MAINTAINER_ENABLED=false` to pause the agent jobs, or `GH_AW_POLICY_ALLOW_CREATE_PULL_REQUEST=false` to pause draft creation while keeping diagnosis.

### Use another model provider

The three Markdown files in `.github/workflows/` define the workflow rules. Install them in your repository with an engine such as Claude, Gemini, Copilot, or Codex. See the [gh-aw engine and authentication guide](https://github.github.com/gh-aw/reference/auth/).

```sh
gh aw add --engine claude JWhitleyWork/ros-maintainer-workflows@v0.1.0
```

Point each of the three agent jobs in the caller at its local workflow, such as `./.github/workflows/ros-pr-review.lock.yml`. Replace the `OPENAI_API_KEY` mapping with the selected engine's Actions secret, such as `ANTHROPIC_API_KEY` or `GEMINI_API_KEY`. Keep the resolver pinned to the public baseline. In an existing installation, change `engine:` in the Markdown files and run `gh aw compile` to regenerate the locks. Store credentials as Actions secrets.

## Events and outputs

- **New issue.** One advisory comment suggests labels, likely duplicates, or up to three relevant missing details. Maintainers apply labels and decide whether to assign or close the issue.
- **Ready PR.** A metadata-only workflow completes on open, reopen, update, or ready for review. The trusted relay resolves the unique open PR at that head SHA, including for forks. The agent reads the diff through GitHub and can submit one COMMENT review tied to the SHA.
- **Failed CI.** An allowlisted failed or timed-out workflow can trigger diagnosis for default-branch runs and PRs, including fork PRs after upstream CI runs. The diagnosis is a run artifact. For an independently applicable fix, the agent can propose a draft on the caller's default branch within the package manifest, CMake, and test allowlist. For problems specific to a contributor's patch, the report describes the change for the contributor to make. The relay ignores draft-fix branches. GitHub may require a maintainer to approve standard CI on an Actions-created PR. [GitHub workflow trigger rules](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)

The relay reads workflow-run metadata without checking out fork code or loading upstream artifacts. Normal PR CI executes contributor code with the permissions declared in the CI job. The included CI example uses only `contents: read`. Agent jobs have read-only GitHub access. Separate gh-aw safe-output jobs apply bounded comments, reviews, and draft PRs. Draft fixes are subject to ordinary human review and branch rules.

## Rebuild the workflow locks

Use gh-aw v1.4.8 and the pinned runtime revision.

```sh
gh aw compile --action-mode action --action-tag 77d9990c6365a3aec005be071518ac236abafce5
```

The ROS-specific guidance draws on [ros2-agent-kit](https://github.com/fujitatomoya/ros2-agent-kit).
