# Governance

Cairntrail uses a single-maintainer model while it is pre-1.0.

- **Maintainer:** [@sauravGit](https://github.com/sauravGit). Decides roadmap, reviews and merges.
- **Decisions** are recorded as Architecture Decision Records in [docs/adr/](docs/adr/).
  Anyone may propose an ADR through a pull request.
- **Merges** require a passing CI run and an approving review from a maintainer.
  Automation (including the `agent-fix` workflow) may open draft pull requests but never merges.
- **Releases** are cut by the maintainer through release-please. Each external publish
  (Marketplace, Open VSX, Homebrew) runs in a GitHub environment that requires the
  maintainer's approval, and only for the tag named in `RELEASE_APPROVED_TAG`.
- **Conduct reports** go privately through the Security tab, as the Code of Conduct says.
- **New maintainers** are invited after sustained, high-quality contributions.

Conduct is governed by the [Code of Conduct](CODE_OF_CONDUCT.md).
