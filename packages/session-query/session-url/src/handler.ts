/**
 * The `session://` internal-URL handler: exposes the harness's own recorded
 * history (live + persisted sessions) to the read/grep/write tools as
 * FS-shaped URLs through the shared `ctx.internalUrls` registry.
 *
 * URL surface:
 * - `session://*` (or `session://list`) — directory listing of known sessions.
 * - `session://<id>` — rendered transcript of one session
 *   (`seq | type | time` plus indented semantic text per event).
 * - `session://<id>/outline` — the session's turn outline: one bounded entry
 *   per turn boundary (prompt/response previews from the turnOutline
 *   projection fold) plus per-turn tool calls, failures, and compaction
 *   digests.
 * - `session://<id>/event` — directory listing of that session's event seqs.
 * - `session://<id>/event/<seq>` — one exact event as JSON.
 * - `session://search?q=<terms>` — FTS-backed cross-session search hits
 *   (degrades to an explanatory note when the deployment disables content
 *   search via `openAt: 'never'`).
 *
 * Because this registers a scheme in the shared router, both `read` and
 * `grep` reach it without new tool code: `grep session://<id>` materializes
 * the transcript and searches it with the same ripgrep pipeline it uses for
 * any other resource.
 *
 * Every resolved resource is immutable (agents never rewrite history through
 * a file-shaped URL) and is produced from the same live-preferred logical
 * corpus the session-query tools read.
 * @module @deepseek-ai/dsh-session-url/handler
 */

import type {
  InternalResource,
  ParsedInternalUrl,
  ProtocolHandler,
  ResolveContext,
  UrlCompletion,
} from '@deepseek-ai/dsh-internal-urls'
import {
  SessionQueryError,
  extractSessionEventText,
  type SessionLogSnapshot,
  type SessionQueryEngine,
  type SessionSearchRequest,
} from '@deepseek-ai/dsh-session-query'
import type { CompactionResult } from '@deepseek-ai/dsh-compaction'
import type { SessionEvent, SessionId, TurnEndReason } from '@deepseek-ai/dsh-session'
import { foldTurnOutline } from '@deepseek-ai/dsh-session-turn-outline'
import type { TurnOutlineState } from '@deepseek-ai/dsh-session-turn-outline'

/** Cap on sessions rendered by one `session://*` listing. */
export const SESSION_LISTING_CAP = 200
/** Cap on events rendered into a displayed transcript (`read`). */
export const TRANSCRIPT_EVENT_CAP = 600
/** Cap on events materialized for a search consumer (`grep`, `pathOnly`). */
export const TRANSCRIPT_PATH_ONLY_EVENT_CAP = 12_000
/** Per-event semantic text length shown in a displayed transcript. */
export const EVENT_TEXT_MAX_CHARS = 400
/** Cap on one event's serialized JSON; oversized events degrade to text. */
export const EVENT_JSON_MAX_BYTES = 128_000
/** Page size for `session://search?q=…`. */
export const SESSION_SEARCH_LIMIT = 25
/** Cap on turns rendered into one `session://<id>/outline`. */
export const OUTLINE_TURN_CAP = 200
/** Cap on distinct tool names listed for one outlined turn. */
export const OUTLINE_TOOL_NAMES_PER_TURN = 6
/** Cap on one tool name's label length in an outline tools line. */
export const OUTLINE_TOOL_NAME_MAX_CHARS = 40
/** Cap on compaction digests rendered into one `session://<id>/outline`. */
export const OUTLINE_DIGEST_CAP = 8
/** Per-digest text length shown in an outline. */
export const OUTLINE_DIGEST_MAX_CHARS = 200

/** The `SESSION_QUERY_SEARCH_DISABLED` error code carried by SessionQueryError. */
const SEARCH_DISABLED_CODE = 'SESSION_QUERY_SEARCH_DISABLED' as const

function isoTime(value: number): string {
  return new Date(value).toISOString()
}

/** One semantic-text sample for the displays: collapsed whitespace, capped. */
function eventText(event: SessionEvent, maxChars: number): string {
  const text = extractSessionEventText(event).replace(/\s+/g, ' ').trim()
  if (text.length <= maxChars) return text
  return `${text.slice(0, maxChars)}…`
}

function indented(text: string, prefix: string): string {
  return `${prefix}${text.replaceAll('\n', `\n${prefix}`)}`
}

/** Plural suffix for a count, so a listing never reads "1 sessions". */
function plural(count: number): string {
  return count === 1 ? '' : 's'
}

/** Cap a name for display so one malicious cwd/title cannot break the layout. */
function capLabel(value: string, maxChars: number): string {
  return value.length <= maxChars ? value : `${value.slice(0, maxChars)}…`
}

/**
 * Label for one turn's end. Error ends carry the failure message; every other
 * non-completed reason (including plugin-merged variants) labels by its kind.
 */
function turnEndLabel(reason: TurnEndReason): string {
  if (reason.kind === 'error') return `error — ${capLabel(reason.error.message, 160)}`
  if (reason.kind === 'completed') return ''
  return reason.kind
}

/** Turn-end labels keyed by turn number; only non-completed ends are recorded. */
function turnEndLabels(events: readonly SessionEvent[]): Map<number, string> {
  const labels = new Map<number, string>()
  for (const event of events) {
    if (event.type !== 'turn/end') continue
    const label = turnEndLabel(event.data.reason)
    if (label !== '') labels.set(event.data.turn, label)
  }
  return labels
}

/** Narrow to the declaration-merged compaction summary payload. */
function isCompactionDigest(event: SessionEvent): event is SessionEvent<'compaction/summary'> {
  return event.type === 'compaction/summary'
}

/** Count of events shadowed by one compaction summary. */
function compactionDigestCount(event: SessionEvent<'compaction/summary'>): number {
  // The merge types `data.shadowedSeqs`; `CompactionResult` is the namespace for the payload.
  const shadowed: CompactionResult['shadowedSeqs'] = event.data.shadowedSeqs
  return shadowed.length
}

/** Per-turn tool facts: distinct call names with counts, plus failed-result count. */
interface TurnToolFacts {
  calls: Map<string, number>
  failures: number
}

/** Tool calls and failed results keyed by turn number. */
function turnToolFacts(events: readonly SessionEvent[]): Map<number, TurnToolFacts> {
  const byTurn = new Map<number, TurnToolFacts>()
  const factsOf = (turn: number): TurnToolFacts => {
    const existing = byTurn.get(turn)
    if (existing !== undefined) return existing
    const created: TurnToolFacts = { calls: new Map(), failures: 0 }
    byTurn.set(turn, created)
    return created
  }
  for (const event of events) {
    if (event.type === 'tool/call') {
      const facts = factsOf(event.data.turn)
      facts.calls.set(event.data.name, (facts.calls.get(event.data.name) ?? 0) + 1)
    } else if (event.type === 'tool/result' && event.data.error !== undefined) {
      factsOf(event.data.turn).failures += 1
    }
  }
  return byTurn
}

/** The bounded `tools:` line for one outlined turn; empty when the turn called no tools. */
function outlineToolLines(facts: TurnToolFacts): string[] {
  const names = [...facts.calls.entries()]
    .slice(0, OUTLINE_TOOL_NAMES_PER_TURN)
    .map(([name, count]) => `${capLabel(name, OUTLINE_TOOL_NAME_MAX_CHARS)} ×${count}`)
  if (names.length === 0 && facts.failures === 0) return []
  const omitted = facts.calls.size - names.length
  const parts = names.length > 0 ? [`tools: ${names.join(', ')}`] : ['tools: (none recorded)']
  if (facts.failures > 0) parts.push(`${facts.failures} failed`)
  if (omitted > 0) parts.push(`+${omitted} more`)
  return [`  ${parts.join(' · ')}`]
}

function invalidUrl(): Error {
  return new Error('Invalid session:// URL. Expected session://* (listing), session://<id> (transcript), session://<id>/outline (turn outline), session://<id>/event (seq index), session://<id>/event/<seq> (exact event), or session://search?q=<terms>.')
}

/** `session://` handler with a bound query engine. */
export class SessionProtocolHandler implements ProtocolHandler {
  readonly scheme = 'session'
  readonly immutable = true

  constructor(private readonly query: SessionQueryEngine) {}

  /** Candidate completions for `session://<query>`: `*`, `search`, and session ids. */
  async complete(query?: string): Promise<UrlCompletion[]> {
    const needle = (query ?? '').trim()
    const staticCandidates: UrlCompletion[] = [
      { value: '*', label: 'session://*', description: 'List known sessions' },
      { value: 'search', label: 'session://search?q=…', description: 'Search past session texts' },
    ]
    const records = await this.query.listSessions()
    const sessions: UrlCompletion[] = records
      .sort((a, b) => b.header.createdAt - a.header.createdAt)
      .slice(0, SESSION_LISTING_CAP)
      .map(record => ({
        value: record.header.id,
        label: `session://${record.header.id}`,
        description: `Created ${isoTime(record.header.createdAt)}`,
      }))
    if (needle === '') return [...staticCandidates, ...sessions]
    return [...staticCandidates, ...sessions].filter(candidate => candidate.value.startsWith(needle))
  }

  async resolve(url: ParsedInternalUrl, context?: ResolveContext): Promise<InternalResource> {
    const host = url.rawHost
    if (host === '' || host === '*' || host === 'list') {
      if (url.pathSegments.length > 0) throw invalidUrl()
      return this.listSessions()
    }
    if (host === 'search') return this.search(url, context)
    return this.session(host as SessionId, url, context)
  }

  /** `session://*` — directory listing of the logical corpus (newest first). */
  private async listSessions(): Promise<InternalResource> {
    const records = (await this.query.listSessions()).slice(0, SESSION_LISTING_CAP)
    const titles = await this.titlesOf(records.map(record => record.header.id))
    const lines = records.length === 0
      ? ['No prior sessions found.']
      : [`Session URL listing (${records.length} session${plural(records.length)}, newest first):`]
    for (const record of records) {
      const title = capLabel(titles.get(record.header.id) ?? '', 120)
      const cwd = record.header.cwd === undefined ? '' : ` | cwd ${capLabel(record.header.cwd, 120)}`
      lines.push(`session://${record.header.id} — created ${isoTime(record.header.createdAt)}${cwd}${title === '' ? '' : ` | ${title}`}`)
    }
    if (records.length === SESSION_LISTING_CAP) {
      lines.push('', 'Listing capped. Read session://<id> for a transcript, or search with session://search?q=<terms>.')
    }
    lines.push('', 'Subresources:')
    lines.push('- session://<id> — transcript of one session')
    lines.push('- session://<id>/outline — turn outline of one session (bounded prompts/responses, tools, failures, digests)')
    lines.push('- session://<id>/event — seq index of one session')
    lines.push('- session://<id>/event/<seq> — one exact event as JSON')
    lines.push('- session://search?q=<terms> — FTS-backed cross-session search')
    return {
      url: 'session://*',
      content: lines.join('\n'),
      contentType: 'text/markdown',
      isDirectory: true,
    }
  }

  /** `session://search?q=…` (or `session://search/<terms>`) — FTS-backed hits. */
  private async search(url: ParsedInternalUrl, context?: ResolveContext): Promise<InternalResource> {
    const trimmed = (url.searchParams.get('q') ?? url.pathSegments.join(' ')).trim()
    if (trimmed.length === 0) {
      throw new Error('session://search needs a query. Use session://search?q=<terms> (URL-encoded) or session://search/<terms>')
    }
    const request: SessionSearchRequest = { query: trimmed.slice(0, 2000), limit: SESSION_SEARCH_LIMIT }
    let result
    try {
      result = await this.query.searchSessions(request, context?.signal !== undefined ? { signal: context.signal } : undefined)
    } catch (error: unknown) {
      if (error instanceof SessionQueryError && error.code === SEARCH_DISABLED_CODE) {
        return {
          url: url.rawHref,
          content: [
            'session search is disabled in this deployment (the session-query index configures openAt: \'never\').',
            '',
            'The read/list surface still works: session://<id> for a transcript, session://<id>/event/<seq> for one event, session://* for the listing.',
          ].join('\n'),
          contentType: 'text/plain',
          immutable: true,
          notes: ['Content search is a deployment choice; exact reads do not depend on it.'],
        }
      }
      throw error
    }
    const hits = result.items
    const titles = await this.titlesOf(hits.map(hit => hit.header.id))
    const lines = hits.length === 0
      ? [`No prior session matches "${trimmed}".`]
      : [`Session search results (${hits.length}) for "${trimmed}":`]
    for (const [index, hit] of hits.entries()) {
      const title = capLabel(titles.get(hit.header.id) ?? '', 120)
      lines.push('', `${index + 1}. session://${hit.header.id} — ${title}`)
      lines.push(`   Created: ${isoTime(hit.header.createdAt)}`)
      lines.push(`   Best match: seq ${hit.bestMatch.seq} | ${hit.bestMatch.type} | ${hit.bestMatch.snippet}`)
    }
    if (hits.length === SESSION_SEARCH_LIMIT) {
      lines.push('', 'Result page full. Narrow the query for more hits.')
    }
    return {
      url: url.rawHref,
      content: lines.join('\n'),
      contentType: 'text/markdown',
      immutable: true,
      notes: ['Search hits route through the FTS5 index; exact reads use session://<id>.'],
    }
  }

  /** Resolve `session://<id>` / `/outline` / `/event` / `/event/<seq>`; anything else is invalid. */
  private async session(id: SessionId, url: ParsedInternalUrl, context?: ResolveContext): Promise<InternalResource> {
    const [first, seqRaw] = url.pathSegments
    if (first === undefined) return this.transcript(id, url, context)
    if (first === 'outline') {
      if (url.pathSegments.length !== 1) throw invalidUrl()
      return this.outline(id, url)
    }
    if (first !== 'event') throw invalidUrl()
    if (seqRaw === undefined) return this.eventIndex(id, url)
    if (url.pathSegments.length === 2) return this.eventJson(id, seqRaw, url)
    throw invalidUrl()
  }

  /** `session://<id>` — rendered transcript of the complete raw event log. */
  private async transcript(id: SessionId, url: ParsedInternalUrl, context?: ResolveContext): Promise<InternalResource> {
    const snapshot = await this.readSessionOrThrow(id)
    const events = snapshot.events
    const cap = context?.pathOnly === true ? TRANSCRIPT_PATH_ONLY_EVENT_CAP : TRANSCRIPT_EVENT_CAP
    const shown = events.length <= cap ? events : events.slice(0, cap)
    const title = await this.titleOf(id)
    const header = snapshot.session
    const lines = [
      `Session ${id} — ${capLabel(title, 160)}`,
      `Created: ${isoTime(header.createdAt)}`,
      ...header.cwd !== undefined ? [`cwd: ${capLabel(header.cwd, 160)}`] : [],
      ...header.parentSession !== undefined ? [`Parent: ${header.parentSession}`] : [],
      `Events (${events.length}, showing ${shown.length}):`,
    ]
    for (const event of shown) {
      const text = eventText(event, EVENT_TEXT_MAX_CHARS)
      lines.push('', `seq ${event.seq} | ${event.type} | ${isoTime(event.time)}`)
      if (text.length > 0) lines.push(indented(text, '  '))
    }
    if (shown.length < events.length) {
      lines.push('', `(${events.length - shown.length} more events omitted; read session://<id>/event/<seq> for one event at a time)`)
    }
    return {
      url: url.rawHref,
      content: lines.join('\n'),
      contentType: 'text/markdown',
      immutable: true,
      notes: [`Read one event: session://${id}/event/<seq>`, 'grep session://<id> searches this transcript.'],
    }
  }

  /**
   * `session://<id>/outline` — the session's turn outline: the turnOutline
   * projection fold (turn boundaries with bounded prompt/response previews)
   * plus per-turn tool calls and failures and the compaction digests.
   */
  private async outline(id: SessionId, url: ParsedInternalUrl): Promise<InternalResource> {
    const snapshot = await this.readSessionOrThrow(id)
    let state: TurnOutlineState
    try {
      state = foldTurnOutline(snapshot.events)
    } catch (error) {
      // A fold-rejected log degrades to an explanatory note; the read succeeds.
      return {
        url: url.rawHref,
        content: [
          `session://${id} outline is unavailable: the turn-outline fold rejected this log.`,
          '',
          `Read session://${id} for the full transcript instead.`,
        ].join('\n'),
        contentType: 'text/plain',
        immutable: true,
        notes: [`Fold error: ${capLabel(error instanceof Error ? error.message : String(error), 200)}`],
      }
    }
    const title = await this.titleOf(id)
    const header = snapshot.session
    const shown = state.turns.slice(0, OUTLINE_TURN_CAP)
    const ends = turnEndLabels(snapshot.events)
    const toolFacts = turnToolFacts(snapshot.events)
    const lines = [
      `Turn outline of session ${id} — ${capLabel(title, 160)}`,
      `Created: ${isoTime(header.createdAt)}`,
      ...header.cwd !== undefined ? [`cwd: ${capLabel(header.cwd, 160)}`] : [],
    ]
    if (state.turns.length === 0) {
      lines.push('No recorded turns: the outline lists one entry per turn/start boundary with bounded prompt and response previews.')
    } else {
      lines.push(`Turns (${state.turns.length}, showing ${shown.length}):`)
    }
    for (const [index, turn] of shown.entries()) {
      const open = state.turns.length <= OUTLINE_TURN_CAP && index === shown.length - 1 && state.draft !== ''
      const response = open ? `${state.draft} (open)` : turn.response
      const previews = [turn.prompt, response].filter(text => text.length > 0)
      let line = `turn ${turn.turn} @ seq ${turn.seq}`
      if (previews.length > 0) line += ` — ${previews.join(' → ')}`
      const ended = ends.get(turn.turn)
      if (ended !== undefined) line += ` · ✗ ${ended}`
      lines.push(line)
      const facts = toolFacts.get(turn.turn)
      if (facts !== undefined) lines.push(...outlineToolLines(facts))
    }
    if (shown.length < state.turns.length) {
      lines.push('', `(${state.turns.length - shown.length} more turns omitted; read session://${id} for the full transcript)`)
    }
    const digests = snapshot.events.filter(isCompactionDigest)
    const shownDigests = digests.slice(0, OUTLINE_DIGEST_CAP)
    if (digests.length > 0) {
      lines.push('', `Compaction digests (${digests.length}, showing ${shownDigests.length}):`)
      for (const digest of shownDigests) {
        lines.push(`  📦 compacted ${compactionDigestCount(digest)} events: ${eventText(digest, OUTLINE_DIGEST_MAX_CHARS)}`)
      }
      if (digests.length > shownDigests.length) {
        lines.push(`(${digests.length - shownDigests.length} more digests omitted)`)
      }
    }
    return {
      url: url.rawHref,
      content: lines.join('\n'),
      contentType: 'text/markdown',
      immutable: true,
      notes: [`Read session://${id} for the full transcript.`, `Read one event: session://${id}/event/<seq>.`],
    }
  }

  /** `session://<id>/event` — directory of that session's event seqs (ascending). */
  private async eventIndex(id: SessionId, url: ParsedInternalUrl): Promise<InternalResource> {
    const snapshot = await this.readSessionOrThrow(id)
    const events = snapshot.events
    const lines = events.length === 0
      ? ['No events recorded for this session.']
      : [`Session ${id} — event index (${events.length}):`]
    for (const event of events) {
      const text = eventText(event, 120)
      const suffix = text.length === 0 ? '' : ` | ${text}`
      lines.push(`session://${id}/event/${event.seq} — seq ${event.seq} | ${event.type} | ${isoTime(event.time)}${suffix}`)
    }
    return {
      url: url.rawHref,
      content: lines.join('\n'),
      contentType: 'text/plain',
      isDirectory: true,
      immutable: true,
      notes: [`Read one: session://${id}/event/<seq>`],
    }
  }

  /** `session://<id>/event/<seq>` — one exact event as JSON. */
  private async eventJson(id: SessionId, seqRaw: string, url: ParsedInternalUrl): Promise<InternalResource> {
    if (!/^(0|[1-9][0-9]*)$/.test(seqRaw)) throw invalidUrl()
    const seq = Number.parseInt(seqRaw, 10)
    const snapshot = await this.readSessionOrThrow(id)
    const event = snapshot.events.find(candidate => candidate.seq === seq)
    if (event === undefined) {
      const max = snapshot.events.at(-1)?.seq ?? 0
      throw new Error(`session://${id}/event/${seqRaw}: no such event. This session has ${snapshot.events.length} event${snapshot.events.length === 1 ? '' : 's'} (max seq ${max}).`)
    }
    const json = JSON.stringify(event)
    if (json.length > EVENT_JSON_MAX_BYTES) {
      return {
        url: url.rawHref,
        content: [
          `Event seq ${seq} serializes to ${json.length} bytes (cap ${EVENT_JSON_MAX_BYTES}); not shown in full.`,
          '',
          `Type: ${event.type}`,
          'Read session://<id> for the surrounding transcript instead.',
        ].join('\n'),
        contentType: 'text/plain',
        immutable: true,
        notes: ['Oversized events degrade to text to keep the result bounded.'],
      }
    }
    return { url: url.rawHref, content: json, contentType: 'application/json', immutable: true }
  }

  private async readSessionOrThrow(id: SessionId): Promise<SessionLogSnapshot> {
    return this.query.readSession(id)
  }

  private async titleOf(id: SessionId): Promise<string> {
    const observation = (await this.query.readTitleSnapshots([id]))[0]
    if (observation === undefined || observation.status === 'rejected') return ''
    return observation.value.title?.title ?? ''
  }

  private async titlesOf(ids: readonly SessionId[]): Promise<Map<SessionId, string>> {
    const titles = new Map<SessionId, string>()
    if (ids.length === 0) return titles
    const unique = [...new Set(ids)]
    const observations = await this.query.readTitleSnapshots(unique)
    for (let index = 0; index < unique.length; index++) {
      const observation = observations[index]
      // Never let one failed title projection poison the listing.
      if (observation === undefined || observation.status === 'rejected') continue
      const title = observation.value.title?.title
      if (title !== undefined && title.length > 0) titles.set(unique[index] as SessionId, title)
    }
    return titles
  }
}
