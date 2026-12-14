---
kind: upgrade-guide
description: "The native and PTC tool-registry plugin entries stop exporting their registry classes."
---

# Import `NativeToolRegistry` from `dsh-tools/pipeline` and mount the PTC plugin for a program root

English | [中文](guide.zh.md)

## Change

`@deepseek-ai/dsh-tool-registry-native` and `@deepseek-ai/dsh-tool-registry-ptc` now export only what the Loader loads: `name`, `inject`, `apply`, and, for the PTC package, the `Config` schema and its error types.

- `NativeToolRegistry` is no longer re-exported by `@deepseek-ai/dsh-tool-registry-native`. The class is unchanged and stays published from `@deepseek-ai/dsh-tools/pipeline`, the module that defines it.
- `PtcToolRegistry` is no longer exported by `@deepseek-ai/dsh-tool-registry-ptc`; it is internal to that package. Mounting the plugin still installs the `run_code` root, and `Config` stays exported for limit validation.
- A composition can no longer construct a second, named PTC registry and include it with `ctx.tools.include()`. Only the plugin's `run_code` root is available.

Affected: plugins and host integrations that imported either class from these package entries.

## Migration

1. Replace `import { NativeToolRegistry } from '@deepseek-ai/dsh-tool-registry-native'` with `import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'`. Constructing it, registering entries on it, and passing it to `ctx.tools.setRoot()` are unchanged.
2. Replace `new PtcToolRegistry(ctx, { name, ... })` followed by `ctx.tools.include(...)` with the `@deepseek-ai/dsh-tool-registry-ptc` row, which installs the `run_code` root in the mounting scope; keep `config` on that row. A custom `name`, `description` or fixed `runtime` has no published replacement: the root resolves its runtime through `ctx.ptcRuntime`.
3. Keep `import { Config } from '@deepseek-ai/dsh-tool-registry-ptc'` for call-allowance validation; `PtcToolRegistry.Config` is gone with the class.
4. Run `pnpm run typecheck` to confirm no import of a removed export remains.
