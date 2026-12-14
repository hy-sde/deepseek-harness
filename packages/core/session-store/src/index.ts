/**
 * Event-sourced session service: append-only session log, in-memory store, and
 * the derived LLM message history. Persistence is a plugin concern (subscribe
 * to `session/event`, drain on `session/flush`).
 *
 * @module @deepseek-ai/dsh-session-store
 */

import { Context, Service } from '@deepseek-ai/cordis'
import { scopeOf, scopeTarget } from '@deepseek-ai/dsh-scope'
import type { SessionId, SessionMessageProjection, SessionConstructionOptions } from '@deepseek-ai/dsh-session'
import type { Session as SessionInterface, SessionStore as SessionStoreInterface } from '@deepseek-ai/dsh-session'
import type { SessionData } from '@deepseek-ai/dsh-session-data'
import { Session, attachments, collectSessionCallbacks, invokeContainedSessionObservers } from './session.ts'
import type { SessionEntry } from './session.ts'
import { requestContextStateDefinition, requestHeaderStateDefinition } from './request-header.ts'
import { toolHistoryStateDefinition } from './tool-history.ts'

export type { Session } from './session.ts'

/**
 * In-memory session store (`ctx.sessions`).
 *
 * Persistence is intentionally not implemented here — the agent lifecycle
 * attaches a session-log writer to each published session's write handle;
 * a session published outside that lifecycle persists nothing.
 */
export class SessionStore extends Service implements SessionStoreInterface {
  private store = new Map<SessionId, SessionEntry>()
  private readonly projections: SessionMessageProjection[] = []

  get messageProjections(): readonly SessionMessageProjection[] {
    return this.projections
  }

  registerMessageProjection(projection: SessionMessageProjection): () => Promise<void> {
    if (this.projections.some(item => item.type === projection.type)) {
      throw new Error(`session message projection "${projection.type}" is already registered`)
    }
    return this.ctx.effect(() => {
      this.projections.push(projection)
      return () => { this.projections.splice(this.projections.indexOf(projection), 1) }
    }, 'sessions.registerMessageProjection()')
  }

  constructor(ctx: Context) {
    super(ctx, 'sessions')
    ctx.inject(['typert'], (typeCtx) => {
      typeCtx.typert.lookups.register('session', {
        parameter: 'session',
        wire: 'sessionId',
        resource: 'session',
        hostTypeSymbol: '@deepseek-ai/dsh-session#Session',
        wireTypeSymbol: '@deepseek-ai/dsh-session/types#SessionId',
        resolve: sessionId => this.get(sessionId),
      })
    })
    ctx.inject(['sessionData'], async (dataCtx) => {
      await Promise.all([
        dataCtx.sessionData.register(requestHeaderStateDefinition),
        dataCtx.sessionData.register(requestContextStateDefinition),
        dataCtx.sessionData.register(toolHistoryStateDefinition),
      ])
    })
  }

  /**
   * Construct a store-owned, unentered Session from data that no other Session
   * was constructed from, with the store's message interpreters. Pairs with
   * {@link enter} + {@link announce}.
   * @param data - writable data; the caller still owns it when this throws.
   * @param options.mode - `create` for new data, `restore` for opened stored data.
   * @returns the store-owned session, not yet entered and read-only until announced.
   * @throws if a session with the data's id already exists or surface replay fails.
   */
  prepare(data: SessionData, options: SessionConstructionOptions): Session {
    const id = data.header.id
    if (this.store.has(id)) throw new Error(`session "${id}" already exists`)
    const session = Session.fromData(data, { mode: options.mode, projections: this.projections })
    attachments.set(session, null)
    return session
  }

  enter(session: SessionInterface): () => void {
    const id = session.id
    const carrier = scopeTarget(session, scopeOf(this.ctx))
    // This is the authoritative collision boundary after arbitrary unpublished
    // preparation. Only one exact same-id transaction can publish.
    if (this.store.has(id)) throw new Error(`session "${id}" already exists`)
    if (attachments.get(session) != null) throw new Error(`session "${id}" is already attached to a store`)
    const entry: SessionEntry = {
      id,
      session,
      carrier,
      emitCtx: this.ctx,
      announcement: 'pending',
      appending: false,
      detachRequested: false,
      detach: () => { this.detachEntered(entry) },
    }
    this.store.set(id, entry)
    attachments.set(session, entry)
    let entered = true
    const detach = (): void => {
      if (!entered) return
      entered = false
      // A lifecycle listener may own the advanced detach capability. Keep the
      // entry and its publication hooks live until synchronous creation or append
      // publication unwinds, then publish the paired disposal edge.
      if (entry.announcement === 'dispatching' || entry.appending) {
        entry.detachRequested = true
        return
      }
      entry.detach()
    }
    return detach
  }

  /** Remove one exact entered session and emit its paired disposal when announced. */
  private detachEntered(entry: SessionEntry): void {
    entry.detachRequested = false
    // A stale capability cannot remove observers or storage belonging to a
    // later same-id lifecycle.
    /* v8 ignore next -- enter() rejects replacement while this single-shot detach capability is live. */
    if (this.store.get(entry.id) !== entry) return
    this.store.delete(entry.id)
    attachments.set(entry.session, null)
    if (entry.announcement !== 'pending') this.emitDisposed(entry)
  }

  announce(session: SessionInterface): void {
    const entry = this.liveEntryFor(session)
    if (entry.announcement !== 'pending') {
      throw new Error(`session "${entry.id}" was already announced`)
    }
    // Partial creation dispatch still requires disposal on rollback; listeners
    // cannot recursively begin another announcement.
    const callbackArgs: unknown[] = [session]
    entry.announcement = 'dispatching'
    try {
      const callbacks = collectSessionCallbacks(this.ctx, [entry.carrier, 'session/created', session])
      for (const callback of callbacks) {
        // Synchronous throws intentionally propagate and veto publication; the
        // yielded detach then emits the paired disposal edge. An async function
        // is nevertheless assignable to a void listener, so observe its returned
        // promise: rejection is too late to roll back and must be logged instead
        // of becoming unhandled.
        const returned: unknown = callback(...callbackArgs)
        void Promise.resolve(returned).catch((error: unknown) => {
          this.ctx.logger.warn(`session "${entry.id}": session/created listener rejected: ${String(error)}`)
        })
      }
      entry.announcement = 'complete'
    } catch (error: unknown) {
      entry.announcement = 'failed'
      throw error
    } finally {
      if (entry.detachRequested) entry.detach()
    }
  }

  /** Emit the paired teardown notification with per-listener containment. */
  private emitDisposed(entry: SessionEntry): void {
    const callbackArgs: unknown[] = [entry.session]
    try {
      const callbacks = collectSessionCallbacks(this.ctx, [entry.carrier, 'session/disposed', entry.session])
      invokeContainedSessionObservers(this.ctx, 'session/disposed', entry.id, callbackArgs, callbacks)
    } catch (error: unknown) {
      // `emit()` aggregates listener failures; name their messages. Any other
      // thrown value keeps its own text so the containment log never throws.
      /* v8 ignore next -- the dispatch contract throws AggregateError */
      const members = error instanceof AggregateError ? ` [${error.errors.map(String).join('; ')}]` : ''
      this.ctx.logger.warn(`session "${entry.id}": session/disposed dispatch threw: ${String(error)}${members}`)
    }
  }

  async flush(session: SessionInterface): Promise<boolean> {
    const { carrier } = this.liveEntryFor(session)
    const callbackArgs: unknown[] = [session]
    const callbacks = collectSessionCallbacks(this.ctx, [carrier, 'session/flush', session])
    const results = await Promise.allSettled(callbacks.map((callback) => {
      try {
        return callback(...callbackArgs)
      } catch (error: unknown) {
        // Preserve the listener's exact rejection value; flush is a caller-owned
        // failure boundary, and Cordis listeners may throw arbitrary values.
        // oxlint-disable-next-line typescript/prefer-promise-reject-errors
        return Promise.reject(error)
      }
    }))
    const failure = results.find((result): result is PromiseRejectedResult => result.status === 'rejected')
    if (failure !== undefined) throw failure.reason
    return callbacks.length > 0
  }

  /** Return the exact live entry; detached/prepared objects reject. */
  private liveEntryFor(session: SessionInterface): SessionEntry {
    const entry = attachments.get(session)
    if (entry == null || this.store.get(entry.id) !== entry) {
      throw new Error(`session "${session.id}" is not live in this store`)
    }
    return entry
  }

  get(id: SessionId): SessionInterface | undefined {
    return this.store.get(id)?.session
  }

  list(): SessionInterface[] {
    return [...this.store.values()].map(entry => entry.session)
  }

}

export default SessionStore
