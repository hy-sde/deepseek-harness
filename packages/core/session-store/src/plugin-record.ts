/**
 * The write side of experimental plugin records: an event marked `ignorable`
 * whose type is declared in {@link PluginRecordMap}, outside
 * {@link SessionEventMap}. Read records back with `pluginRecordOf` from
 * `@deepseek-ai/dsh-session`.
 *
 * @module @deepseek-ai/dsh-session-store/plugin-record
 */

import type { PluginRecordMap, PluginRecordType, SessionSeq } from '@deepseek-ai/dsh-session'
import type { Session as SessionInterface } from '@deepseek-ai/dsh-session'
import { commitPluginRecord } from './session.ts'
import type { Session } from './session.ts'

/**
 * Append one experimental plugin record: an event marked `ignorable` whose
 * type is declared in {@link PluginRecordMap}, outside {@link SessionEventMap}.
 * The plugin record catalog lists it separately from released event schemas.
 * A reader that does not recognize the type retains and skips the record, which never
 * enters the model-visible surface, and fork and resume carry it with the rest
 * of the log. A Session format migration retains records on a best-effort
 * basis, so a record holds plugin-owned state that its owner can lose without
 * changing how the rest of the log is interpreted.
 *
 * Only production source under `packages/experimental/` may call this
 * function; the `verify-plugin-record-callers` gate rejects any other
 * production caller in this repository. Read records back with
 * {@link pluginRecordOf}.
 * @param session - the Session whose log receives the record.
 * @param type - declared record name: `plugin:` followed by slash-separated
 *   segments of lowercase letters, digits, `.`, `_`, and `-`, each starting
 *   with a letter or digit.
 * @param data - JSON payload, snapshotted before it enters the log.
 * @returns the sequence number of the committed record.
 * @throws when a store-owned Session is unentered or its creation announcement
 *   has not completed, when `type` is outside
 *   that grammar, when `data` is not losslessly
 *   JSON-serializable, or when the call reenters another append's publication;
 *   a rejected record does not change the log.
 */
export function appendPluginRecord<K extends Extract<keyof PluginRecordMap, PluginRecordType>>(
  session: SessionInterface,
  type: K,
  data: NoInfer<PluginRecordMap[K]>,
): SessionSeq {
  return commitPluginRecord(session as Session, type, data)
}
