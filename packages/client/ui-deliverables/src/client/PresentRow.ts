/** Present call status and expandable durable result text. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import {
  componentProps, DisclosureRow, IconDeliverDocRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { NS } from './locales.ts'
import css from './PresentRow.module.css'

type PresentRowProps = ToolCallViewProps & PropsLocale<typeof NS>

/* v8 ignore next -- Non-expandable rows never invoke DisclosureRow's required toggle callback. */
const noop = (): undefined => undefined

/** Raw arguments can be partial while a call is streaming. */
function fileNames(raw: string): string {
  let args: unknown
  try { args = JSON.parse(raw) }
  catch { return raw } // Truncated tool JSON remains visible until the call completes.
  if (typeof args !== 'object' || args === null || !('files' in args) || !Array.isArray(args.files)) return raw
  return args.files.flatMap((file: unknown) =>
    typeof file === 'object' && file !== null && 'path' in file && typeof file.path === 'string'
      ? [file.path] : [],
  ).join(', ')
}

/** Whether a present row is still running, stopped, failed, or finished cleanly. */
function presentState(block: ToolCallViewProps['block']): 'running' | 'stopped' | 'error' | 'ok' {
  if (!('kind' in block)) return 'running'
  if (block.error?.code === 'interrupted') return 'stopped'
  return block.isError ? 'error' : 'ok'
}

/**
 * Render a present call using its recorded arguments and result.
 * @returns a status row with a result disclosure.
 */
export const PresentRow = Html.component({
  name: 'PresentRow',
  props: componentProps<PresentRowProps>(),
  model: Schema.Struct({ expanded: Schema.optional(Schema.Boolean) }),
  message: Schema.Struct({ _tag: Schema.Literal('Toggle') }),
}).make({
  init: () => ({}),
  update: $ => $.evolve({ expanded: current => current !== true }),
  view: (h, model) => {
    const props = h.props
    const { t } = props
    if (props.phase === 'preparing') {
      return h.div.attr('data-tool', 'present').attr('data-state', 'preparing').attr('aria-label', t('row.preparing')).children(
        DisclosureRow(h, {
          title: t('row.title'),
          icon: titleH => IconDeliverDocRegular(titleH, { props: { size: 14 } }),
          open: false,
          expandable: false,
          onToggle: noop,
          running: true,
        }),
      )
    }
    const block = props.block
    const settled = 'kind' in block
    const state = presentState(block)
    const args = (settled ? block.call?.argsRaw : block.argsRaw) ?? ''
    const output = settled ? block.content.map(item => item.type === 'text' ? item.text : JSON.stringify(item)).join('\n') : ''
    const details = output || (settled && block.error ? `${block.error.name}: ${block.error.code}` : '')
    const expanded = model.expanded === true
    return h.div.attr('data-tool', 'present').attr('data-state', state).children(
      DisclosureRow(
        h,
        {
          title: t('row.title'),
          icon: titleH => IconDeliverDocRegular(titleH, { props: { size: 14 } }),
          open: expanded && details !== '',
          expandable: details !== '',
          expandOnRowClick: true,
          keepContentWhenOpen: true,
          onToggle: () => ({ _tag: 'Toggle' }) as const,
          collapsedContent: h.span.class(css.summary).children(
            h.span.children(t(`row.${state}`)),
            h.span.class(css.paths).children(fileNames(args)),
          ),
        },
        h.pre.class(css.output).children(details),
        props.inspect === undefined
          ? undefined
          : h.button
            .class(css.inspect)
            .attr('type', 'button')
            .on('click', () => { props.inspect?.(); return undefined })
            .children(t('row.inspect')),
      ),
    )
  },
})
