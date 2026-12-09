# Bundles and Host plugins

A bundle is a package whose `package.json` declares `dsh.bundle.patch`; the YAML patch inserts plugin entries. Give the package and rows unique names; use the Loader's existing YAML syntax, including `!!js` where expressions are needed. Read an existing patch before editing it: a matching override replaces the complete `config`.

## Manifest

A Host-only bundle needs no dependencies, install scripts, or build tool:

```json
{
  "name": "@local/my-plugin",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "exports": { ".": "./index.js" },
  "dsh": { "bundle": { "patch": "./cordis.patch.yml" } }
}
```

`cordis.patch.yml`:

```yaml
- insert:
    - id: my-plugin
      name: '@local/my-plugin'
      config: {}
```

To declare the DSH versions the bundle supports in `engines.dsh`, read `references/dsh-version.md` first.

## Display metadata and icon

Settings reads no plugin inventory, so display metadata informs the profile's own composition and any later tooling: `meta.title`, `meta.description`, and the exported icon are validated by the metadata reader without activating the plugin. Complete this checklist before installation:

- Write a recognizable title and a description of the capability in `locale/en.json` under `meta.title` and `meta.description`. Add the same fields for the user's language and other supported locales, such as `locale/zh.json`; do not leave template copy unrelated to the delivered plugin. Write English titles and other UI labels in sentence case: capitalize only the first word and proper nouns, as in `Git worktrees`.
- Keep functionality, usage, and essential limitations in `meta.description`, including where to find or trigger the capability with exact UI labels. State only behavior you implemented and verified.
- Create an original icon or use artwork whose license permits redistribution, retaining any required attribution. Read `references/artwork.md` before drawing or revising an icon.
- Export `./locale/*.json` and `./icon`; retain existing runtime exports. Keep the patch, locales, icon, and every runtime file in `files`, updating it whenever you add modules or assets. For a packed or published bundle, verify the actual packed file list. Local directory installation links the checkout instead, so check the files directly; `files` does not filter a linked directory.
- Check that the icon is a valid image of the declared format and satisfies the path and size limits below. An accepted filename alone does not establish that its bytes render.

For example, the locale file contains:

```json
{ "meta": { "title": "My decoration", "description": "Draws a badge under the composer." } }
```

```json
{
  "exports": { "./locale/*.json": "./locale/*.json", "./icon": "./icon.svg" },
  "files": ["index.js", "cordis.patch.yml", "locale/*.json", "icon.svg"]
}
```

A package-root plugin may instead declare a top-level `icon` in `package.json`; it takes priority over `./icon` and is a path relative to the manifest directory. A subpath plugin such as `my-plugins/search` is not a package and never reads a `package.json`; it exports `./search/locale/*.json` and `./search/icon` instead. Icons may be SVG, PNG, JPEG, or WebP up to 256 KiB and must stay inside the package; absolute paths, URLs, and symlinks leaving it are rejected. Missing fields of a package-root plugin fall back to `package.json` `name` and `description`; malformed metadata produces a diagnostic and keeps the valid text.

After installation, verify the resources the metadata reader accepts, in English and the user's locale where supplied, and that the icon decodes. Without browser control, inspect the installed resources and report that rendered display remains unverified; do not claim visual success from installation alone.

An existing plugin's metadata may remain unchanged when it still describes the requested result. A disposable test fixture or an explicitly requested metadata-free package may omit resources, but explain each omission in the delivery report.

## Host plugin export forms

`index.js` exports one of these forms; do not mix them:

- `export function apply(ctx, config) {}` with optional `export const inject = ['tools']` and `export const Config`.
- A service class as the default export.

Register every resource inside `apply` with `ctx.effect` or `ctx.on` and return its cleanup. A plugin that declares `Config` validates the row's `config` at activation; before writing an installed plugin's `config`, read its schema from `Config.listConfigs` through `cordis_inspect`, following `$defs` references, or from the owning package's README and source when inspection is unavailable.

## Persist your own configuration

Read `references/configuration.md` before saving plugin configuration or credentials.

## Install, enable, and observe

Add the package's rows to the profile composition and restart; a package outside the workspace is installed with `pnpm add` in the profile directory. Approve build scripts only after the user explicitly approves them. Preserve startup failures; report success only after observing the requested capability.

`cordis_inspect` returns a provider directory whose Config entries report `tree`, `inactive`, `absent`, `unsupported` or `schema`; a plugin whose `apply` failed keeps its fiber and still reports its Config. With HMR, a package whose files changed on disk, including the directory a profile links, reloads at the next profile recomposition without a restart. A changed module the process entry point imported statically stays pending with reason `host-module` and logs `changed modules keep running their previous code until a restart: …`; a recomposition that cannot compare the loaded files, or that runs in a thread keeping no ES module cache, logs `restart required: module-comparison` instead, and a moved package whose publication is rejected returns `package-moved`. Either way the change is not live until the process restarts. After the change reaches the profile, exercise the capability; a Client bundle whose `client.js` changed reaches open pages through Client HMR. Do not infer updated browser code from an unchanged slot id.
