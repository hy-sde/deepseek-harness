/**
 * jsdom slot test runtime: a real small runtime — Cordis `Context`, the
 * renderer-owned `SlotRegistry`, the `ui-session` adapter, the
 * `ui-session-status` table, and native Effect slot outlets — assembled
 * around test-owned session/workspace doubles and fail-loud file-upload and
 * reading-mark stubs, so feature specs exercise declaration, registration,
 * scope, store, inject, rendering, updates, and disposal without
 * hand-building the machinery per suite.
 *
 * Mounts go through the production `SlotOutlet` on `BrowserHost.mountEffect`,
 * each with its own `AtomRegistry`, exactly as the product renderer mounts a
 * seat. Views are plain DOM: `SlotView.container` is the renderer's own
 * `[data-slot]` anchor.
 *
 * Not part of the product plugin graph (no `dsh.client`); feature packages
 * depend on it in devDependencies only. It copies no SlotCore/renderer/store
 * machinery — everything mounts the production implementations.
 * @module @deepseek-ai/dsh-client-test-runtime
 */
/**
 * `keyof SlotMap & string` is the declare-merge key pattern (see ui-slots):
 * this compilation unit sees only the runtime's 'root' row, but consumer
 * programs merge their own keys in.
 */
import { Context, Inject } from '@deepseek-ai/cordis'
import type { Fiber, Plugin } from '@deepseek-ai/cordis'
import { BrowserHost, Html } from '@effect/ui/html'
import { Component, UiSchema, type View } from '@effect/ui'
import { Effect, Exit, Schema, Scope } from 'effect'
import * as Scheduler from 'effect/Scheduler'
import { AtomRegistry } from 'effect/reactivity'
import {
  SlotRegistry, SlotOutlet,
} from '@deepseek-ai/dsh-client-ui-renderer/client'
import { componentProps } from '@deepseek-ai/dsh-client-ui-renderer/src/client/props.ts'
import {
  apply as applyUiSession, inject as uiSessionInject,
} from '@deepseek-ai/dsh-client-ui-session/client'
import {
  apply as applySessionStatus, inject as sessionStatusInject,
} from '@deepseek-ai/dsh-client-ui-session-status/client'
import type { SessionReference } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import {
  atomRead, createSnapshotStore, identityValue, SnapshotAtoms,
} from '@deepseek-ai/dsh-client-store'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { PanelInfo } from '@deepseek-ai/dsh-client-ui-layout/client'
import type {
  ChildrenDecl, ComposedProps, HostObservable, OwnerOf, RenderOpts, SlotComponent, SlotMap,
  ScopedStandardSourceBinding, SlotFactoryMap, StandardSourceBinding, StoredFactory,
  StoreInstanceLike,
} from '@deepseek-ai/dsh-client-ui-slots'
import { registerDomSnapshotSerializer } from './snapshot.ts'
import { TestRemote } from './remote.ts'
import { TestSessions } from './sessions.ts'
import { TestWorkspaces } from './workspaces.ts'
import type { Stabilizer } from './fixtures.ts'
import { allowAllAccessPlugin } from './access.ts'

export { domSnapshotSerializer, registerDomSnapshotSerializer } from './snapshot.ts'
export { FixtureSession, TestSessions } from './sessions.ts'
export { stubConfigForm } from './config-form.ts'
export type { StubConfigForm } from './config-form.ts'
export { TestWorkspaces } from './workspaces.ts'
export { RemoteError, TestRemote } from './remote.ts'
export {
  chatSnapshot, conversationSnapshot, sessionSnapshot, workspaceSnapshot,
} from './fixtures.ts'
export type {
  FixtureSnapshot, SessionBehaviorOverrides, SessionFixture, SessionFixtureSnapshot, Stabilizer,
} from './fixtures.ts'
export { contextMenuHook } from './context-menu.ts'
export { syncedConfig } from './synced-config.ts'
export { makeTranslate } from './translate.ts'
export { allowAllAccess, allowAllAccessPlugin, StaticRemoteAccess, staticAccessPlugin } from './access.ts'
export type { AccessStandardProps, StaticAccessPlugin } from './access.ts'
export { usePinnedBrowserLanguages } from './locale-env.ts'

/** Erased register face for the internal root call (the public declaration contract holds the typing). */
type ErasedRegister = (options: object, component: unknown) => () => void

/** Per-view render options; the caller owns the explicitly supplied Session reference. */
export interface SlotTestRenderOptions extends RenderOpts {
  /** Active Session reference bound to this view; omitted or `undefined` renders the absent projection. */
  readonly session?: SessionReference | undefined
}

/** One owner-props share installed under a declared key. */
interface FrameEntry {
  readonly key: string
  readonly owner: object
  readonly options: SlotTestRenderOptions | undefined
}

/**
 * One rendered slot's local view, from {@link SlotTestRuntime.renderSlot}:
 * the renderer's own `[data-slot]` outlet anchor is the snapshot root
 * (`expect(view.container).toMatchSnapshot()` captures exactly this slot's
 * output), and `update` hands the mounted outlet new owner props.
 */
export interface SlotView<K extends keyof SlotMap & string> {
  /** The renderer's `<div data-slot="<key>">` anchor around the slot's rendered output. */
  readonly container: HTMLElement
  /**
   * Replace the owner props and flush the render (the render-site update: in
   * production the owner recomputes the share and the outlet re-renders).
   * @param owner - the next owner props share.
   * @param opts - replacement render options and borrowed reference; omission keeps this view's options.
   * @returns completion of the render flush.
   */
  update(owner: OwnerOf<K>, opts?: SlotTestRenderOptions): Promise<void>
  /**
   * Unmount this view and release its AtomRegistry.
   * @returns completion of the unmount.
   */
  dispose(): Promise<void>
}

/** The mounted root tree, from {@link SlotTestRuntime.renderRoot}. */
export interface RootView {
  /** The mount container; its `[data-slot="root"]` child is the root outlet anchor. */
  readonly container: HTMLElement
  /** The renderer's `[data-slot="root"]` anchor. */
  readonly slot: HTMLElement
  /**
   * Unmount the root tree and release its AtomRegistry.
   * @returns completion of the unmount.
   */
  dispose(): Promise<void>
}

/**
 * Mounted feature plugin handle: the live fiber plus an idempotent dispose
 * (unload cascade: entries, declared child slots, store instances, and
 * provided services all fall together).
 */
export interface FeatureHandle {
  /** The plugin's live Cordis fiber (state assertions, escape hatch). */
  readonly fiber: Fiber
  /**
   * Dispose the plugin fiber; repeated calls no-op.
   * @returns completion of the unload cascade.
   */
  dispose(): Promise<void>
}

/**
 * Component shape `mountComponent` accepts (any `Html.component` definition).
 * Deliberately erased: `BrowserHost.mountEffect`'s own parameter type pins
 * every prop to `unknown`, so a concrete component is not assignable to it.
 */
export type MountableComponent = Component.Any

/** Options for {@link mountComponent}. */
export interface ComponentMountOptions {
  /** Mount into this element instead of a fresh `document.body` child. */
  readonly container?: HTMLElement
}

/**
 * A directly mounted native component, for component-level specs that need no
 * Slot registration. Backed by `BrowserHost.mountEffect` with its own
 * `AtomRegistry`.
 */
export interface ComponentMount<Props extends object = Record<string, unknown>> {
  /** The mount container (the fresh child, or the caller's element). */
  readonly container: HTMLElement
  /** Read the mounted root's current model, or undefined before init. */
  model(): unknown
  /** Send one message to the mounted root. */
  send(message: unknown): void
  /**
   * Replace the mounted root's data props without remounting.
   *
   * The object replaces the props as a whole, so pass every prop the component
   * needs, not only the changed ones. A change the args Schema of a
   * `Mount.makeStream` reports as different publishes those args to the mount's
   * `changes` stream, so the mount re-runs exactly as it does when a parent
   * re-renders in the running app.
   */
  setProps(props: Props): void
  /**
   * Unmount the component and release its AtomRegistry.
   * @returns completion of the unmount, or a rejection when the mount kept
   * dispatching scheduler tasks past its budget instead of settling.
   */
  dispose(): Promise<void>
}

/** Mutable fail-loud file-upload stub installed by {@link SlotTestRuntime}. */
export interface TestFileUpload {
  /** Test-supplied upload behavior; the default rejects every call. */
  upload: (sessionId: SessionId, ...args: unknown[]) => Promise<unknown>
  /** Test-supplied image upload behavior; the default rejects every call. */
  uploadImage: (sessionId: SessionId, ...args: unknown[]) => Promise<unknown>
}

/** One live native mount: its container, render root, scope, and AtomRegistry. */
interface MountedTree {
  readonly container: HTMLDivElement
  /** Replace the outlet request and flush the mounted tree's props. */
  setProps(request: Record<string, unknown>): void
  /** Close the mount scope, dispose the AtomRegistry, and drop the container. */
  dispose(): void
  disposed: boolean
}

/** Render one auto-frame entry through the production outlet (message-erased for the frame). */
type FrameRenderer = (h: Html.H<never>, entry: FrameEntry) => View.Content<never>

/** One mounted outlet request: the raw SlotOutlet props of a root or slot view. */
interface OutletRequest {
  readonly request: Record<string, unknown>
}

/**
 * Mount root for one outlet request. `SlotOutlet` is a nested component, not
 * an `HtmlRoot`; this thin native wrapper gives `BrowserHost.mountEffect` a
 * mountable root whose props stay replaceable.
 */
const OutletMount = Html.component({
  name: '@dsh/client-test-runtime/outlet',
  props: componentProps<OutletRequest>(),
  model: Schema.Null,
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => null,
  update: () => null,
  view: h => SlotOutlet(h, { props: h.props.request as never }) as View.Content<never>,
})

/**
 * Drain the renderer's microtask flush chain. Effect UI flushes a dirty tree on
 * a microtask; yielding repeatedly runs the flush and any nested work it
 * queues, without depending on timers (specs may use fake ones).
 * @returns completion of the drain.
 */
async function flushRendererWork(): Promise<void> {
  for (let turn = 0; turn < 16; turn++) await Promise.resolve()
}

/** Strip the borrowed Session reference: it travels through `inherited`, never as a render option. */
function outletOptions(options: SlotTestRenderOptions): RenderOpts {
  return {
    ...(options.entryKey === undefined ? {} : { entryKey: options.entryKey }),
    ...(options.only === undefined ? {} : { only: options.only }),
    ...(options.fallback === undefined ? {} : { fallback: options.fallback }),
    ...(options.hookContext === undefined ? {} : { hookContext: options.hookContext }),
  }
}

/**
 * Scheduler tasks one mount may dispatch before the runtime calls it a runaway.
 * A settled fixture in this repository dispatched well under a hundred; a mount
 * that never settles dispatches without end, so the budget only has to be
 * larger than the busiest legitimate tree.
 */
const RUNAWAY_TASK_BUDGET = 10_000

/** Live mounts, so `settle` and `mountComponent` fail on one no handle reached. */
const liveMounts = new Set<MountGuard>()

/**
 * The scheduler a mount runs its fibers on, which stops a mount that never
 * settles.
 *
 * It dispatches exactly like the synchronous `MixedScheduler` that
 * `Effect.runSync` installs, so a settled spec keeps its synchronous commands
 * and messages. A mount stream that answers every args publish with a message,
 * and whose update republishes those args, dispatches one task per round; that
 * chain never lets the event loop run, so the spec's timers, `settle` and
 * vitest's own timeout never fire and the worker prints no result.
 */
class MountGuard implements Scheduler.Scheduler {
  readonly executionMode = 'sync'
  private readonly inner = new Scheduler.MixedScheduler('sync')
  private dispatched = 0
  private stopped: Error | undefined
  private reported = false

  constructor(private readonly mount: string) {}

  shouldYield(fiber: Parameters<Scheduler.Scheduler['shouldYield']>[0]): boolean {
    return this.inner.shouldYield(fiber)
  }

  makeDispatcher(): Scheduler.SchedulerDispatcher {
    const dispatcher = this.inner.makeDispatcher()
    return {
      scheduleTask: (task, priority) => {
        if (this.stopped !== undefined) return
        this.dispatched++
        if (this.dispatched > RUNAWAY_TASK_BUDGET) {
          this.stopped = new Error(
            `client-test-runtime: the ${this.mount} mount dispatched ${String(this.dispatched)} scheduler tasks without settling. `
              + 'A mount stream that answers every args publish with a message, and an update that republishes those args, '
              + 'never lets the event loop run, so timers, settle() and the vitest timeout never fire. '
              + 'Keep the model for a repeated message, or make the view stop publishing new args.',
          )
          return
        }
        dispatcher.scheduleTask(task, priority)
      },
      flush: () =>{  dispatcher.flush() },
    }
  }

  /** Whether this mount kept dispatching past the budget. */
  get runaway(): Error | undefined {
    return this.stopped
  }

  /** Fail with the runaway once, then stay quiet so one failure is not reported twice. */
  report(): void {
    const stopped = this.stopped
    if (stopped === undefined || this.reported) return
    this.reported = true
    throw stopped
  }
}

/** The name a mount reports when it runs away: the component's, or its mount key for an outlet tree. */
function mountName(component: MountableComponent, key: string): string {
  return (component as { definition?: { name?: string } }).definition?.name ?? key
}

/** Fail on the first live mount that kept dispatching past the budget. */
function reportRunaway(): void {
  for (const guard of liveMounts) guard.report()
}

/** One live mount handle over a native root. */
interface NativeRoot<Props extends object> {
  setProps(props: Props): void
  model(): unknown
  send(message: unknown): void
  dispose(): void
}

/**
 * Mount a component synchronously under a fresh Effect scope and AtomRegistry.
 * @param component - mountable native component.
 * @param props - its data props.
 * @param container - element the tree owns.
 * @param key - mount key (distinct element-id namespaces).
 * @returns the live root handle.
 */
function startMount<Props extends object>(
  component: MountableComponent,
  props: Props,
  container: HTMLElement,
  key: string,
  name: string = mountName(component, key),
): NativeRoot<Props> {
  const scope = Scope.makeUnsafe()
  const registry = AtomRegistry.make()
  const guard = new MountGuard(name)
  liveMounts.add(guard)
  let root!: { setProps(props: Props): void; model(): unknown; send(message: unknown): void }
  const program = Effect.gen(function*() {
    // `MountableComponent` is erased to accept every component; `mountEffect`
    // re-derives its own generic parameters from the call site.
    root = yield* BrowserHost.mountEffect(component as never, props, container, { head: false, key })
      .pipe(Effect.provideService(AtomRegistry.AtomRegistry, registry))
    return undefined
  }) as Effect.Effect<void, never, Scope.Scope>
  try {
    Effect.runSync(Effect.provideService(Effect.provideService(program, Scope.Scope, scope), Scheduler.Scheduler, guard))
  } catch (error) {
    liveMounts.delete(guard)
    throw guard.runaway ?? error
  }
  return {
    setProps: (next) =>{  guard.report(); root.setProps(next) },
    model: () => root.model(),
    send: (message) =>{  guard.report(); root.send(message) },
    dispose() {
      liveMounts.delete(guard)
      const close = Scope.closeUnsafe(scope, Exit.void)
      if (close !== undefined) Effect.runSync(close)
      registry.dispose()
      container.replaceChildren()
      guard.report()
    },
  }
}

/** Mount one outlet request with its own scope and AtomRegistry. */
function mountTree(request: Record<string, unknown>, key: string): MountedTree {
  const container = document.createElement('div')
  container.setAttribute('data-test-runtime', key)
  document.body.append(container)
  const root = startMount(OutletMount as never, { request }, container, key, key)
  return {
    container,
    setProps(next) {
      root.setProps({ request: next })
    },
    dispose() {
      root.dispose()
      container.remove()
    },
    disposed: false,
  }
}

/**
 * Whether a value is an observable snapshot source rather than a native Atom.
 * The two capabilities decide: a native Atom exposes `read` and no
 * `getSnapshot`, while a source may carry any other member beside the pair,
 * such as the Chat node collections' own `read` reader.
 */
function isObservableSource(value: unknown): value is { getSnapshot(): unknown; subscribe(listener: () => void): () => void } {
  if (typeof value !== 'object' || value === null) return false
  if (!('getSnapshot' in value) || !('subscribe' in value)) return false
  return typeof value.getSnapshot === 'function' && typeof value.subscribe === 'function'
}

/**
 * Bind observable standard data to atoms before it reaches component props:
 * native components read `sources`/`keyedSources` atoms, and a raw
 * `{ getSnapshot, subscribe }` would reach `Atom.map` as a function. Already
 * bound atoms pass through, as do plain data, callbacks, and `store`.
 * @param props - caller-supplied component props.
 * @param atoms - mount-owned source cache.
 * @returns props safe to hand a native component.
 */
function bindComponentProps(props: object, atoms: SnapshotAtoms): object {
  const bind = (value: unknown): unknown => isObservableSource(value) ? atoms.of(value) : value
  const bound: Record<string, unknown> = { ...props }
  if ('sources' in props && typeof props.sources === 'object' && props.sources !== null) {
    bound.sources = Object.fromEntries(Object.entries(props.sources).map(([name, value]) => [name, bind(value)]))
  }
  if ('keyedSources' in props && typeof props.keyedSources === 'object' && props.keyedSources !== null) {
    bound.keyedSources = Object.fromEntries(Object.entries(props.keyedSources).map(([name, resolver]) => [
      name,
      typeof resolver === 'function'
        ? (key: string, member?: string) => {
          const source = (resolver as (key: string, member?: string) => unknown)(key, member)
          return source === undefined ? atoms.of(ABSENT_SOURCE) : bind(source)
        }
        : bind(resolver),
    ]))
  }
  if ('store' in props) bound.store = bind(props.store)
  return bound
}

/** Shared undefined snapshot source for absent keyed reads. */
const ABSENT_SOURCE = { getSnapshot: () => undefined, subscribe: () => () => {} }

/**
 * Mount one native component directly (no Slot declaration), for
 * component-level specs. The mount owns its `Scope` and `AtomRegistry`, and
 * observable `sources`/`keyedSources`/`store` props are bound to atoms.
 *
 * A mount that keeps dispatching scheduler tasks without settling — a mount
 * stream that answers every args publish with a message while its update
 * republishes those args, for instance — fails with a `client-test-runtime:`
 * error instead of hanging the worker: while that chain spins, no timer,
 * `settle` or Vitest timeout can run.
 * @param component - native component to mount.
 * @param props - its data props.
 * @param options - optional caller-owned container element.
 * @returns the mount handle.
 */
export async function mountComponent<Props extends object>(
  component: MountableComponent,
  props: Props,
  options: ComponentMountOptions = {},
): Promise<ComponentMount<Props>> {
  const owned = options.container === undefined
  const container = options.container ?? document.createElement('div')
  if (owned) document.body.append(container)
  const atoms = new SnapshotAtoms()
  const root = startMount(component as never, bindComponentProps(props, atoms), container, 'component')
  await flushRendererWork()
  reportRunaway()
  return {
    container,
    model: () => root.model(),
    send: (message) =>{  root.send(message) },
    setProps: (next) =>{  root.setProps(bindComponentProps(next, atoms)) },
    dispose: async () => {
      root.dispose()
      if (owned) container.remove()
      await flushRendererWork()
    },
  }
}

/**
 * Drain the native renderer's microtask flush chain, for mutations made
 * outside a runtime/view method (Atom stores, direct controller writes).
 * @returns completion of the flush, or a rejection when a live mount kept
 * dispatching scheduler tasks past its budget instead of settling.
 */
export async function settle(): Promise<void> {
  await flushRendererWork()
  reportRunaway()
}

/**
 * Build the auto-frame component: a display-contents wrapper that renders one
 * outlet per recorded owner share through the production `SlotOutlet`.
 * @param atoms - renderer-owned atom cache (the runtime's SlotRegistry one).
 * @param entries - owner shares recorded by `declare`/`renderSlot`.
 * @param render - per-entry outlet renderer bound to the runtime.
 * @returns the native root component.
 */
function makeAutoFrame(
  atoms: SnapshotAtoms,
  entries: SnapshotStore<readonly FrameEntry[]>,
  render: FrameRenderer,
) {
  const entriesRead = atomRead('ClientTestRuntimeFrameEntries', (value: readonly FrameEntry[]) => value)
  const entriesAtom = atoms.of(entries)
  return Html.component({
    name: '@dsh/client-test-runtime/auto-frame',
    props: Schema.Struct({}),
    model: Schema.Null,
    message: UiSchema.TaggedEnum({}),
    reads: { entries: { owner: entriesRead, select: () => entriesAtom } },
  }).make({
    init: () => null,
    update: () => null,
    view: h => h.div.style({ display: 'contents' }).children(
      h.reads.entries.map(entry => render(h as Html.H<never>, entry)),
    ),
  })
}

/**
 * The test-owned 'root' occupant: declares the child slots a suite needs
 * through the REAL `slots.register`, with a caller-supplied minimal frame —
 * the runtime never guesses a feature's page structure.
 */
export class TestRoot {
  private disposeEntry: (() => void) | undefined

  /**
   * @param slots - the runtime SlotRegistry.
   * @param stabilize - the owning runtime's flush wrapper.
   * @param onDeclared - records the declared keys for runtime-local view mounting.
   */
  constructor(
    private readonly slots: SlotRegistry,
    private readonly stabilize: Stabilizer,
    private readonly onDeclared: (keys: readonly string[]) => void = () => {},
  ) {}

  /**
   * Register the root frame, declaring (and thereby claiming) the child
   * slots. One declaration per runtime — a second call fails loud in the
   * core ('root' is a single slot).
   * @param children - child-slot declaration table (declaration + render authorization + runtime spec).
   * @param frame - native frame component; its props derive from the declared keys (composed-props contract).
   * @returns completion of the flush-wrapped registration.
   */
  async declare<const D extends ChildrenDecl>(
    children: D,
    frame: SlotComponent<ComposedProps<'root', never, keyof NoInfer<D> & keyof SlotMap & string, undefined, object>>,
  ): Promise<void> {
    await this.stabilize(() => {
      // Erased hop (same pattern as SlotRegistry's own implementation arm);
      // the declaration signature above is the typed contract.
      this.disposeEntry = (this.slots.register as ErasedRegister)({ name: 'root', children }, frame)
      this.onDeclared(Object.keys(children))
    })
  }

  /** Remove the root registration and collapse its declarations (runtime dispose path). */
  release(): void {
    this.disposeEntry?.()
    this.disposeEntry = undefined
  }
}

/**
 * The assembled test runtime. Obtain via {@link SlotTestRuntime.create};
 * dispose with {@link SlotTestRuntime.dispose} (afterEach). Every mount is a
 * real native `SlotOutlet` with its own `AtomRegistry`; tests never handle
 * Effect scopes or the renderer's microtask flush themselves — mutators and
 * view updates flush it.
 */
export class SlotTestRuntime {
  /** The runtime's Cordis root for owner APIs and explicit test-only services. */
  readonly ctx: Context
  /** The production SlotRegistry mounted on {@link SlotTestRuntime.ctx}. */
  readonly slots: SlotRegistry
  /** The test-owned 'root' occupant. */
  readonly root: TestRoot
  /** Fixture catalog, explicit references, scoped contexts, and behavior faces. */
  readonly sessions: TestSessions
  /** One Remote double shared by every feature mounted in this runtime. */
  readonly remote: TestRemote
  /** Workspaces double (list observable, recorded intent actions). */
  readonly workspaces: TestWorkspaces
  /** Test-owned panel selection used by the framework's native panel source. */
  readonly panelInfo = createSnapshotStore<PanelInfo>({ activePanelId: null })
  /** Mutable file-upload stub; replace `upload` in suites that exercise the capability. */
  readonly fileUpload: TestFileUpload

  private readonly stabilizer: Stabilizer = async (fn) => {
    await fn()
    await flushRendererWork()
  }

  private readonly handles: FeatureHandle[] = []
  private readonly mounts = new Set<MountedTree>()
  /** Owner shares rendered by the auto frame ({@link SlotTestRuntime.renderSlot}). */
  private readonly frameEntries = createSnapshotStore<readonly FrameEntry[]>([])
  /** Keys declared through either `declare` path. */
  private readonly declaredKeys = new Set<string>()
  /**
   * Closure-only views over the session binding sources. The adapter's own
   * source object carries enumerable `value`/`listeners` fields whose binding
   * graph (Contexts, controller stores) must not become component props.
   */
  private readonly inheritedSources = new WeakMap<HostObservable<StandardSourceBinding>, HostObservable<StandardSourceBinding>>()
  private disposed = false
  private hasMounted = false
  private readonly disposeWorkspaceSource: () => void
  private readonly disposePanelInfoSource: () => void

  private constructor(ctx: Context, slots: SlotRegistry) {
    this.ctx = ctx
    this.slots = slots
    this.root = new TestRoot(slots, this.stabilizer, (keys) => {
      for (const key of keys) this.declaredKeys.add(key)
    })
    this.sessions = new TestSessions(this.stabilizer, ctx)
    this.remote = new TestRemote(ctx)
    this.workspaces = new TestWorkspaces(this.stabilizer)
    this.fileUpload = {
      upload: () => Promise.reject(new Error('client test runtime: file upload is not stubbed')),
      uploadImage: () => Promise.reject(new Error('client test runtime: image upload is not stubbed')),
    }
    ctx.provide('sessions', this.sessions)
    ctx.provide('workspaces', this.workspaces)
    ctx.provide('fileUpload', this.fileUpload as never)
    this.remote.provideNamespaces({ sessionStatus: {
      follow: (signal: AbortSignal) => idleReadingStream(signal),
      mark: () => Promise.reject(new Error('client test runtime: reading mark is not stubbed')),
    } })
    this.disposeWorkspaceSource = slots.provideRoot({ sources: { workspaces: this.workspaces.list } })
    this.disposePanelInfoSource = slots.provideRoot({ sources: { panelInfo: this.panelInfo } })
  }

  /**
   * Assemble a runtime: real Context, mounted SlotRegistry, and the
   * session/workspace doubles provided as services.
   * @returns the ready runtime.
   */
  static async create(): Promise<SlotTestRuntime> {
    registerDomSnapshotSerializer()
    const ctx = new Context()
    const fiber = ctx.plugin(SlotRegistry)
    await fiber.await()
    const runtime = new SlotTestRuntime(ctx, ctx.get('slots') as SlotRegistry)
    await ctx.plugin(allowAllAccessPlugin).await()
    await ctx.plugin({ inject: [...uiSessionInject], apply: applyUiSession }).await()
    await ctx.plugin({ inject: [...sessionStatusInject], apply: applySessionStatus }).await()
    return runtime
  }

  /**
   * Mount a feature plugin on a real fiber. Required services are prechecked
   * so a missing provider fails loud instead of suspending the fiber forever
   * (deliberate load-order suspension tests use `ctx.plugin` directly).
   * @param plugin - plugin value (function, class, or `{ inject, apply }` object).
   * @param config - the plugin's `apply` config, such as a {@link syncedConfig} object for a Client face with synced fields.
   * @returns handle owning the fiber's explicit disposal.
   */
  async mount(plugin: Plugin, config?: unknown): Promise<FeatureHandle> {
    const required = Object.keys(Inject.resolve((plugin as { inject?: Inject }).inject))
    const missing = required.filter(name => this.ctx.get(name) === undefined)
    if (missing.length > 0) {
      throw new Error(`mount would suspend: missing service(s) ${missing.join(', ')} — provide() them first`)
    }
    const fiber = this.ctx.plugin(plugin, config)
    await this.stabilizer(async () => {
      await fiber.await()
    })
    let disposed = false
    const handle: FeatureHandle = {
      fiber,
      dispose: async () => {
        if (disposed) return
        disposed = true
        await this.stabilizer(() => fiber.dispose())
      },
    }
    this.handles.push(handle)
    return handle
  }

  /** Release the default Workspace source before mounting its production owner. */
  releaseWorkspaceSource(): void {
    this.disposeWorkspaceSource()
  }

  /** Release the default panel source before mounting the production Layout owner. */
  releasePanelInfoSource(): void {
    this.disposePanelInfoSource()
  }

  /**
   * Render the registered root frame through the production outlet.
   * @returns the mount container and root anchor.
   */
  renderRoot(): RootView {
    this.assertLive()
    if (this.slots.entries('root').length === 0) {
      throw new Error("renderRoot(): 'root' has no registration — declare a root frame first")
    }
    const tree = mountTree(this.rootProps(), 'root')
    const slot = tree.container.querySelector('[data-slot="root"]')
    if (!(slot instanceof HTMLElement)) {
      tree.dispose()
      throw new Error('renderRoot(): the root slot rendered no wrapper')
    }
    this.hasMounted = true
    this.mounts.add(tree)
    return {
      container: tree.container,
      slot,
      dispose: async () => {
        this.mounts.delete(tree)
        tree.dispose()
        await flushRendererWork()
      },
    }
  }

  /**
   * Declare child slots under the auto frame, the single-slot mounting path:
   * each key supplied through {@link SlotTestRuntime.renderSlot} renders
   * inside the renderer's own `<div data-slot="<key>">` outlet anchor (the
   * snapshot root — the frame adds no wrapper of its own). Mutually exclusive
   * with {@link TestRoot.declare} ('root' is a single slot); one call per
   * runtime.
   * @param children - child-slot declaration table (same contract as TestRoot.declare).
   * @returns completion of the flush-wrapped registration.
   */
  async declare(children: ChildrenDecl): Promise<void> {
    for (const key of Object.keys(children)) this.declaredKeys.add(key)
    const frame = makeAutoFrame(this.slots.nativeSlots().atoms, this.frameEntries, (h, entry) => this.renderFrameEntry(h, entry))
    await this.root.declare(children as never, frame as never)
  }

  /**
   * Render one declared slot with its owner props and return the local view.
   * The key mounts through the production outlet with its own AtomRegistry;
   * only this key's output lands in the returned container.
   * @param key - a key declared through {@link SlotTestRuntime.declare} or {@link TestRoot.declare}.
   * @param owner - owner props share for the render site.
   * @param opts - explicit entry selection and borrowed Session reference; retained by view updates.
   * @returns the slot-local view (snapshot container and owner updates).
   */
  renderSlot<K extends keyof SlotMap & string>(
    key: K,
    owner: OwnerOf<K>,
    opts?: SlotTestRenderOptions,
  ): SlotView<K> {
    this.assertLive()
    if (!this.declaredKeys.has(key)) {
      throw new Error(`renderSlot('${key}') without declare() — declare the key first (or use root.declare for a custom frame)`)
    }
    let options = opts
    this.setFrameEntry(key, owner, options)
    const tree = mountTree(this.slotProps(key, owner, options), `slot:${key}`)
    const container = tree.container.querySelector(`[data-slot="${key}"]`)
    if (!(container instanceof HTMLElement)) {
      tree.dispose()
      throw new Error(`renderSlot('${key}'): the outlet rendered no wrapper`)
    }
    this.hasMounted = true
    this.mounts.add(tree)
    return {
      container,
      update: async (nextOwner, nextOpts) => {
        if (tree.disposed || this.disposed) {
          throw new Error(`renderSlot('${key}').update after dispose — the view is unmounted`)
        }
        if (nextOpts !== undefined) options = nextOpts
        this.setFrameEntry(key, nextOwner, options)
        tree.setProps(this.slotProps(key, nextOwner, options))
        await flushRendererWork()
      },
      dispose: async () => {
        this.mounts.delete(tree)
        if (!tree.disposed) {
          tree.disposed = true
          tree.dispose()
        }
        await flushRendererWork()
      },
    }
  }

  /**
   * Resolve the store instance the outlet hands a slot's component (identity
   * assertions, action-driven writes). Works once a slot has mounted (or
   * `renderRoot()` ran), exactly as in production the instance belongs to the
   * renderer.
   * @param key - slot key whose first entry declares the store.
   * @param session - retained Session reference for session-scope slots; omit for root scope.
   * @returns the live store instance.
   */
  storeOf(key: keyof SlotMap & string, session?: SessionReference): StoreInstanceLike {
    if (!this.hasMounted) {
      throw new Error('storeOf before renderRoot() — mount a slot or the root first')
    }
    const host = this.slots.nativeSlots().host
    const entry = host.entriesOf(key)[0]
    if (entry === undefined) throw new Error(`storeOf('${key}'): no registration on the ledger`)
    const adapter = session === undefined ? undefined : host.scope('session')
    const resolved = session === undefined ? undefined : adapter?.bindingSource(session).getSnapshot()
    const scopeBinding = resolved?.key === undefined
      ? undefined
      : resolved as ScopedStandardSourceBinding
    if (session !== undefined && scopeBinding === undefined) {
      throw new Error(`storeOf('${key}'): no live Session binding for '${session.sessionId}'`)
    }
    const instance = host.storeOf(entry, scopeBinding)
    if (instance === undefined) throw new Error(`storeOf('${key}'): the entry declares no store`)
    return instance
  }

  /**
   * Read one registered Factory definition for direct contract assertions.
   * @param name - registered Factory name.
   * @returns the live Factory definition.
   */
  factoryOf(name: keyof SlotFactoryMap & string): StoredFactory {
    if (!this.hasMounted) throw new Error('factoryOf before renderRoot() — mount a slot or the root first')
    const definition = this.slots.nativeSlots().host.factoryOf(name)
    if (definition === undefined) throw new Error(`factoryOf('${name}'): no definition`)
    return definition
  }

  /**
   * Flush the renderer's microtask work — for mutations made outside the
   * runtime's own methods (a direct `slots.register`, an Atom store write).
   * @returns completion of the flush.
   */
  async flush(): Promise<void> {
    await flushRendererWork()
  }

  /**
   * Tear down: unmount native trees and release their AtomRegistries, then
   * dispose feature fibers, the root registration and standard sources,
   * minted session scopes, and persisted test state. Idempotent.
   * @returns completion of the teardown.
   */
  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    for (const tree of [...this.mounts]) {
      tree.disposed = true
      tree.dispose()
    }
    this.mounts.clear()
    for (const handle of this.handles.splice(0)) await handle.dispose()
    this.root.release()
    this.disposeWorkspaceSource()
    this.disposePanelInfoSource()
    await this.sessions.disposeScopes()
    await this.stabilizer(() => this.ctx.fiber.dispose())
    localStorage.clear()
  }

  /** Fail loud when a disposed runtime is asked for a new view. */
  private assertLive(): void {
    if (this.disposed) throw new Error('slot renderer not installed — the test runtime is disposed')
  }

  /** Install or replace one key's owner share (first-supply order preserved). */
  private setFrameEntry(key: string, owner: object, options: SlotTestRenderOptions | undefined): void {
    const entries = this.frameEntries.getSnapshot()
    const index = entries.findIndex(entry => entry.key === key)
    const next: FrameEntry = { key, owner, options }
    this.frameEntries.set(index === -1
      ? [...entries, next]
      : entries.map((entry, at) => at === index ? next : entry))
  }

  /** Root slot props: the production outlet request for the registered frame. */
  private rootProps(): Record<string, unknown> {
    // The outlet request carries the live runtime and a Session binding, which
    // must never enter a props compare: a structural one walks both graphs.
    return identityValue({ runtime: this.slots.nativeSlots(), key: 'root', owner: {} })
  }

  /** One slot's outlet props: owner share plus the explicit Session binding. */
  private slotProps(key: string, owner: object, options: SlotTestRenderOptions | undefined): Record<string, unknown> {
    const spec = this.slots.spec(key as keyof SlotMap & string)
    const inherited = spec === undefined || spec.scope === 'root'
      ? undefined
      : this.inheritedSource(options?.session)
    return identityValue({
      runtime: this.slots.nativeSlots(),
      key,
      owner,
      ...(options === undefined ? {} : { options: outletOptions(options) }),
      ...(inherited === undefined ? {} : { inherited }),
    })
  }

  /** Stable closure-only view over one session binding source. */
  private inheritedSource(session: SessionReference | undefined): HostObservable<StandardSourceBinding> {
    const source = this.ctx.uiSession.bindingSource(session)
    const cached = this.inheritedSources.get(source)
    if (cached !== undefined) return cached
    const safe: HostObservable<StandardSourceBinding> = {
      getSnapshot: () => source.getSnapshot(),
      subscribe: listener => source.subscribe(listener),
    }
    this.inheritedSources.set(source, safe)
    return safe
  }

  /** Render one auto-frame entry through the production outlet. */
  private renderFrameEntry(h: Html.H<never>, entry: FrameEntry): View.Content<never> {
    const spec = this.slots.spec(entry.key as keyof SlotMap & string)
    const inherited = spec === undefined || spec.scope === 'root'
      ? undefined
      : this.inheritedSource(entry.options?.session)
    return SlotOutlet(h, {
      key: `frame:${entry.key}`,
      props: {
        runtime: this.slots.nativeSlots(),
        key: entry.key,
        owner: entry.owner,
        ...(entry.options === undefined ? {} : { options: outletOptions(entry.options) }),
        ...(inherited === undefined ? {} : { inherited }),
      },
    }) as View.Content<never>
  }
}

/** Empty reading baseline held open until the stream generation is cancelled. */
async function *idleReadingStream(signal: AbortSignal): AsyncGenerator<{ readonly type: 'baseline'; readonly items: readonly [] }> {
  yield { type: 'baseline', items: [] }
  signal.throwIfAborted()
  await new Promise<void>((resolve) => { signal.addEventListener('abort', () => { resolve(undefined) }, { once: true }) })
}
