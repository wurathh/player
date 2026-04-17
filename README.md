# Wurathh Player Monorepo

This repository contains the Wurathh player packages:

- `@wurathh/player-core` for the framework-agnostic player runtime
- `@wurathh/player` for the React wrapper
- `@wurathh/player-svelte` for the Svelte wrapper

## Packages

- [packages/core](https://github.com/wurathh/player/tree/main/packages/core)
- [packages/react](https://github.com/wurathh/player/tree/main/packages/react)
- [packages/svelte](https://github.com/wurathh/player/tree/main/packages/svelte)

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
