---
title: "ADR 0002: TypeScript on Node.js for Cairntrail itself"
description: Why the CLI, MCP server and monitor are TypeScript while the engine is Go.
---

Status: accepted, 2026-12-08.

The VS Code extension must be TypeScript. The official MCP SDK for TypeScript
(`@modelcontextprotocol/sdk`) is mature, and both agents' users already have Node.js. One
language for the CLI, MCP server, monitor and extension lets them share the core package and its
zod contracts, and makes the contract the same code in every surface.

Go was considered so the whole product would be one binary, but it would duplicate the
contracts in two languages and still need a TypeScript extension. The CLI is bundled with
esbuild into a single file with no runtime dependencies to install; the requirement is
Node.js 26 or later.
