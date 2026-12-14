---
kind: upgrade-guide
description: "`@deepseek-ai/dsh-session-store`'s root entry stops exporting its log folds, log reader, plugin-record reader, preparation wrapper, header helpers, and `Session` class; four of them now come from `@deepseek-ai/dsh-session`."
---

# `@deepseek-ai/dsh-session-store` entry exports reduced

English | [中文](guide.zh.md)

## Change

In 0.2.3-alpha.4, the root entry of `@deepseek-ai/dsh-session-store` exported the plugin and, beside it, eight values that read or construct a Session log: `foldSurface`, `validateSessionLog`, `pluginRecordOf`, `SessionPreparation`, `canonicalHeader`, `headerEquals`, the `Session` class, and `appendPluginRecord`. The entry now exports the plugin surface only: the default `SessionStore` and the `Session` interface type.

Four of them live in `@deepseek-ai/dsh-session`, the library that declares the session format: `foldSurface` with `SurfaceManager`, `validateSessionLog` with `replaySurfaceEvents`, `pluginRecordOf`, and `SessionPreparation` with `SessionPreparationOptions`. That package is already a peer of every package that reads Session data, so most imports change their specifier and nothing else.

The other four are now package-internal modules of `@deepseek-ai/dsh-session-store`: `canonicalHeader` and `headerEquals` in `src/request-header.ts`, the `Session` class in `src/session.ts`, and `appendPluginRecord` in `src/plugin-record.ts`. `Session` remains exported as a type; a program that constructed a detached Session with `Session.fromData(data, options)` must obtain a Session another way. `appendPluginRecord` was already restricted to experimental first-party packages, so no external plugin may call it.

External plugins that import any of the eight names from `@deepseek-ai/dsh-session-store` fail to load or type-check after upgrading. Programs that only use `ctx.sessions` are unaffected.

## Migration

1. Replace `@deepseek-ai/dsh-session-store` with `@deepseek-ai/dsh-session` in the import specifier of `foldSurface`, `SurfaceManager`, `validateSessionLog`, `replaySurfaceEvents`, `pluginRecordOf`, `SessionPreparation`, and `SessionPreparationOptions`, and add `@deepseek-ai/dsh-session` to the plugin's `peerDependencies` when it imports one of them at run time.
2. Keep `import SessionStore from '@deepseek-ai/dsh-session-store'` for the plugin row and for `ctx.sessions`; import the `Session` type from `@deepseek-ai/dsh-session`.
3. Replace `Session.fromData(data, options)` with `ctx.sessions.prepare(data, options)` when a store-owned, unentered Session is enough. In tests that need a Session value with no store, use `createSyntheticSession` or `createUnpublishedSession` from `@deepseek-ai/dsh-agent-loop-testkit`.
4. Import `canonicalHeader` and `headerEquals` from `@deepseek-ai/dsh-session-store/src/request-header.ts` in first-party code, or read the current `request/header` event yourself when a plugin needs a header from its own log.
5. Delete calls to `appendPluginRecord` and declare the events your plugin writes in `SessionEventMap` instead.
6. Run `pnpm run typecheck` and start the profile that loads the plugin, then confirm each replaced import resolves and `ctx.sessions` still provides the service.
