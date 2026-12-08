# Governance

Cairntrail uses a single-maintainer model while it is pre-1.0.

- **Maintainer:** [@sauravGit](https://github.com/sauravGit). Decides roadmap, reviews and merges.
- **Decisions** are recorded as Architecture Decision Records in [docs/adr/](docs/adr/).
  Anyone may propose an ADR through a pull request.
- **Merges** require a passing CI run and an approving review from a maintainer.
  Automation (including the `agent-fix` workflow) may open draft pull requests but never merges.
- **Releases** are cut by the maintainer through release-please and gated by protected
  GitHub environments that require manual approval.
- **New maintainers** are invited after sustained, high-quality contributions.

Conduct is governed by the [Code of Conduct](CODE_OF_CONDUCT.md).
