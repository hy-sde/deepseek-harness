/**
 * Detached in-memory Session for tests that need a Session value without a store.
 * @module @deepseek-ai/dsh-agent-loop-testkit/detached-session
 */

import { buildSessionHeader, checkSessionLog } from '@deepseek-ai/dsh-session'
import type { Session, SessionEvent, SessionHeader, SessionId } from '@deepseek-ai/dsh-session'
import { ArraySessionData } from '@deepseek-ai/dsh-session-data'
import { Context } from '@deepseek-ai/cordis'
import { Session as DetachedSession } from '@deepseek-ai/dsh-session-store/src/session.ts'
import { MemorySessionDataService } from './session-data.ts'
import { SessionLogOffset } from '@deepseek-ai/dsh-session/types'

/**
 * Build one Session over in-memory data, for tests that read a Session value
 * without persistence or a mounted store.
 * @param id - Session identity; an explicit header must carry the same id.
 * @param seed - replay events contiguous from seq 0.
 * @param header - complete storage metadata; a header is built from `id` when omitted.
 * @returns a detached Session whose appends stay in memory.
 * @throws when the header, envelopes, sequence, or surface log fails validation.
 */
export function createSyntheticSession(
  id: SessionId,
  seed: readonly SessionEvent[] = [],
  header: SessionHeader = buildSessionHeader(id),
): Session {
  if (header.id !== id) {
    throw new Error(`session header id "${header.id}" does not match session id "${id}"`)
  }
  const log = checkSessionLog(id, header, seed, SessionLogOffset(0), 'snapshot')
  // The in-memory data binds a service for its state map, as every array data does.
  const service = new MemorySessionDataService(new Context())
  return DetachedSession.fromData(new ArraySessionData(log, service), { mode: 'create' })
}
