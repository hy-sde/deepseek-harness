import { propsFamily } from '@deepseek-ai/dsh-client-store'
/** Todo-write tool conversation row. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { UiAtom } from '@effect/ui'
import { Atom } from 'effect/reactivity'
import type { Context } from '@deepseek-ai/cordis'
import { componentProps, IconChecklistOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { HostObservable, InjectFace, PropsLocale, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ToolCallViewProps } from '../../contract/slots.ts'
import { registerTodoHistory, type TodoHistory } from '../models/todo-history.ts'
import { todoDiffModel } from '../models/todo-diff-model.ts'
import { toolRowModel } from '../models/tool-call-model.ts'
import { ToolRow } from '../components/ToolRow.ts'
import { CONVERSATION_NS as NS } from '../../locale.ts'
import { planSummary, type PlanItemLike } from './plan-summary.ts'

type TodoHistoryInjected = { sources: { todoHistory: HostObservable<TodoHistory | undefined> } }
/** Props of the plan update row. */
export type TodoRowProps = ToolCallViewProps & PropsRenderSlots<never> & PropsLocale<'conversation'> & InjectFace<TodoHistoryInjected>

/** One summary split at the ellipsis boundary. */
interface RowSummary {
  text: string
  extra: number
}

/** Accept only objects as plan items, matching the model's structural view. */
function isItem(value: unknown): value is PlanItemLike {
  return typeof value === 'object' && value !== null
}

/** Summarize the streamed plan-update arguments, or fall back to the generic summary. */
function summarize(argsRaw: string | null, t: TodoRowProps['t']): RowSummary | null {
  if (argsRaw === null) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(argsRaw)
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null) return null
  const todos = 'todos' in parsed ? parsed.todos : undefined
  if (!Array.isArray(todos) || !todos.every(isItem)) return null
  const { done, total, activeContent, activeExtra } = planSummary(todos)
  const head = t('todo.completed', { done, total })
  return {
    text: activeContent === null ? head : `${head} · ${activeContent}`,
    extra: activeExtra,
  }
}

const TodoRead = UiAtom.family(propsFamily((props: TodoRowProps) => Atom.readable(get => ({
  baseline: get(props.sources.todoHistory)?.get(props.block.callId),
  hasMore: get(props.sources.session).hasMore,
}))), { name: 'ui-tool/todo-row' })

/** Summarizes a plan update without presenting a cancelled call as completed. */
export const TodoRow = Html.component({
  name: 'TodoRow',
  props: componentProps<TodoRowProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { todo: { owner: TodoRead, select: (_model, props) => props } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { toolName, block, inspect, t } = h.props
    const { baseline, hasMore } = h.reads.todo
    const diff = todoDiffModel(block, baseline, hasMore, t)
    const model = toolRowModel(toolName, block)
    const summary = summarize(model.bodyRaw, t) ?? { text: model.summary, extra: 0 }
    const suffix = [diff?.summary, summary.extra > 0 ? `+${String(summary.extra)}` : null]
      .filter((part): part is string => part !== null && part !== undefined).join(' · ')
    return ToolRow(h, {
      props: {
        t,
        variant: model.variant,
        toolName,
        icon: IconChecklistOutlineRegular(h, {}),
        title: t(model.titleKey),
        summary: summary.text,
        summarySuffix: suffix === '' ? null : suffix,
        bodyRaw: model.bodyRaw,
        output: model.output,
        details: diff?.details,
        errorSummary: model.errorSummary,
        state: model.state,
        inspect,
      },
    })
  },
})

/** Registers the todo conversation row. */
export const todoToolview = {
  name: 'todo-toolview',
  inject: ['slots', 'uiConversation'],
  apply(ctx: Context): void {
    registerTodoHistory(ctx)
    ctx.slots.inject('tool.call.toolview', () =>
      ctx.slots.register({
        name: 'tool.call.toolview', key: 'todo_write', locale: NS,
        inject: (sessionId: SessionId): TodoHistoryInjected => ({
          sources: { todoHistory: ctx.uiConversation.binding(sessionId).target('tool-todo-history') },
        }),
      }, TodoRow))
  },
}
