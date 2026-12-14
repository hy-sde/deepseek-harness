/**
 * The event-sourced `Session` implementation behind `ctx.sessions`: an
 * append-only log over session data, the surface it derives, and the record
 * commit that plugin records reach. Other packages name a Session through the
 * `@deepseek-ai/dsh-session` interface; a test that constructs one over its own
 * data imports this module.
 *
 * @module @deepseek-ai/dsh-session-store/session
 */

import type { Context } from '@deepseek-ai/cordis'
import { deepFreeze, snapshotJsonValue } from '@deepseek-ai/dsh-util-values'
import type { Scoped } from '@deepseek-ai/dsh-scope'
import { HarnessError } from '@deepseek-ai/dsh-error'
import type { Message, ToolHistory } from '@deepseek-ai/dsh-llm'
import {
  isPluginRecordType,
  needsInheritedSeedMarker,
  replaySurfaceEvents,
  SessionLogOffset,
  SessionSeq,
  SurfaceManager,
  validateSessionEventData,
} from '@deepseek-ai/dsh-session'
import type {
  EpochHeader,
  PluginRecordType,
  RequestContext,
  SessionEvent,
  SessionEventInput,
  SessionEventMap,
  SessionEventType,
  SessionConstructionOptions,
  SessionHeader,
  SessionId,
  SessionMessageProjection,
  SessionSurface,
  SurfaceEventType,
  SurfaceIntent,
} from '@deepseek-ai/dsh-session'
import type { Session as SessionInterface } from '@deepseek-ai/dsh-session'
import { SESSION_STATE_UNREGISTERED } from '@deepseek-ai/dsh-session-data'
import type { ReadonlySessionData, SessionData } from '@deepseek-ai/dsh-session-data'
import { requestContextStateDefinition, requestHeaderStateDefinition } from './request-header.ts'
import { snapshotToolHistory, toolHistoryStateDefinition } from './tool-history.ts'
import type { ToolHistoryState } from './tool-history.ts'

type SessionCallback = (...args: unknown[]) => unknown

/**
 * Resolve one listener snapshot, including Cordis's internal dispatch checks.
 * @param ctx - the context whose `events.dispatch` resolves the listeners.
 * @param args - the event arguments the listeners receive.
 * @returns the listeners in dispatch order, safe to call after the dispatch returns.
 */
export function collectSessionCallbacks(ctx: Context, args: unknown[]): SessionCallback[] {
  return [...ctx.events.dispatch('emit', args)] as SessionCallback[]
}

/**
 * Invoke one resolved observe-only listener snapshot with per-listener containment.
 * @param ctx - the context whose logger reports a rejected listener.
 * @param name - the observe-only event name, for the report.
 * @param id - the Session the event belongs to, for the report.
 * @param args - the event arguments passed to every listener.
 * @param callbacks - the snapshot from `collectSessionCallbacks`.
 */
export function invokeContainedSessionObservers(
  ctx: Context,
  name: 'session/event' | 'session/disposed',
  id: SessionId,
  args: unknown[],
  callbacks: SessionCallback[],
): void {
  for (const callback of callbacks) {
    try {
      const returned: unknown = callback(...args)
      void Promise.resolve(returned).catch((error: unknown) => {
        ctx.logger.warn(`session "${id}": ${name} listener rejected: ${String(error)}`)
      })
    } catch (error: unknown) {
      ctx.logger.warn(`session "${id}": ${name} listener threw: ${String(error)}`)
    }
  }
}

/** All mutable lifecycle state for one exact store entry. */
export interface SessionEntry {
  readonly id: SessionId
  readonly session: SessionInterface
  readonly carrier: Scoped<SessionInterface>
  readonly emitCtx: Context
  announcement: 'pending' | 'dispatching' | 'complete' | 'failed'
  appending: boolean
  detachRequested: boolean
  detach(): void
}

/** Store-owned Sessions retain a null entry while unentered; absent keys are independent. */
export const attachments = new WeakMap<SessionInterface, SessionEntry | null>()


/**
 * Type one constructed plugin record as a log event after checking its type
 * against the plugin record grammar. A restored Session already holds events
 * whose types are outside `SessionEventMap` when they are marked ignorable;
 * a plugin record is such an event.
 * @param value - the frozen record envelope built by {@link Session}.
 * @throws when the record type is outside the plugin record grammar.
 */
function assertPluginRecordEvent(value: unknown): asserts value is SessionEvent {
  const { type } = value as { readonly type: string }
  if (!isPluginRecordType(type)) {
    throw new Error(`plugin record type "${type}" must be "plugin:" followed by lowercase slash-separated segments`)
  }
}

/** Module-private access to {@link Session}'s record commit, assigned once by its static block. */
let commitRecord: (session: Session, type: PluginRecordType, data: unknown) => SessionSeq

/**
 * Commit one plugin record through the Session instance's private log append.
 * @param session - the Session whose log receives the record.
 * @param type - record type, checked against the plugin record grammar by the caller.
 * @param data - JSON payload, snapshotted before it enters the log.
 * @returns the sequence number of the committed record.
 */
export function commitPluginRecord(session: Session, type: PluginRecordType, data: unknown): SessionSeq {
  return commitRecord(session, type, data)
}


/** Copy live append inputs before sequence assignment. */
function snapshotAppend(
  type: SessionEventType,
  data: SessionEventMap[SessionEventType] | undefined,
  opts: SurfaceIntent | undefined,
  subject: string,
) {
  const surfaceOp = opts?.surfaceOp
  const sourceEventSeqs = opts?.sourceEventSeqs
  const dataSnapshot = snapshotJsonValue(data)
  if (dataSnapshot === undefined) throw new Error(`${subject} carries non-JSON-serializable data`)
  const surface = snapshotJsonValue({
    ...sourceEventSeqs === undefined ? {} : { sourceEventSeqs },
    ...surfaceOp === undefined ? {} : { surfaceOp },
  })
  if (surface === undefined) throw new Error(`${subject} carries non-JSON-serializable surface metadata`)
  return { type, data: dataSnapshot, surface }
}

/** Construct and validate one live event from detached inputs. */
function createAppendEvent(snapshot: ReturnType<typeof snapshotAppend>, seq: SessionSeq): SessionEvent {
  const { type, data, surface } = snapshot
  const event = deepFreeze({ type, seq, time: Date.now(), data, ...surface } as SessionEvent)
  validateSessionEventData(event, `session event "${type}" at seq ${seq}`)
  return event
}

/**
 * An event-sourced session: an append-only log of {@link SessionEvent}s.
 *
 * Plain class (not a Service) — instances are constructed over session data,
 * and plugins reach live instances through `ctx.sessions`.
 */
export class Session implements SessionInterface {
  /**
   * Surface-accepted references to the data's events, read by the surface and
   * the incremental folds. Transitional: it holds the same event objects as the
   * data's log, and every append pushes to both.
   */
  private log: SessionEvent[] = []
  /** The data this Session was constructed from; every append and event read goes through it. */
  private readonly data: SessionData
  private batchPublication: SessionEvent | undefined
  /** Single incremental owner of surface acceptance and projection state. */
  private readonly surfaceManager: SurfaceManager

  get surface(): SessionSurface {
    return this.surfaceManager
  }

  readonly header: SessionHeader

  readonly inheritedEventCount: SessionLogOffset

  get id(): SessionId {
    return this.header.id
  }

  readonly firstLiveSeq: SessionLogOffset

  readonly firstLifecycleSeq: SessionLogOffset

  /**
   * Construct a detached Session over data that no other Session was
   * constructed from: replay its events through the surface and append the
   * marker that `mode` requires. Appends go through the data.
   * @param data - writable data whose header, events, and inherited cut are validated.
   * @param options.mode - `create` for new data, `restore` for opened stored data.
   * @param options.projections - pure interpreters for plugin-owned message changes.
   * @returns a detached session.
   * @throws when an event fails surface replay or requires a missing message interpreter.
   */
  static fromData(
    data: SessionData,
    options: SessionConstructionOptions & { readonly projections?: readonly SessionMessageProjection[] },
  ): Session {
    return new Session(data, options.mode, options.projections)
  }

  private constructor(
    data: SessionData,
    mode: 'create' | 'restore',
    projections: readonly SessionMessageProjection[] = [],
  ) {
    this.data = data
    this.surfaceManager = new SurfaceManager(this.log, SessionLogOffset(0), projections)
    // oxlint-disable-next-line typescript/no-deprecated -- Existing Session history read; migration deferred.
    replaySurfaceEvents(data.snapshotEvents(), this.log, this.surfaceManager)
    this.firstLiveSeq = SessionLogOffset(this.log.length)
    this.header = data.header
    const inheritedEventCount = data.inheritedEventCount
    this.inheritedEventCount = inheritedEventCount
    this.firstLifecycleSeq = mode === 'create' && this.header.isSeeded ? inheritedEventCount : this.firstLiveSeq
    // A fresh seeded child always owns one tagged marker at its inherited cut,
    // even when the copied prefix already ends in an ancestor marker. Restore
    // retains that durable marker and appends only the ordinary resume marker,
    // also to an empty stored log. A creation without fork lineage marks the
    // end of non-empty data; empty data, from an empty seed or from none,
    // stays empty.
    if (mode === 'create' && needsInheritedSeedMarker(this.header, this.log, inheritedEventCount)) {
      this.append('session/end-seed', { inherited: true })
    } else if ((mode === 'restore' || (!this.header.isSeeded && !data.isEmpty)) && this.log.at(-1)?.type !== 'session/end-seed') {
      this.append('session/end-seed', {})
    }
  }

  /**
   * Return the immutable event stored at one exact sequence number.
   * @deprecated Existing logic may remain unmigrated for now, but new calls are prohibited.
   * See the [Agent Note](../../../../.agents/notes/implemented/architecture/2026-09-09-deprecate-synchronous-session-event-reads.md).
   * @param seq - event sequence number.
   * @returns the accepted event, or undefined when the log does not contain it.
   */
  eventAt(seq: SessionSeq): SessionEvent | undefined {
    // oxlint-disable-next-line typescript/no-deprecated -- Existing Session history read; migration deferred.
    return this.data.eventAt(seq)
  }

  /**
   * Materialize an immutable snapshot of a half-open event sequence range.
   * A full current snapshot is reused until the next append; every previously
   * returned snapshot remains stable after later appends.
   * @deprecated Existing logic may remain unmigrated for now, but new calls are prohibited.
   * See the [Agent Note](../../../../.agents/notes/implemented/architecture/2026-09-09-deprecate-synchronous-session-event-reads.md).
   * @param fromSeq - non-negative inclusive sequence number; defaults to the log start.
   * @param toSeqExclusive - non-negative exclusive sequence number; defaults to the current end.
   * @returns a frozen array of the selected deeply frozen events.
   */
  snapshotEvents(
    fromSeq: SessionLogOffset = SessionLogOffset(0),
    toSeqExclusive: SessionLogOffset = this.seq,
  ): readonly SessionEvent[] {
    // oxlint-disable-next-line typescript/no-deprecated -- Existing Session history read; migration deferred.
    return this.data.snapshotEvents(fromSeq, toSeqExclusive)
  }

  /**
   * Read an immutable snapshot of a half-open event sequence range.
   * The range is captured when the call starts; later appends do not change the result.
   * @param fromSeq - non-negative inclusive sequence number; defaults to the log start.
   * @param toSeqExclusive - non-negative exclusive sequence number; defaults to the current end.
   * @returns a frozen array of the selected deeply frozen events.
   */
  readEvents(
    fromSeq: SessionLogOffset = SessionLogOffset(0),
    toSeqExclusive: SessionLogOffset = this.seq,
  ): Promise<readonly SessionEvent[]> {
    return this.data.readEvents(fromSeq, toSeqExclusive)
  }

  /**
   * Return the read-only view of this Session's data: the same object on every
   * call, sharing the log and seeing later appends.
   * @returns the data's view.
   */
  readonlyView(): ReadonlySessionData {
    return this.data.readonlyView()
  }

  /**
   * Return this Session's events after its fork-inherited prefix.
   * @deprecated Existing logic may remain unmigrated for now, but new calls are prohibited.
   * See the [Agent Note](../../../../.agents/notes/implemented/architecture/2026-09-09-deprecate-synchronous-session-event-reads.md).
   * @returns a fresh array containing child-owned events in log order.
   */
  ownEvents(): readonly SessionEvent[] {
    // oxlint-disable-next-line typescript/no-deprecated -- Deprecated reader delegates to the deprecated range read.
    return this.snapshotEvents(this.inheritedEventCount)
  }

  isOwnSeq(seq: SessionSeq): boolean {
    return seq >= this.inheritedEventCount && seq < this.seq
  }

  get seq(): SessionLogOffset {
    return this.data.seq
  }

  get currentBatchPublication(): SessionEvent | undefined {
    return this.batchPublication
  }

  append(inputs: readonly SessionEventInput[]): readonly SessionEvent[]

  append<T extends SessionEventType>(
    type: T,
    data: SessionEventMap[T],
    ...opts: T extends SurfaceEventType ? [opts: SurfaceIntent<T>] : []
  ): SessionEvent<T>
  append(
    type: SessionEventType | readonly SessionEventInput[],
    data?: SessionEventMap[SessionEventType],
    ...opts: [opts?: SurfaceIntent]
  ): SessionEvent | readonly SessionEvent[] {
    if (typeof type !== 'string') return this.#appendEvents(type)
    this.publicationEntry()
    const snapshot = snapshotAppend(type, data, opts[0], `session event "${type}"`)
    // Payload getters can detach the Session while the snapshots are read.
    const entry = this.publicationEntry()
    const event = createAppendEvent(snapshot, SessionSeq(this.log.length))
    this.commit(event, entry)
    return event
  }

  /**
   * Validate and publish consecutive events together. Observers see the complete log.
   * @param inputs - event payloads and surface intents in commit order.
   * @returns immutable committed events in the same order.
   * @throws before changing the log if any candidate or synchronous dispatch validation fails.
   */
  #appendEvents(inputs: readonly SessionEventInput[]): readonly SessionEvent[] {
    this.publicationEntry()
    if (inputs.length === 0) return []
    const snapshots = Array.from({ length: inputs.length }, (_, index) => {
      const input = inputs.at(index)
      if (input === undefined) throw new Error(`session batch has an empty member at index ${index}`)
      const [type, data, surfaceOpts] = input
      return snapshotAppend(type, data, surfaceOpts, `session batch member ${index} ("${type}")`)
    })
    // Payload getters may append to or detach the Session.
    const entry = this.publicationEntry()
    const startSeq = this.log.length
    const events = snapshots.map((snapshot, index) => createAppendEvent(snapshot, SessionSeq(startSeq + index)))
    const acceptSurface = this.surfaceManager.prepareBatch(events)
    if (entry !== undefined) entry.appending = true
    try {
      const publications = entry === undefined ? [] : events.map((event) => {
        const args: unknown[] = [this, event]
        const callbacks = collectSessionCallbacks(entry.emitCtx, [entry.carrier, 'session/event', ...args])
        return { event, args, callbacks }
      })
      for (const event of events) this.log.push(event)
      this.data.append(events)
      acceptSurface()
      if (entry !== undefined) {
        for (const { event, args, callbacks } of publications) {
          this.batchPublication = event
          invokeContainedSessionObservers(entry.emitCtx, 'session/event', entry.id, args, callbacks)
        }
      }
    } finally {
      this.batchPublication = undefined
      if (entry !== undefined) {
        entry.appending = false
        if (entry.detachRequested) entry.detach()
      }
    }
    return events
  }

  static {
    commitRecord = (session, type, data) => session.#appendRecord(type, data)
  }

  /**
   * Commit one plugin record; {@link appendPluginRecord} is the only caller.
   * @param type - record type, checked against the plugin record grammar.
   * @param data - JSON payload, snapshotted before it enters the log.
   * @returns the record's sequence number.
   */
  #appendRecord(type: PluginRecordType, data: unknown): SessionSeq {
    this.publicationEntry()
    const dataSnapshot = snapshotJsonValue(data)
    if (dataSnapshot === undefined) {
      throw new Error(`plugin record "${type}" carries non-JSON-serializable data`)
    }
    const entry = this.publicationEntry()
    const record: unknown = deepFreeze({
      type,
      seq: SessionSeq(this.log.length),
      time: Date.now(),
      data: dataSnapshot,
      ignorable: true,
    })
    assertPluginRecordEvent(record)
    this.commit(record, entry)
    return record.seq
  }

  /**
   * Require announced membership for store-owned Sessions and refuse reentrant publication.
   * @returns the current store attachment, or undefined for an independent Session.
   */
  private publicationEntry(): SessionEntry | undefined {
    const entry = attachments.get(this)
    if (entry === null) {
      throw new Error(`session "${this.id}" cannot append outside a SessionStore`)
    }
    if (entry !== undefined && entry.announcement !== 'complete') {
      throw new Error(`session "${this.id}" cannot append before session/created completes`)
    }
    if (entry?.appending) {
      throw new Error('session append cannot reenter while another append is being published')
    }
    return entry
  }

  /**
   * Accept one frozen candidate at the next sequence number, enter it into the
   * log, and notify `session/event` observers with per-listener containment.
   * @param event - the candidate built at the current log length.
   * @param entry - the attachment read before the candidate was built.
   */
  private commit(event: SessionEvent, entry: SessionEntry | undefined): void {
    this.surfaceManager.validateNext(event)

    if (entry !== undefined) entry.appending = true
    try {
      const callbackArgs: unknown[] = [this, event]
      const callbacks = entry === undefined
        ? undefined
        : collectSessionCallbacks(entry.emitCtx, [entry.carrier, 'session/event', ...callbackArgs])
      this.log.push(event)
      this.data.append([event])
      if (entry !== undefined && callbacks !== undefined) {
        invokeContainedSessionObservers(entry.emitCtx, 'session/event', entry.id, callbackArgs, callbacks)
      }
    } finally {
      if (entry !== undefined) {
        entry.appending = false
        if (entry.detachRequested && entry.announcement !== 'dispatching') entry.detach()
      }
    }
  }

  /** Header {@link requestHeader} froze last; the same object is not frozen again. */
  private frozenHeader: EpochHeader | undefined

  /**
   * The {@link EpochHeader} in force after the log's last header event — the
   * header the NEXT request will be compared against — or undefined before
   * the first `request/header` snapshot. Read from the `requestHeader` state
   * the Store registers on `sessionData`.
   * @returns the immutable header, or undefined when no header event exists yet.
   */
  requestHeader(): EpochHeader | undefined {
    const entry = this.data.getState(requestHeaderStateDefinition.key)
    if (entry?.meta.error) throw entry.error
    const header = (entry?.value as EpochHeader | null | undefined) ?? undefined
    // Frozen before it is returned: the header is session state exposed by
    // reference — a consumer mutating it in place (instead of building a
    // replacement) would desync every later comparison against the log, so
    // mutation throws instead.
    if (header !== undefined && header !== this.frozenHeader) this.frozenHeader = deepFreeze(header)
    return header
  }

  /** Route metadata {@link requestContext} froze last; the same object is not frozen again. */
  private frozenContext: RequestContext | undefined

  /**
   * Return the latest resolved route metadata, or `undefined` before the first
   * `request/context` event. Read from the `requestContext` state the Store
   * registers on `sessionData`.
   * @returns the latest immutable route metadata.
   */
  requestContext(): RequestContext | undefined {
    const entry = this.data.getState(requestContextStateDefinition.key)
    if (entry?.meta.error) throw entry.error
    const context = (entry?.value as RequestContext | null | undefined) ?? undefined
    if (context !== undefined && context !== this.frozenContext) this.frozenContext = deepFreeze(context)
    return context
  }

  /** Tool history {@link toolHistory} froze last; the same object is not frozen again. */
  private frozenToolHistory: ToolHistory | undefined

  /**
   * Return the capability-independent tool history for request projection.
   * Read from the `toolHistory` state the Store registers on `sessionData`.
   * @returns the immutable snapshot: the current series' active declarations
   * with the historical additions recorded by developer messages, or the
   * complete active declarations alone while the latest header lacks its
   * update record.
   * @throws `HarnessError` with code `SESSION_STATE_UNREGISTERED` when the state is not registered.
   */
  toolHistory(): ToolHistory {
    const entry = this.data.getState(toolHistoryStateDefinition.key)
    if (entry?.meta.error) throw entry.error
    const state = entry?.value as ToolHistoryState | undefined
    if (state === undefined) {
      throw new HarnessError(`session "${this.id}" has no registered "${toolHistoryStateDefinition.key}" state`, SESSION_STATE_UNREGISTERED)
    }
    const snapshot = snapshotToolHistory(state)
    if (snapshot !== this.frozenToolHistory) this.frozenToolHistory = deepFreeze(snapshot)
    return snapshot
  }

  /** The derived-message cache: frozen projections, extended per unseen node. */
  private derived: Message[] = []
  /** Surface position (nodes projected) the cache has reached. */
  private derivedNodes = 0
  /** {@link SurfaceManager.contentGeneration} the cache was built under. */
  private derivedGeneration = 0

  deriveMessages(): Message[] {
    const surface = this.surface
    const nodes = surface.nodes
    const generation = surface.contentGeneration
    if (generation !== this.derivedGeneration) {
      this.derived = []
      this.derivedNodes = 0
      this.derivedGeneration = generation
    }
    for (const seq of nodes.slice(this.derivedNodes)) {
      // Surface sequences are built from this.log — seq is always a valid
      // index by construction. The non-null assertion expresses that invariant.
      // oxlint-disable-next-line typescript/no-non-null-assertion
      const msg = this.deriveEventMessage(this.log[seq]!)
      // A surface node is one of the five message-producing types, but an
      // empty-content assistant/message (a max-tokens step that hosts only
      // usage) derives to null and must not enter the transcript.
      if (msg) this.derived.push(msg)
    }
    this.derivedNodes = nodes.length
    return [...this.derived]
  }

  deriveEventMessage(event: SessionEvent): Message | null {
    return this.surfaceManager.deriveEventMessage(event)
  }
}
