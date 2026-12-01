# Effect UI Migration — M4 Primitives Port Notes

Milestone M4 proves the primitive component pattern on Effect UI `Html.component` and establishes the recipe M5's 70+ bundle waves copy. Four leaf primitives in `packages/client/ui-primitives` and the `packages/client/ui-secret-mask` renderer are ported as Effect Components beside their React twins; React surfaces stay unchanged, so consumers keep working through the dual runtime until M6.

The ports cover the MIGRATION-MAP M4 tranche that carries no store, registry, or portal machinery; the deferred remainder and its reasons live at the end. Test evidence: 18 new Effect spec tests (3 Tag, 12 Pill/StateDot/ShortcutKeys atoms, 3 SecretText) green beside the untouched React twin suites (155 tests across those four suites).

## What changed

- `packages/client/ui-primitives/src/Tag.component.ts` (new): read-only capsule badge; one `span.tag[data-tone]` with the same `Tag.module.css` import as the React twin.
- `packages/client/ui-primitives/src/Pill.component.ts` (new): inert `span.pill` or interactive `button[type=button].pill.interactive` picked at view time from `props.interactive`; the React `onClick` seam becomes plain-props data for M5 wiring (`onEmit`).
- `packages/client/ui-primitives/src/StateDot.component.ts` (new): ongoing spinner `svg` (track/arc circles in the animation-motion group) or `span.dot`/`span.step[data-state]`; the step check glyph embeds the sprite `<use href="#dsw-icon-check-outline-regular">` directly instead of calling the React icon factory.
- `packages/client/ui-primitives/src/ShortcutKeys.component.ts` (new): `span.keys` of `kbd.key` chips with `+` as `kbd.separator`; the `tooltip` variant keeps the same class tokens.
- `packages/client/ui-secret-mask/src/client/SecretText.component.ts` (new): message-driven reveal state. The model holds the revealed value itself (`revealedRaw`), not a flag, so a different credential reusing the mounted element re-masks until its own reveal arrives — the React behavior. Locale-owned copy arrives through `revealLabel`/`hideLabel` props; the component owns no fallback copy.
- Each package's `src/index.ts` exports the new components and prop types beside the React ones; manifests add `@effect/ui` (link), `effect`, and the test-only `ui-renderer`/`ui-slots` devDeps the Effect-mount spec lane uses.

## The per-primitive recipe (M5 copies this)

1. **Read the React twin and pin its DOM.** Record every tag, CSS-module class, data attribute, and text run the twin renders. The port's acceptance test asserts exactly these.
2. **Declare the component.** `Html.component({ name, model, message, props }).make({ init, update, view })`. Leaf primitives use `model: Schema.Struct({})`, `message: Schema.Never`, and `update: $ => $.model`; stateful ones (SecretText) declare a real model and a `UiSchema.TaggedEnum`-shaped message record.
3. **Move branching into the view.** React's render-time conditionals (Pill's element switch, StateDot's spinner/dot/step shapes) become `view` branches over `h.props` — no hooks, no effects.
4. **Keep the CSS Modules import.** The same `import css from './X.module.css'` works under the Effect component: class names flow through `h.el.class(css.x, ...)` (or `Html.classNames`), and Vite/tsdown resolve and hash them identically for both engines. This closes the M2 open question: the CSS-module pipeline needs no Effect-native styling story.
5. **Keep locale copy in props.** Cordis-free primitives take complete label props (`revealLabel`/`hideLabel`); no fallback copy in the component.
6. **Export beside the twin.** Same module surface, additive names (`TagEffect`, ...). React consumers import the React twin; Effect trees consume the Effect component directly.
7. **Spec both engines.** The React twin's suite stays green untouched; the Effect spec mounts through `EffectRenderer` and asserts the pinned DOM (see below).

## Styling evidence

Mounting an Effect component with the same CSS Modules import produces the same hashed class names the React twin renders. The render-equivalence specs mount each Effect component in jsdom and assert those names: `span._pill_a12004` carries `pill`/`interactive`/`active` exactly as the React `atoms.client.spec.tsx` asserts via the same module maps (`buttonCss.outline!`). Spec files: `packages/client/ui-primitives/tests/effect-tag.client.spec.ts`, `effect-atoms.client.spec.ts`, `packages/client/ui-secret-mask/tests/secret-text-effect.client.spec.ts`. The shared lesson: vitest resolves `.module.css` to hashed class maps, so specs import the module (`import css from '../src/X.module.css'`) and assert `classList.contains(css.pill!)` — literal class names like `'span.pill'` never match.

## The Effect-mount test idiom (M5 specs copy this)

```ts
// Spec lane: mount an Effect component with a stub host face.
import { EffectRenderer } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
const mount = new EffectRenderer(stubHost).mount(key, container) // 50 ms settle
mount.send({ _tag: 'Toggle' })  // message-driven state
mount.setProps(next)            // props update
mount.dispose()                 // element unmounts
```

The stub host face is `{ entries, rootBinding, localeSeat, storeSnapshotOf }`; props arrive through `rootBinding().props`. The `EffectRenderer` class is test-reachable from the renderer package's `./src` path (its `/client` entry does not re-export it).

## Deferred and why

- `ConnectionIndicator` (ui-primitives): render-delay and exit-transition timing live in `useEffect`/`setTimeout` machinery (`EXIT_MS = 150`); an Effect port needs the Subscription/Command timing story. Deferred; candidate for M5 if a consumer demands it. Its consumer `ui-settings-general` keeps the React component.
- `ui-action-cards`: card bodies are ReactNode registries fed by projection hooks and inject faces (`useCardSettings`, `setEnabled`) — the five-share-to-Effect rewire is M5 work, not a leaf port. `HiddenCardBlock` returns `null` (nothing to port); `FoldedText`'s width-folding computation is the pure piece worth extracting later.
- `ui-context-menu`: store machinery (5 files) plus React-portal rendering; the migration map routes menu surfaces to the ui-kit Menu/Popover mapping instead. Deferred with that dependency noted.
- Icons (`productIcon`/`IconCheckOutlineRegular`): stay React-only; Effect components embed sprite `<use>` markup directly (StateDot's check glyph shows the pattern).

## Risks and follow-ups

- Test-only devDeps `ui-renderer`/`ui-slots` on `ui-primitives` and `ui-secret-mask` are verifier-clean (exit 0); if the policy later grows stricter, the blessed escape is moving the Effect-mount stub into `client-test-runtime`.
- M5 waves must keep the pinned-DOM assertion habit: every ported component's spec asserts the twin's exact DOM so snapshot-replay e2e selectors survive the engine swap.
- The 70 `tsc -b` errors in the `ui-secret-mask`/`ui-primitives` aggregate are pre-existing on base (api/remotes, api/terminal-controller, ui-conversation, ui-session-status, product-analytics); ported files contribute none.
