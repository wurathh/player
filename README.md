# Wurathh Player Monorepo

This repository contains the Wurathh player packages:

- `@wurathh/player-core` for the framework-agnostic player runtime
- `@wurathh/player` for the React wrapper
- `@wurathh/player-svelte` for the Svelte wrapper

## Packages

- [packages/core](/home/wurathh/Desktop/player/core/packages/core)
- [packages/react](/home/wurathh/Desktop/player/core/packages/react)
- [packages/svelte](/home/wurathh/Desktop/player/core/packages/svelte)

## Development

```bash
bun run build
bun run typecheck
```

## Release Flow

This monorepo uses Changesets for versioning and publishing.

```bash
bun run changeset
bun run version-packages
bun run release
```

The public packages are versioned together:

- `@wurathh/player-core`
- `@wurathh/player`
- `@wurathh/player-svelte`

To enable automated publishing on GitHub, add `NPM_TOKEN` as a repository secret.
