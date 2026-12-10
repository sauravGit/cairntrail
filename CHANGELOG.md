# Changelog

## [0.3.1](https://github.com/sauravGit/cairntrail/compare/v0.3.0...v0.3.1) (2026-12-10)


### Bug Fixes

* **release:** write bare filenames to checksums.txt and accept ./ and * in consumers ([3c0e40e](https://github.com/sauravGit/cairntrail/commit/3c0e40ea4845991d0a5af2e32ecb64343f465e59))

## [0.3.0](https://github.com/sauravGit/cairntrail/compare/v0.2.1...v0.3.0) (2026-12-10)


### Features

* **agent-fix:** add config, published schemas and model-family guard ([984e90d](https://github.com/sauravGit/cairntrail/commit/984e90dc815c4a75cd8aa1cded6d6f8957a7fd9b))
* **agent-fix:** add entry and round workflows, workflow policy tests and lint job ([7092b66](https://github.com/sauravGit/cairntrail/commit/7092b66b2578dc756d81208717a49039c808b0e3)), closes [#17](https://github.com/sauravGit/cairntrail/issues/17)
* **agent-fix:** add patch analysis, path policy, decision, ledger and trusted CLI ([8a31eef](https://github.com/sauravGit/cairntrail/commit/8a31eef0e36ce01629efc5d0ac038492dc979d20))
* **agent-fix:** sanitize Fixer answers, scan added lines for secrets, record rounds ([a9190ed](https://github.com/sauravGit/cairntrail/commit/a9190edcab41e23c2383ad7ca5cc70106152ddcf))


### Bug Fixes

* **ci:** clear actionlint and zizmor findings in existing workflows ([8cc459b](https://github.com/sauravGit/cairntrail/commit/8cc459bd7d5f4f77ee17a7b2880e9017103efe92)), closes [#20](https://github.com/sauravGit/cairntrail/issues/20)
* **ci:** quote the remaining release glob for shellcheck ([16f907c](https://github.com/sauravGit/cairntrail/commit/16f907c37f333d10fb8fee841860e6f02cbee38f)), closes [#20](https://github.com/sauravGit/cairntrail/issues/20)
* **cli:** report only the content a returned handoff carries ([2b941f1](https://github.com/sauravGit/cairntrail/commit/2b941f1b2c0cb7c7167c80285f3f33e7be114099)), closes [#32](https://github.com/sauravGit/cairntrail/issues/32)
* **cli:** verify inspect --consumer against the delivery receipt ([3286c1d](https://github.com/sauravGit/cairntrail/commit/3286c1d385983d94116d712860be1b1cb84d0ec0)), closes [#31](https://github.com/sauravGit/cairntrail/issues/31)
* **core:** refresh per conversation, report stale claims, pin delivered text ([c71e7ec](https://github.com/sauravGit/cairntrail/commit/c71e7ecfd2d81e5439b416239ed29fc474b2aa61))
* **core:** report stale earlier claims in the change summary when new items also arrive ([af513d7](https://github.com/sauravGit/cairntrail/commit/af513d74296b7cb4792cbfdb4e4e223dfa4ee8de)), closes [#28](https://github.com/sauravGit/cairntrail/issues/28)
* **core:** terminate or repair a torn ledger tail before acknowledging a publication ([22f290b](https://github.com/sauravGit/cairntrail/commit/22f290b54a23d6635d80fd8fd373b77837f572a9)), closes [#30](https://github.com/sauravGit/cairntrail/issues/30)

## [0.2.1](https://github.com/sauravGit/cairntrail/compare/v0.2.0...v0.2.1) (2026-12-09)


### Bug Fixes

* **site:** give diagram edge labels AA contrast in the dark theme ([af681ea](https://github.com/sauravGit/cairntrail/commit/af681eaac4c75cfca2cc1e2d884dd808271287bf))

## [0.2.0](https://github.com/sauravGit/cairntrail/compare/v0.1.2...v0.2.0) (2026-12-09)


### Features

* **cli:** add inspect and label handoff sections by source ([54afc65](https://github.com/sauravGit/cairntrail/commit/54afc658c165bdfdada30404881196fa30f4d266))


### Bug Fixes

* **core:** mirror only conversation records from Claude Code transcripts ([8b9c0b0](https://github.com/sauravGit/cairntrail/commit/8b9c0b03ef37eb8663f3a20a952dbb920b8504ac))
* **core:** serialize stale lock breakers on an exclusive side file ([2bdcfe3](https://github.com/sauravGit/cairntrail/commit/2bdcfe30c3f85489195fcfc33889fc2d8e2ccafd))
* **release:** make the Homebrew formula pass brew audit; add extension links ([0f32140](https://github.com/sauravGit/cairntrail/commit/0f321405da295d695cd4659b11b793bcac9f2f28))
* resolve CodeQL file-system race and escaping warnings ([109c86b](https://github.com/sauravGit/cairntrail/commit/109c86b5978ce503abdf40de96fb194328eaa672))

## [0.1.2](https://github.com/sauravGit/cairntrail/compare/v0.1.1...v0.1.2) (2026-12-09)


### Bug Fixes

* **core:** break stale locks without deleting a fresh one ([01d9922](https://github.com/sauravGit/cairntrail/commit/01d992240e8779caaf6ba4ef28d156299c9d3024))
* **docs:** link versioned docs absolutely and build them with current tooling ([7f262c0](https://github.com/sauravGit/cairntrail/commit/7f262c0b72d6bf90569ba1275358a0ece2ad9f13))

## [0.1.1](https://github.com/sauravGit/cairntrail/compare/v0.1.0...v0.1.1) (2026-12-09)


### Bug Fixes

* **installer:** never replace the original backup on re-install ([a641d2d](https://github.com/sauravGit/cairntrail/commit/a641d2d83dfd935e50d6ab78034be96f943e86ef))

## [0.1.0](https://github.com/sauravGit/cairntrail/compare/v0.1.0...v0.1.0) (2026-12-08)


### Features

* continuity core, scoped MCP server, CLI and loopback monitor ([8f6d0f8](https://github.com/sauravGit/cairntrail/commit/8f6d0f827a545f08a4a7d3f5922c2be08df62cd8))
* docs site, project page, E2E, supply-chain and release workflows ([39475a2](https://github.com/sauravGit/cairntrail/commit/39475a253677e57653669431225d0fbe57ec6914))
* macOS installer and uninstaller, brand kit, design handoff, mutation testing ([e75a289](https://github.com/sauravGit/cairntrail/commit/e75a289d89ec9355dacb1711b8da67355e25b20c))
* **vscode:** extension with scoped MCP provider, status bar, sidebar and commands ([5304afa](https://github.com/sauravGit/cairntrail/commit/5304afa09b24a867569e4fdac3ac5b9800c78820))
* **vscode:** extension with scoped MCP provider, status bar, sidebar and commands ([c03e3d0](https://github.com/sauravGit/cairntrail/commit/c03e3d019a53502bbd9caa571556b7ef43dc0d11))


### Bug Fixes

* **core:** keep sanitized evidence of client-deleted transcripts within retention ([7018685](https://github.com/sauravGit/cairntrail/commit/70186859500e5f20c71053e3c58ab72460378496))

## Changelog

All notable changes are recorded here by release-please from Conventional Commits.
This project follows [Semantic Versioning](https://semver.org/).
