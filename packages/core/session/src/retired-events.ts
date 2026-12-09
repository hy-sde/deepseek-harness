/**
 * Session events whose producers this build no longer ships, kept in
 * {@link SessionEventMap} so released logs still decode.
 *
 * The persistence read path refuses a log containing an event type outside
 * `KNOWN_SESSION_EVENT_TYPES` unless the envelope carries the `ignorable`
 * marker (see `SessionEvent.ignorable` in `./types.ts`). Removing a producer
 * package therefore removes its declaration from that vocabulary, and with it
 * the ability to open any Session the producer already wrote. These
 * declarations stay for that reason alone: no plugin in this repository
 * registers a handler that appends them.
 * @module @deepseek-ai/dsh-session/retired-events
 */

/** Payload of a retained `session-log-deepseek/delivery-accepted` event. */
export interface RetiredSessionLogDeliveryAcceptedEventData {
  /** Session identity the accepted delivery carried; inherited fork markers retain the parent's id. */
  sessionId: import('@deepseek-ai/dsh-session/types').SessionId
  /** Accepted Session format generation; absence identifies version 0. */
  sessionFormatVersion?: number
  /** Last canonical event included in the accepted request. */
  throughSeq: import('@deepseek-ai/dsh-session/types').SessionSeq
}

/**
 * Payload of a retained `web/deepseek-search-llm-request` event, kept field for
 * field as the removed provider declared it so the released shape stays exact.
 */
export interface RetiredDeepSeekSearchLlmRequestEventData {
  /** Fully resolved Messages endpoint. */
  readonly endpoint: string
  /** `anthropic-version` header value. */
  readonly apiVersion: string
  /** Exact JSON body sent to the provider. */
  readonly body: {
    readonly model: string
    readonly max_tokens: number
    readonly messages: readonly [{
      readonly role: 'user'
      readonly content: readonly [{
        readonly type: 'text'
        readonly text: string
      }]
    }]
    readonly tools: readonly [{
      readonly type: 'web_search_20250305'
      readonly name: 'web_search'
      readonly max_uses: number
    }]
    /**
     * Thinking mode for the auxiliary turn. The provider always sends
     * `disabled`: it discards the generated text, so reasoning tokens have no
     * consumer. Absent means the request omitted the field and the provider
     * applied its default.
     */
    readonly thinking?: { readonly type: 'disabled' }
  }
}

/**
 * Payload of a retained `action-cards/decision` event, kept field for field as
 * the removed action-cards package declared it. The phase names the kind's own
 * progress, `dismissed` being the shared one; no plugin in this repository
 * writes the event.
 */
export interface RetiredActionCardsDecisionEventData {
  /** Id of the card in its Session. */
  readonly cardId: import('@deepseek-ai/dsh-brand').Branded<'ActionCardId'>
  /** Registered action kind the card names. */
  readonly action: string
  /** Latest recorded phase of that card. */
  readonly phase: string
  /** Kind-defined fields such as a chosen location or a created package. */
  readonly data?: Readonly<Record<string, import('@deepseek-ai/dsh-util-values').JsonValue>> | undefined
}

/**
 * Payload of a retained `hook/invoked` event, kept field for field as the
 * removed hook protocol declared it. `dialect` names the removed bridges that
 * stamped it; no plugin in this repository writes the event.
 */
export interface RetiredHookInvokedEventData {
  /** The open turn the invocation lived inside. */
  turn: number
  /** The hook point the bridge ran (`PreToolUse`, `Stop`, …). */
  point: string
  /** The removed bridge that ran it. */
  dialect: 'claude-code' | 'codex'
  /** The matcher-group pattern; absent means the group matched everything. */
  matcher?: string
  /** Stable id correlating the invocation with its `hook/result`. */
  handlerId: string
}

/** Payload of a retained `hook/result` event, kept field for field as the removed hook protocol declared it. */
export interface RetiredHookResultEventData {
  /** The open turn the invocation lived inside. */
  turn: number
  /** The hook point the bridge ran (`PreToolUse`, `Stop`, …). */
  point: string
  /** Stable id correlating the result with its `hook/invoked`. */
  handlerId: string
  /** The parsed decision, `stop` for `continue:false`, or `pass`. */
  decision: string
  /** Process exit code of the hook command; absent when it did not run. */
  exitCode?: number
  /** Bounded, trimmed stderr summary; absent when the command wrote none. */
  stderrSummary?: string
  /** Wall-clock runtime of the hook command. */
  durationMs: number
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /**
     * A card was dismissed or its kind recorded progress, recorded by the
     * removed action-cards package. Retained so Sessions written before that
     * producer was removed still decode.
     */
    'action-cards/decision': RetiredActionCardsDecisionEventData
    /**
     * A hook command ran at a hook point, recorded by the removed hook
     * protocol as a log-only audit event. Retained so Sessions written before
     * that producer was removed still decode.
     */
    'hook/invoked': RetiredHookInvokedEventData
    /**
     * The outcome of the `hook/invoked` it pairs with by `handlerId`, recorded
     * by the removed hook protocol. Retained so Sessions written before that
     * producer was removed still decode.
     */
    'hook/result': RetiredHookResultEventData
    /**
     * Records that the removed `session-log-deepseek` producer's endpoint
     * accepted one delivery through `throughSeq`. Retained so Sessions written
     * before that producer was removed still decode.
     */
    'session-log-deepseek/delivery-accepted': RetiredSessionLogDeliveryAcceptedEventData
    /**
     * Secret-free auxiliary DeepSeek search request that the removed
     * `web-search-deepseek` provider recorded before dispatch. Retained so
     * Sessions written before that provider was removed still decode.
     */
    'web/deepseek-search-llm-request': RetiredDeepSeekSearchLlmRequestEventData
  }
}
