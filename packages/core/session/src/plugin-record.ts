/**
 * Experimental plugin records: log events whose type is declared in
 * {@link PluginRecordMap} instead of {@link SessionEventMap}. A reader that
 * does not recognize one retains and skips it, so a record never enters the
 * model-visible surface; fork and resume carry it with the rest of the log.
 *
 * @module @deepseek-ai/dsh-session/plugin-record
 */

import type { PluginRecord, PluginRecordType, SessionEvent } from './types.ts'

/** The event type name grammar a plugin record follows. */
const PLUGIN_RECORD_TYPE = /^plugin:[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*$/u

/**
 * Whether one event type name follows the plugin record grammar.
 * @param type - an event type name.
 * @returns whether the name is a {@link PluginRecordType}.
 */
export function isPluginRecordType(type: string): type is PluginRecordType {
  return PLUGIN_RECORD_TYPE.test(type)
}

/**
 * Read one committed event as a plugin record. The V3-to-V4 format edge also
 * renames each unknown ignorable V3 event into the `plugin:` namespace, so an
 * owner names its records under its own package name and validates `data`.
 * @param event - any committed Session event, live or restored.
 * @returns the record, or undefined when the event is not an ignorable event
 *   whose type follows the plugin record grammar.
 */
export function pluginRecordOf(event: SessionEvent): PluginRecord | undefined {
  const type: string = event.type
  if (event.ignorable !== true || !isPluginRecordType(type)) return undefined
  return { type, seq: event.seq, time: event.time, data: event.data }
}
