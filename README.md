# Minority Rule

Minority Rule is a real-time, eight-round game for nine seats. This repository
contains the WU-0 foundation for a strict TypeScript monorepo. Game, server,
and UI source will be added in later work.

## Requirements

- Node.js 22.13 or later in the Node 22 release line
- pnpm 11.21 or later in the pnpm 11 release line

The repository pins the package manager in `package.json`. On an Amp orb, run
`./.agents/setup` to install the required dependencies. The setup hook is
idempotent and creates `.env.local` from `.env.example` without overwriting an
existing file.

## Workspace layout

| Path | Role |
| --- | --- |
| `apps/web` | React and Vite client placeholder |
| `apps/server` | Fastify and WebSocket server placeholder |
| `packages/shared` | Shared Zod and TypeScript contract placeholder |
| `docs/rules.md` | Match rules and information-visibility contract |

## Commands

```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm e2e
```

The checks pass with no source or tests in WU-0. The package and app scripts
are placeholders so later work can add source without changing the workspace
commands.

## Amp services

`.amp/services.yaml` declares the Vite web service and the Fastify server for
`amp orb services ensure`. The web service is the portal entry point; the API
should be reached through the web client proxy so browser requests stay on one
portal origin. The service entry points are placeholders until the matching
application source is added.

## Rules

Read [docs/rules.md](docs/rules.md) before implementing game logic. It defines
the public and secret views that both real clients and bots must follow.
