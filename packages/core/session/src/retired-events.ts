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

/** Payload of a retained `web/deepseek-search-llm-request` event. */
export interface RetiredDeepSeekSearchLlmRequestEventData {
  /** Resolved endpoint the auxiliary search request was sent to. */
  readonly baseURL: string
  /** `anthropic-version` header value the request carried. */
  readonly apiVersion: string
  /** Exact secret-free JSON body sent to the provider. */
  readonly body: unknown
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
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
