---
title: "ADR 0005: Astro Starlight for the docs site"
description: Why the docs and project page use Starlight on GitHub Pages.
---

Status: accepted, 2026-12-08.

Requirements: static output for GitHub Pages, built-in search that works offline (no hosted
search service), light and dark themes with a system default, accessible navigation, Markdown
sources that also read well on GitHub, and a custom landing page.

Starlight (0.43.2 on Astro 7.4.14) provides Pagefind search at build time, a theme switcher
with system default, accessible defaults, and lets a plain Astro page serve as the landing page
with the same tokens. Docusaurus and VitePress were considered; both work, but Starlight's
search needs no external service and its theming maps directly onto CSS variables.

The canonical Markdown stays in `docs/` and is copied into the site at build time.

**Versioned docs**: each release deploys its docs to `/<version>/` and `latest` to the root; the
release workflow keeps the previous versions' directories in the Pages artifact. The
`starlight-versions` plugin was evaluated and not used, because it snapshots content into the
repository on every release.
