/** Projected todo dock: collapsed header and expandable checklist. */
import type { Context } from '@deepseek-ai/cordis'
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { PropsLocale, PropsRenderFactories, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { TodoItem } from '@deepseek-ai/dsh-tool-todo/client'
import type { SessionProjectionMap } from '@deepseek-ai/dsh-session-projection/types'
import {
  componentProps, IconChecklistOutlineRegular, IconChevronDownOutlineRegular, IconChevronUpOutlineRegular,
  StateDot, type StateDotState,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { NS } from '../locales.ts'
import css from './TodoPanel.module.css'

/** Local exhaustiveness helper — client packages do not depend on `dsh-llm`. */
/* v8 ignore next 3 -- closed-union backstop; only reached if status is forged */
function assertNever(value: never): never {
  throw new Error(`unreachable todo status: ${String(value)}`)
}

/** Map Todo lifecycle state onto the shared compact status language. */
function statusDotState(status: TodoItem['status']): StateDotState {
  switch (status) {
    case 'completed': return 'done'
    case 'in_progress': return 'ongoing'
    case 'pending': return 'idle'
    /* v8 ignore next -- closed TodoItem status union */
    default: return assertNever(status)
  }
}

type TodoTranslate = TodoDockProps['t']

/** Return the localized status announced beside one decorative marker. */
function statusLabel(status: TodoItem['status'], t: TodoTranslate): string {
  switch (status) {
    case 'completed': return t('todo.status.completed')
    case 'in_progress': return t('todo.status.inProgress')
    case 'pending': return t('todo.status.pending')
    /* v8 ignore next -- closed TodoItem status union */
    default: return assertNever(status)
  }
}

/** Header summary: "·"-joined per-status counts; zero-count segments are omitted as noise. */
function progressLabel(todos: readonly TodoItem[], t: TodoTranslate): string {
  const done = todos.filter(item => item.status === 'completed').length
  const active = todos.filter(item => item.status === 'in_progress').length
  const pending = todos.length - done - active
  // En spaces (U+2002): HTML collapses runs of ASCII spaces.
  return [
    ...done > 0 ? [t('todo.progress.done', { done })] : [],
    ...active > 0 ? [t('todo.progress.active', { active })] : [],
    ...pending > 0 ? [t('todo.progress.pending', { pending })] : [],
  ].join('\u2002·\u2002')
}

/** Presentation of one Session's plan, with its own collapse state. */
export const TodoPanel = Html.component({
  name: 'TodoPanel',
  props: componentProps<{ readonly todos: readonly TodoItem[]; readonly t: TodoTranslate }>(),
  model: Schema.Struct({ collapsed: Schema.Boolean }),
  message: Schema.Struct({ _tag: Schema.Literal('ToggleCollapsed') }),
}).make({
  init: () => ({ collapsed: true }),
  update: ($, message) => message._tag === 'ToggleCollapsed' ? $.evolve({ collapsed: !$.model.collapsed }) : $.model,
  view: (h, model) => {
    const { todos, t } = h.props
    if (todos.length === 0) return h.el('span').attr('style', 'display: contents')
    return h.section.class(css.root).attr('data-testid', 'todo-panel').attr('aria-label', t('todo.title')).children(
      h.div.class(css.body).children(
        h.button.class(css.header).attr('type', 'button')
          .attr('aria-expanded', model.collapsed ? 'false' : 'true')
          .on('click', { _tag: 'ToggleCollapsed' }).children(
            h.span.class(css.lead).attr('aria-hidden', 'true').children(IconChecklistOutlineRegular(h, { props: {} })),
            h.span.class(css.title).children(t('todo.title')),
            h.span.class(css.progress).children(progressLabel(todos, t)),
            h.span.class(css.chevron).attr('aria-hidden', 'true').children(
              model.collapsed ? IconChevronUpOutlineRegular(h, { props: {} }) : IconChevronDownOutlineRegular(h, { props: {} }),
            ),
          ),
        model.collapsed
          ? null
          : h.ul.class(css.list).children(todos.map(item => h.li.key(item.content).class(css.item)
            .attr('data-status', item.status).children(
              h.span.class(css.glyph).attr('role', 'img').attr('aria-label', statusLabel(item.status, t)).children(
                StateDot(h, { key: item.content, props: { state: statusDotState(item.status) } }),
              ),
              h.span.class(css.content).children(item.content),
            ))),
      ),
    )
  },
})

/** Props for the projected todo dock. */
export type TodoDockProps = PropsRuntime<'conversation.input.dock'> & PropsRenderFactories & PropsRenderSlots<never> & PropsLocale<'conversation'>

const TodosRead = atomRead('TodoDock.todos', (todos: SessionProjectionMap['todos'] | null | undefined) => todos ?? [])

/** Renders the current todo projection, or nothing when it is absent. */
export const TodoDock = Html.component({
  name: 'TodoDock',
  props: componentProps<TodoDockProps>(),
  model: Schema.Void,
  message: Schema.Never,
  reads: { todos: { owner: TodosRead, select: (_model, props) => props.keyedSources.projection('todos') } },
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: h => TodoPanel(h, { props: { todos: h.reads.todos, t: h.props.t } }),
})

/** Registers the projected todo dock. */
export const todoDockEntry = {
  name: 'conversation-todo-dock',
  inject: ['slots'],
  apply(ctx: Context): void {
    ctx.slots.inject('conversation.input.dock', () =>
      ctx.slots.register({ name: 'conversation.input.dock', id: 'todo', order: 0, locale: NS }, TodoDock))
  },
}
