# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.1] - 2026-04-05

### Changed

- Hide poster and thumbnail preview surfaces until their images load successfully
- Default the player container and video background to black to avoid white framing when media artwork is unavailable

## [1.0.0] - 2026-04-05

### Added

- Initial public release of `@wurathh/player-core`
- Vanilla TypeScript player with custom UI and exported type definitions
- ESM, CommonJS, CSS, and declaration builds
- Single-source and multi-quality source list support
- Optional HLS support via `@wurathh/player-core/hls`
- Subtitle, chapter, and multiple audio track support
- Keyboard controls, auto-hide controls, fullscreen, and Picture-in-Picture
- Live playback handling and live-edge controls
- Persistent volume, mute, and optional speed state
- Player event API with typed event names and payloads
- Built-in locales for `ar`, `de`, `en`, `es`, `fr`, `hi`, `it`, `ja`, `ko`, `nl`, `pt`, `ru`, `tr`, and `zh`
- `locale: "auto"` browser-aware locale resolution
- `translations` support for partial overrides on the active locale
- `customLocales` support for user-defined locales such as `fr`
- Locale-level `numbers` maps for digit localization such as Arabic-Indic and Devanagari numerals
- Locale-aware number rendering for time, percentages, speed, and quality labels

### Developer Experience

- Public API exports for player types, locale types, config types, and event types
- Type-safe locale schema split into per-locale source files
- Build validation through `bun run typecheck` and `bun run build`
