# Contributing to Cairntrail

Thanks for helping. A few rules keep the project trustworthy.

## Ground rules

- **Never commit real transcripts.** Fixtures are synthetic. Upstream format fixtures
  are copied with attribution (see `THIRD_PARTY_NOTICES.md`).
- **Every claim about a third-party client** (file locations, payload fields, hooks,
  versions) cites the source file or official doc it was verified against in
  `docs/validation/`, with one of: documented, source-reviewed, fixture-tested, live-verified.
- **Scope is sacred.** Changes to `admission.ts` or `projects.ts` need property tests,
  and the mutation score must not drop.

## Development

```sh
pnpm install --frozen-lockfile
node scripts/fetch-deja.mjs     # pinned engine, checksum and provenance verified
pnpm build && pnpm test
pnpm lint
```

Requirements: macOS 15 or newer, Node.js 26.14.0 (see `.node-version`), pnpm 12.26.0.

## Commits and pull requests

- [Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`, `docs:`,
  `test:`, `refactor:`, `ci:`, `chore:`. Breaking changes use `!` or a `BREAKING CHANGE:` footer.
- One logical change per pull request, with tests. CI must pass on both macOS architectures.
- Pull requests need an approving review. Nobody pushes to `main` directly.

## Adding an agent adapter

Implement `SourceAdapter` in `packages/core/src/adapters/`, add it to `ADAPTERS`, add
format fixtures and a contract test, and a validation page in `docs/validation/`.
