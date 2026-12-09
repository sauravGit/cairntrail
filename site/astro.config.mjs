// Docs site and project page. Astro Starlight: see docs/adr/0005-docs-site.md.
import starlight from "@astrojs/starlight";
import { defineConfig, passthroughImageService } from "astro/config";
import mermaid from "astro-mermaid";
import starlightLinksValidator from "starlight-links-validator";

export default defineConfig({
  site: "https://sauravgit.github.io",
  // Versioned builds (site/scripts/build-versions.mjs) set /cairntrail/vX.Y.Z.
  base: process.env.CAIRNTRAIL_DOCS_BASE ?? "/cairntrail",
  trailingSlash: "always",
  image: { service: passthroughImageService() },
  integrations: [
    // Must come before Starlight so ```mermaid blocks are rendered (client side).
    mermaid({ theme: "neutral", autoTheme: true }),
    starlight({
      title: "Cairntrail",
      description:
        "Leave a trail for the next agent. Cross-agent continuity for Claude Code and GitHub Copilot Chat.",
      logo: {
        light: "./src/assets/logo-light.svg",
        dark: "./src/assets/logo-dark.svg",
        replacesTitle: true,
      },
      favicon: "/favicon.svg",
      social: [
        { icon: "github", label: "GitHub", href: "https://github.com/sauravGit/cairntrail" },
      ],
      // Wrap long lines so code blocks never become keyboard-inaccessible scroll regions.
      expressiveCode: { defaultProps: { wrap: true } },
      customCss: ["./src/styles/tokens.css", "./src/styles/starlight.css"],
      editLink: { baseUrl: "https://github.com/sauravGit/cairntrail/edit/main/docs/" },
      lastUpdated: false,
      plugins: [starlightLinksValidator({ errorOnRelativeLinks: false })],
      head: [
        {
          tag: "meta",
          attrs: {
            property: "og:image",
            content: "https://sauravgit.github.io/cairntrail/social-preview.png",
          },
        },
      ],
      sidebar: [
        {
          label: "Start",
          items: ["docs/problem", "docs/how-it-works", "docs/quick-start", "docs/live-acceptance"],
        },
        {
          label: "Reference",
          items: [
            "docs/architecture",
            "docs/spec/continuity-profile-v0-1",
            "docs/security",
            "docs/compatibility",
            "docs/cli",
          ],
        },
        { label: "Evidence", items: ["docs/design-decisions", "docs/design/benchmark"] },
        { label: "Validation", items: [{ autogenerate: { directory: "docs/validation" } }] },
        {
          label: "Decision records",
          collapsed: true,
          items: [{ autogenerate: { directory: "docs/adr" } }],
        },
        {
          label: "Project",
          items: [
            "docs/roadmap",
            "docs/faq",
            "docs/contributing/agent-fix-pipeline",
            "docs/contributing/agent-fix",
            "docs/contributing/agent-fix-setup",
            "docs/contributing/agent-fix-threat-model",
            "docs/contributing/agent-fix-live",
            "docs/claims",
            "docs/versions",
          ],
        },
      ],
    }),
  ],
});
