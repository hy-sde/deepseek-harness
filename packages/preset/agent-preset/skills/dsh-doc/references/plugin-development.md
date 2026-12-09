# Persistent Harness plugins

A plugin change is a package plus the composition rows that mount it: author the package in ordinary workspace files, then add its rows to the profile's `cordis.yml` or a `--patch` overlay and restart DSH. Changes affect every session in the profile and survive restart. Read `references/compositions.md` for agent preset changes.

Do not write the profile's `package.json`, create packages under `$DSH_HOME`, or run pnpm in the profile directory: each hand-made write outside the workspace needs its own approval. A workspace package that the profile already resolves needs no installation; a package outside the workspace is installed with `pnpm add` in the profile directory. A composition edit reaches the running profile on the next restart, or through HMR when it is enabled.

## Design or review

Read the applicable references and check the proposed or existing plugin against current APIs. Report design choices or findings. Do not write files, install bundles, or change profile state unless the user requests implementation.

## Enable a shipped plugin

A shipped bundle can resolve a plugin row and leave it `disabled`. The row id and its reason are in the shipped patch, `packages/bundle/*/cordis.patch.yml` in a source checkout. Write a workspace bundle whose patch overrides that row with `disabled: false` and inserts the Host rows it depends on; a source checkout's `apps/cli/config/examples/<feature>/cordis.yml` lists them for opt-in features. Packages shipped with dsh resolve from the dsh installation, so the bundle declares no dependencies on them. Add the patch to the profile composition and restart.

## Deliver a working plugin first

1. Resolve the requested result and where it appears in DSH; when the place is unclear, ask. Choose reasonable details and implement a small first version; mount it before visual refinement.
2. Discover only the APIs needed for that version. With `cordis_inspect`, omit `query` to discover the directory, then pass `query: { platform, provider, method, input }` for targeted queries; for UI, query Client `Slots.listSubTree` and the selected slot's registration options and props. Without it, read the owning package README and source as `references/locate-docs.md` describes, and report that live registration was not inspected. For anything beyond a static decoration, such as tool policy, agent context, session-derived state, or Chat rows, read `references/practices.md` before choosing the extension point; for a user action in plugin UI, also read `references/user-actions.md`.
3. Copy the matching template files into one workspace directory, or author the package, patch, and required Host/Client files there. Before installing, complete the display checklist in `references/host-plugin.md`: localized titles and descriptions, optional single-image details, an original or licensed icon, and exported resources with distribution checks where applicable. This applies to Host-only and configuration-only bundles too; adapt template text and artwork to the request. Check JavaScript syntax and the manifest, then mount the rows. Use the installed plugin as the first preview; do not create preview HTML, mock shells, design variants, screenshot scripts, or rasterizer tooling first.
4. Restart the profile, then verify in a new session and report what remained unverified. Startup diagnostics decide whether the change is live, not logs or process lists. Confirm new rows with approval-free `cordis_inspect` when available, and once the rows are active, exercise the capability or inspect the live Client registration. Verify installed display metadata and the icon using `references/host-plugin.md`. Use the connected page when available; follow `references/verification.md` for page and panel checks and unavailable browser control, and `references/user-actions.md` for user actions. Restore user state changed during testing. Report verification limits; installation and slot registration alone do not establish what the user sees.
5. For a new plugin or a change to its user experience, run the user experience review in `references/verification.md`.
6. Fix observed defects in the same plugin. When the requested result works, finish with its location, verification status, and the reason for any display-resource exception; never silently accept default artwork. Do not continue speculative variants, unrelated optional features, or mock HTML/page previews. Close any task list.

## Profile facts

`DSH_PROFILE` (profile name) and `DSH_PROFILE_DIR` (its directory, whose `node_modules` holds only profile-installed bundles) are set in every shell call of a profile-launched Harness and absent when the Harness was booted without a profile. Bash reads them as `$DSH_PROFILE`; PowerShell reads them as `$env:DSH_PROFILE`. With `dsh` on the PATH, `dsh --profile "$DSH_PROFILE" --dump-config` prints the composed profile. Bundled packages resolve from the dsh installation and profile-installed bundles from the profile, so never guess a package path from `$DSH_PROFILE_DIR`.
