# Release Browser Assistant updates

Treat each completed project update as a release. Follow the release steps in [CONTRIBUTING.md](CONTRIBUTING.md) before handing the update back to the user.

1. Pick a new version and keep the extension manifest, backend, npm metadata, changelog, and release notes in sync.
2. Run the relevant tests and validate the release archives. Stage only files intended for publication. Keep credentials, local output, and unrelated changes out of the commit.
3. Work on a branch, never on `main`. `main` is protected: push the branch, open a pull request against `main`, and wait for the required checks (Extension checks, Docker smoke, Python 3.11/3.12/3.14) to pass. Direct pushes to `main` are rejected, admins included.
4. Merge the pull request (squash or rebase; linear history is required), delete the branch, then push the matching `v<version>` tag on the merged `main` commit. The tag triggers the existing Release workflow. `v*` tags are protected against deletion and force-push.
5. Wait for the workflow, verify the published GitHub Release and its downloadable assets, and give the user the release link. If publishing fails, resolve the failure where possible and report the verified status.

Push to the `personal` remote (`IrfanCodesBTW/Browser-Assistant`). The `origin` remote points at an upstream repository this account cannot push to.

Read-only questions and work the user explicitly asks to keep local do not create a release.
