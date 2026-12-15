/** Dedicated replay-stable row for one `skill` tool call. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import {
  componentProps, IconChevronDownOutlineRegular, IconInspectOutlineRegular, IconSkillOutlineRegular, TextShimmer,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { StartedToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import css from './SkillRow.module.css'

type SkillRowState = 'running' | 'ok' | 'error' | 'stopped'

type SkillRowProps = ComposedProps<'tool.call.toolview', 'skill', never, undefined, object, never, 'skill'>

/** Compact, replay-stable view model for the dedicated row. */
interface SkillRowModel {
  readonly name: string
  readonly output: string | null
  readonly errorSummary: string | null
  readonly state: SkillRowState
}

function firstLine(text: string): string {
  const newline = text.indexOf('\n')
  return newline === -1 ? text : text.slice(0, newline)
}

/** Skill names are the only call argument the compact row presents. */
function skillName(argsRaw: string, callId: string): string {
  let parsed: unknown
  try {
    parsed = JSON.parse(argsRaw)
  } catch (_error) {
    // Streaming can expose a truncated JSON prefix; its first line is still
    // more useful than replacing the call with an unrelated catalog lookup.
  }
  if (typeof parsed === 'object' && parsed !== null) {
    const name = (parsed as Record<string, unknown>).name
    if (typeof name === 'string' && name !== '') return firstLine(name)
  }
  return argsRaw === '' ? callId : firstLine(argsRaw)
}

/** Flatten durable result blocks under the generic Tool-row text contract. */
function resultText(block: StartedToolCallViewProps['block']): string | null {
  if (!('kind' in block)) return null
  const parts: string[] = []
  for (const item of block.content) {
    parts.push(item.type === 'text' ? item.text : JSON.stringify(item, null, 2))
  }
  if (parts.length === 0 && block.error !== undefined) {
    parts.push(`${block.error.name}: ${block.error.code}`)
  }
  return parts.join('\n') || null
}

function skillRowModel(block: StartedToolCallViewProps['block']): SkillRowModel {
  const settled = 'kind' in block
  const argsRaw = (settled ? block.call?.argsRaw : block.argsRaw) ?? ''
  let state: SkillRowState
  if (!settled) state = 'running'
  else if (block.error?.code === 'interrupted') state = 'stopped'
  else state = block.isError ? 'error' : 'ok'
  const output = resultText(block)
  return {
    name: skillName(argsRaw, block.callId),
    output,
    errorSummary: state === 'error' && output !== null ? firstLine(output) : null,
    state,
  }
}

function stateStatus(state: SkillRowState, t: SkillRowProps['t']): string | null {
  switch (state) {
    case 'running': return t('row.running')
    case 'error': return t('row.failed')
    default: return null
  }
}

/**
 * Render one `skill` tool call as an accent summary and instructions disclosure.
 */
export const SkillRow = Html.component({
  name: 'SkillRow',
  props: componentProps<SkillRowProps>(),
  model: Schema.Struct({ expanded: Schema.Boolean }),
  message: Schema.Struct({ _tag: Schema.Literal('Toggle') }),
}).make({
  init: () => ({ expanded: false }),
  update: $ => ({ expanded: !$.model.expanded }),
  view: (h, model) => {
    const { t } = h.props
    if (h.props.phase === 'preparing') {
      return h.div.class(css.card).attr('data-tool', 'skill').attr('data-state', 'preparing').children(
        h.div.class(css.row).children(
          h.span.class(css.leading).children(IconSkillOutlineRegular(h, { props: { size: 14 } })),
          h.span.class(css.visuallyHidden).children(t('row.preparing')),
          TextShimmer(h, { text: t('row.title'), active: true, className: css.title }),
        ),
      )
    }
    const derived = skillRowModel(h.props.block)
    const expandable = derived.output !== null
    const open = model.expanded && expandable
    const status = stateStatus(derived.state, t)
    const running = derived.state === 'running'
    const summary = derived.state === 'stopped' ? t('row.stopped') : derived.errorSummary ?? derived.name
    let summaryClass: string | undefined
    if (derived.state === 'error') summaryClass = css.errorSummary
    else if (derived.state === 'stopped') summaryClass = css.stoppedSummary
    const role = expandable ? ('button' as const) : undefined
    let ariaExpanded: 'true' | 'false' | undefined
    if (expandable) ariaExpanded = open ? 'true' : 'false'
    return h.div.class(css.card).attr('data-tool', 'skill').attr('data-state', derived.state).children(
      h.div.class(css.row).attr('data-expandable', expandable ? '' : undefined)
        .attr('role', role).attr('tabindex', expandable ? '0' : undefined)
        .attr('aria-expanded', ariaExpanded)
        .on('click', () => expandable ? { _tag: 'Toggle' as const } : undefined)
        .on('keydown', (payload) => {
          if (!expandable || (payload.key !== 'Enter' && payload.key !== ' ')) return undefined
          return { _tag: 'Toggle' as const }
        })
        .children(
          h.span.class(css.leading).children(
            open
              ? IconChevronDownOutlineRegular(h, { props: { className: css.chevron } })
              : h.span.class(css.iconIdle).children(IconSkillOutlineRegular(h, { props: { size: 14 } })),
            !open && expandable
              ? IconChevronDownOutlineRegular(h, { props: { className: `${css.chevron} ${css.chevronHover}` } })
              : null,
          ),
          status !== null ? h.span.class(css.visuallyHidden).children(status) : null,
          TextShimmer(h, { active: running },
            h.span.class(css.title).children(TextShimmer(h, { text: t('row.title') })),
            h.span.class(css.separator).attr('data-shimmer-decoration', '').attr('aria-hidden', 'true'),
            h.span.class(css.summary, summaryClass ?? false).children(TextShimmer(h, { text: summary })),
          ),
        ),
      (() => {
        if (!open) return null
        const errorAttr = derived.state === 'error' ? '' : undefined
        const inspectButton = h.props.inspect !== undefined
          ? h.button.attr('type', 'button').class(css.inspectButton)
            .on('click', () => { h.props.inspect?.() })
            .children(IconInspectOutlineRegular(h, { props: {} }), t('row.inspect'))
          : null
        return h.div.class(css.bodyWrap).children(
          h.section.class(css.instructionsCard).attr('aria-label', t('row.instructions')).children(
            h.div.class(css.instructionsHeader).children(t('row.instructions')),
            h.pre.class(css.instructions).attr('data-error', errorAttr)
              .children(derived.output ?? ''),
          ),
          inspectButton,
        )
      })(),
    )
  },
})
