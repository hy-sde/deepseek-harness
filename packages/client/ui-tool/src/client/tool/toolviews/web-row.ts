/** Web search and fetch conversation rows. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { Context } from '@deepseek-ai/cordis'
import { componentProps, IconBrowseOutlineRegular, IconGlobeOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import type { ToolCallViewProps } from '../../contract/slots.ts'
import { webCardModel, webFetchHref } from '../models/web-card-model.ts'
import { toolRowModel } from '../models/tool-call-model.ts'
import { ToolRow } from '../components/ToolRow.ts'
import { CONVERSATION_NS as NS } from '../../locale.ts'

/** Props of the web search and fetch rows. */
export type WebRowProps = ToolCallViewProps & PropsRenderSlots<never> & PropsLocale<'conversation'>

const FAILURE_KEYS = {
  WEB_FETCH_DNS_FAILED: 'tool.webFetch.failure.dns',
  WEB_FETCH_CONNECTION_REFUSED: 'tool.webFetch.failure.refused',
  WEB_FETCH_CONNECTION_TIMEOUT: 'tool.webFetch.failure.connectionTimeout',
  WEB_FETCH_CERTIFICATE_INVALID: 'tool.webFetch.failure.certificate',
  WEB_FETCH_CONNECTION_INTERRUPTED: 'tool.webFetch.failure.interrupted',
  WEB_FETCH_NETWORK_UNREACHABLE: 'tool.webFetch.failure.unreachable',
  WEB_FETCH_NETWORK_ERROR: 'tool.webFetch.failure.network',
} as const

/** Whether a recorded error code is a web_fetch transport failure code. */
function isFetchFailureCode(code: string): code is keyof typeof FAILURE_KEYS {
  return Object.hasOwn(FAILURE_KEYS, code)
}

/** Lets users expand a completed web search or fetch result. */
export const WebRow = Html.component({
  name: 'WebRow',
  props: componentProps<WebRowProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { toolName, block, contextMenuPart, sessionId, inspect, t } = h.props
    const href = webFetchHref(block)
    const model = toolRowModel(toolName, block)
    const code = 'kind' in block ? block.error?.code : undefined
    const failureKey = model.state === 'error' && toolName === 'web_fetch' && code !== undefined && isFetchFailureCode(code)
      ? FAILURE_KEYS[code]
      : undefined
    let titleKey = model.titleKey
    if (toolName === 'web_search') titleKey = 'tool.title.webSearch'
    else if (toolName === 'web_fetch') titleKey = 'tool.title.webFetch'
    return ToolRow(h, {
      props: {
        t,
        variant: model.variant,
        toolName,
        icon: toolName === 'web_fetch'
          ? IconBrowseOutlineRegular(h, { props: { size: 14 } })
          : IconGlobeOutlineRegular(h, { props: { size: 14 } }),
        title: t(titleKey),
        summary: model.summary,
        output: model.output,
        errorSummary: failureKey === undefined ? model.errorSummary : t(failureKey),
        urlContextMenuPart: href === undefined ? undefined : (contextMenuPart as NonNullable<typeof contextMenuPart>)({
          kind: 'url',
          value: { sessionId, url: href },
        }),
        web: webCardModel(block),
        href,
        state: model.state,
        inspect,
      },
    })
  },
})

/** Registers the web search and fetch conversation rows. */
export const webToolview = {
  name: 'web-toolview',
  inject: ['slots'],
  apply(ctx: Context): void {
    ctx.slots.inject('tool.call.toolview', function* () {
      yield ctx.slots.register({ name: 'tool.call.toolview', key: 'web_search', locale: NS }, WebRow)
      yield ctx.slots.register({ name: 'tool.call.toolview', key: 'web_fetch', locale: NS }, WebRow)
    })
  },
}
