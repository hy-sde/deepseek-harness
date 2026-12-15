/** Keyed recorded-result rows sharing the compact detail body. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { Context } from '@deepseek-ai/cordis'
import {
  componentProps, IconAgentPresetOutlineRegular, IconBranchOutlineRegular, IconChecklistOutlineRegular, IconClockOutlineRegular,
  IconCodeOutlineRegular, IconCordisPluginOutlineRegular, IconGoalOutlineRegular, IconSearchOutlineRegular,
  IconUsersOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import type { ToolCallViewProps } from '../../contract/slots.ts'
import { CONVERSATION_NS as NS } from '../../locale.ts'
import { ToolRow } from '../components/ToolRow.ts'
import { detailsCardModel } from '../models/details-card-model.ts'
import { parsedToolCall } from '../models/raw-tool-call.ts'
import { toolRowModel } from '../models/tool-call-model.ts'

/** Props of the agent and subagent detail rows. */
export type DetailsRowProps = ToolCallViewProps & PropsRenderSlots<never> & PropsLocale<'conversation'>

const LSP_TITLE_KEYS = {
  goToDefinition: 'tool.title.findDefinition',
  findReferences: 'tool.title.findReferences',
  goToImplementation: 'tool.title.findImplementation',
  hover: 'tool.title.hoverSymbol',
} as const

/** Agent delegation, discovery, and coordination share the two-person icon. */
const AGENT_TOOLS = new Set(['subagent', 'subagent_fork', 'list_subagent_models', 'spawn_teammate', 'list_agents', 'send_message', 'session_send_message', 'interrupt_agent', 'wait_agent'])

/** Choose the row's leading glyph for its wire tool name. */
function detailIcon<Msg>(h: Html.H<Msg>, toolName: string) {
  if (AGENT_TOOLS.has(toolName)) return IconUsersOutlineRegular(h, { props: { size: 14 } })
  if (toolName.startsWith('schedule_')) return IconClockOutlineRegular(h, { props: { size: 14 } })
  if (toolName.endsWith('_goal')) return IconGoalOutlineRegular(h, { props: { size: 14 } })
  if (toolName.startsWith('cordis_')) return IconCordisPluginOutlineRegular(h, {})
  if (toolName.startsWith('terminal_')) return IconCodeOutlineRegular(h, { props: { size: 14 } })
  if (toolName.startsWith('session_') || toolName === 'lsp') return IconSearchOutlineRegular(h, { props: { size: 14 } })
  if (toolName.startsWith('job_') || toolName.startsWith('team_task_')) return IconChecklistOutlineRegular(h, {})
  if (toolName === 'workflow' || toolName === 'ralph') return IconBranchOutlineRegular(h, { props: { size: 14 } })
  return IconAgentPresetOutlineRegular(h, { props: { size: 14 } })
}

/** Read the streamed description directly; old complete calls may use their prompt instead. */
function subagentSummary(block: ToolCallViewProps['block']): string {
  const description = block.args.text('description')?.trimStart()
  if (description) return description.split(/\r?\n/u, 1)[0] ?? ''
  if (!('kind' in block) && block.phase === 'preparing') return ''
  return block.args.text('prompt')?.trimStart().split(/\r?\n/u, 1)[0] ?? ''
}

/**
 * Present recorded entities, receipts, and report fields in the existing expandable row.
 * @returns A Tool row with structured details or generic input/output.
 */
export const DetailsRow = Html.component({
  name: 'DetailsRow',
  props: componentProps<DetailsRowProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { toolName, block, cwd, home, openFile, inspect, t } = h.props
    const model = toolRowModel(toolName, block, cwd, home)
    const locale = document.documentElement.lang
    const taskSummary = toolName === 'subagent' || toolName === 'subagent_fork' ? subagentSummary(block) : undefined
    const result = detailsCardModel(block, t, locale)
    const details = result !== null && taskSummary !== undefined
      ? { ...result, summary: taskSummary, expandedSummary: taskSummary }
      : result
    const operation = toolName === 'lsp' ? parsedToolCall(block)?.args.operation : undefined
    let titleKey: Parameters<typeof t>[0]
    if (typeof operation === 'string' && Object.hasOwn(LSP_TITLE_KEYS, operation)) {
      titleKey = LSP_TITLE_KEYS[operation as keyof typeof LSP_TITLE_KEYS]
    } else if (toolName === 'cordis_inspect') {
      titleKey = parsedToolCall(block)?.args.query === undefined ? 'tool.title.inspectProviders' : 'tool.title.queryRuntime'
    } else {
      titleKey = model.titleKey
    }
    const isWait = toolName === 'wait_agent'
    return ToolRow(h, {
      props: {
        t,
        variant: model.variant,
        toolName,
        icon: detailIcon(h, toolName),
        title: isWait ? details?.summary ?? t(titleKey) : t(titleKey),
        summary: isWait ? '' : taskSummary ?? details?.summary ?? details?.items[0]?.title ?? details?.empty ?? model.summary,
        details,
        bodyRaw: model.bodyRaw,
        output: model.output,
        errorSummary: model.errorSummary,
        state: model.state,
        inspect,
        onOpenFile: openFile,
      },
    })
  },
})

const KEYS = [
  'create_goal', 'get_goal', 'update_goal',
  'schedule_create', 'schedule_list', 'schedule_view', 'schedule_edit', 'schedule_delete', 'schedule_update',
  'cordis_inspect', 'cordis_inspect_list', 'cordis_inspect_query', 'cordis_inspect_self',
  'workflow', 'ralph', 'session_event_read', 'session_event_search', 'session_event_trace',
  'session_search', 'session_trace', 'list_subagent_models', 'subagent', 'subagent_fork', 'list_agents',
  'send_message', 'session_send_message', 'interrupt_agent',
  'job_list', 'job_output', 'job_kill',
  'terminal_open', 'terminal_read', 'terminal_list', 'terminal_signal', 'terminal_close',
  'lsp', 'spawn_teammate', 'team_task_create', 'team_task_get', 'team_task_update', 'team_task_list', 'wait_agent',
] as const

/** Register recorded-result details through the standard atomic Tool slot. */
export const detailsToolview = {
  name: 'details-toolview',
  inject: ['slots'],
  apply(ctx: Context): void {
    ctx.slots.inject('tool.call.toolview', function* () {
      for (const key of KEYS) {
        yield ctx.slots.register({ name: 'tool.call.toolview', key, locale: NS }, DetailsRow)
      }
    })
  },
}
