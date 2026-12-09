# AGENTS.md — GitHub Actions

`.github/workflows/ci.yml` is the only workflow in this fork. It runs a single keyless gate on pull requests, on pushes to `master`, and on manual dispatch: install, build, lint, unit tests, documentation checks, and the composition checks. Nothing in it needs a secret.

This fork serves a private LAN deployment, so it carries no release lanes, no scheduled automation, no cloud-provider end-to-end jobs, and no self-hosted runner standbys. The repository variables and rules that earlier workflows read no longer exist, and no branch rule depends on the check names of a removed workflow.

Keep the gate keyless. A check that needs a provider credential, a package registry token, or a hosted account does not belong here; run it locally instead.
