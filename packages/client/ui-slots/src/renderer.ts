/** Framework-neutral source and native rendering contracts. */
import type { Context } from '@deepseek-ai/cordis'
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type {
  SessionAreaBody, SessionAreaProps, SlotEntryDef, SlotScope, SlotSpec, StoredEntry, StoredFactory, Translate,
} from './index.ts'

/** Locale namespace binder and revision observable exposed by a renderer host. */
export interface LocaleFace extends HostObservable<{ revision: number }> {
  bind(ns: string): Translate
}
/** Read-only observable snapshot contract consumed by slots. */
export type HostObservable<T> = ObservableSnapshot<T>
/** Store snapshot and action map an entry store exposes to slots. */
export interface StoreInstanceLike extends HostObservable<unknown> {
  readonly actions: Record<string, (...params: never[]) => void>
}
/** Resolve one keyed standard source snapshot by key and optional member. */
export type KeyedStandardSource = (key: string, member?: string) => HostObservable<unknown> | undefined
/** Source observables, keyed resolvers, and plain props bound for one scope. */
export interface StandardSourceBinding {
  readonly key: string | undefined
  readonly sources: Readonly<Record<string, HostObservable<unknown> | undefined>>
  readonly keyedSources: Readonly<Record<string, KeyedStandardSource | undefined>>
  readonly props: Readonly<Record<string, unknown>>
}
/** Standard source binding carrying its scope key and Cordis context. */
export interface ScopedStandardSourceBinding extends StandardSourceBinding {
  readonly key: string
  readonly ctx: Context
}
/** Adapter supplying a scope's current binding, per-target bindings, and area rendering. */
export interface SlotScopeAdapter {
  readonly current: HostObservable<StandardSourceBinding>
  bindingSource(target: SessionAreaProps<never, object>['session']): HostObservable<StandardSourceBinding>
  renderArea?<Msg>(h: Html.H<Msg>, binding: StandardSourceBinding, body: SessionAreaBody): View.Content<Msg>
}
/** Root source contribution registerable by a host or plugin. */
export interface RootStandardSourceContribution {
  readonly sources?: Readonly<Record<string, HostObservable<unknown>>>
  readonly keyedSources?: Readonly<Record<string, KeyedStandardSource>>
  readonly props?: Readonly<Record<string, unknown>>
}
/** Per-render options selecting entries, fallback content, and hook context. */
export interface RenderOpts {
  entryKey?: string
  only?: string
  fallback?: View.Content<never>
  hookContext?: unknown
}
/** Host services a slot renderer reads for registry state, stores, locale, and error reporting. */
export interface SlotRendererHost {
  subscribe(key: string, fn: () => void): () => void
  getVersion(key: string): number
  entriesOf(key: string): readonly StoredEntry[]
  entriesOfSlot(key: string): readonly StoredEntry[]
  reportEntryError(key: string, entry: StoredEntry, error: unknown, info: { abdicate: boolean }): void
  reportFactoryError(name: string, registration: StoredEntry | StoredFactory, error: unknown): void
  specOf(key: string): SlotSpec<SlotEntryDef> | undefined
  isLive(entry: StoredEntry): boolean
  storeOf(entry: StoredEntry, scopeBinding: ScopedStandardSourceBinding | undefined): StoreInstanceLike | undefined
  factoryStoreOf(
    definition: StoredFactory,
    scopeBinding: ScopedStandardSourceBinding | undefined,
    occurrence: object,
  ): StoreInstanceLike | undefined
  retainFactoryOccurrence(definition: StoredFactory, occurrence: object): () => void
  subscribeFactory(name: string, fn: () => void): () => void
  getFactoryVersion(name: string): number
  factoryOf(name: string): StoredFactory | undefined
  isFactoryLive(definition: StoredFactory): boolean
  readonly root: HostObservable<StandardSourceBinding>
  readonly scopeRevision: HostObservable<number>
  scope(scope: Exclude<SlotScope, 'root'>): SlotScopeAdapter | undefined
  readonly locale?: LocaleFace | undefined
}
/** Slot renderer entry point drawing the root of one host. */
export interface SlotRenderer {
  renderRoot<Msg>(h: Html.H<Msg>, host: SlotRendererHost, ownerProps: object): View.Content<Msg>
}
/** Authorization failure when a disposed registration renders through its slot capabilities. */
export class StaleAuthorizationError extends Error {}
/** Authorization failure when a registration renders a slot outside its declared children. */
export class SlotOwnershipError extends Error {}
