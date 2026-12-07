/**
 * The session header's agent-preset label.
 *
 * Read-only by construction: a session's composition is fixed once its
 * conversation starts, and a header is only worth reading after that.
 */
import { Component, Mount } from '@effect/ui'
import { Effect, Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps, IconAgentPresetOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { AgentPresetSettingsState } from './settings-store.ts'
import { presetDisplayText } from './locales.ts'
import css from './AgentPresetLabel.module.css'

/** Registration-side business face for the header label. */
export interface AgentPresetLabelInjected {
  sources: {
    /** Roster snapshot bound by the renderer as the `agentPresets` source atom. */
    agentPresets: { getSnapshot(): AgentPresetSettingsState; subscribe(listener: () => void): () => void }
  }
  /** Read the roster, so the label can show a name rather than an id. */
  load: () => Promise<void>
}

/** Full component props. */
export type AgentPresetLabelProps = ComposedProps<
  'conversation.session.header.actions', string, never, undefined, AgentPresetLabelInjected, never, 'settings.agentPreset'
>

const Sessions = atomRead('AgentPresetLabel.sessions', (value: SessionListState) => value)
const Roster = atomRead('AgentPresetLabel.roster', (value: AgentPresetSettingsState) => value)

const Load = Mount.make('AgentPresetLabel.loadOnce', {
  args: Schema.Struct({ load: Schema.declare<() => Promise<void>>((value): value is () => Promise<void> => typeof value === 'function') }),
}, (_node, args) => Effect.sync(() => { void args.load() }).pipe(Effect.as(Component.noop)))

/**
 * Render this session's agent-preset name beside its title.
 * @param h - the owning view helper.
 * @returns the label, or null when the session records no preset.
 */
export const AgentPresetLabel = Html.component({
  name: 'AgentPresetLabel',
  props: componentProps<AgentPresetLabelProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: {
    sessions: { owner: Sessions, select: (_model, props) => props.sources.sessions },
    roster: { owner: Roster, select: (_model, props) => props.sources.agentPresets },
  },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { t, sessionId } = h.props
    const value = h.reads.sessions.byId[sessionId]?.projectionValues?.agentPreset
    const preset = typeof value === 'string' ? value : undefined
    if (preset === undefined) return h.span.attr('hidden', '')
    const option = h.reads.roster.options.find(entry => entry.id === preset)
    const text = option === undefined ? undefined : presetDisplayText(option, t)
    return h.span.class(css.label).attr('title', text?.description ?? t('headerHint'))
      .onMount(Load({ load: h.props.load })).children(
        IconAgentPresetOutlineRegular(h, { props: { size: 14, className: css.icon } }),
        text?.name ?? preset,
      )
  },
})
