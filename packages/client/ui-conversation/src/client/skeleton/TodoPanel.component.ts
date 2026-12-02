/**
 * Effect UI port of the projected todo dock: same DOM shape as the React
 * {@link ./TodoPanel.tsx | TodoPanel} — collapsed `section.root` header plus the
 * expanded `ul.list` of `data-status` items — class-for-class over the shared
 * {@link ./TodoPanel.module.css | TodoPanel.module.css}.
 *
 * Differences from React (documented for M6): the `todos` projection arrives as
 * a plain prop (the owner reads `useProjection('todos')`); the collapse state
 * lives in the component model toggled by the `ToggleCollapsed` message instead
 * of `useState`, starting collapsed. The status-dot glyph restates the StateDot
 * dot span with the shared StateDot.module.css classes instead of importing the
 * primitive, and an empty projection renders an empty `span` placeholder where
 * the React twin returns null (the Html view face requires one element).
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { TodoItem } from '@deepseek-ai/dsh-tool-todo/client'
import type { ConversationKey } from '../locales.ts'
import cssDot from '@deepseek-ai/dsh-client-ui-primitives/src/StateDot.module.css'
import css from './TodoPanel.module.css'

/** Locale reader over the conversation dictionary keys. */
export type TodoPanelEffectRead = (key: ConversationKey, params?: Record<string, number>) => string

/** Props the Effect mount binds for the todo dock. */
export interface TodoPanelEffectProps {
  /** The session's current plan (empty renders nothing) — selected by the dock adapter. */
  readonly todos: readonly TodoItem[]
  /** The dock entry's locale seat, passed down as a plain prop. */
  readonly t: TodoPanelEffectRead
}

/** Messages the panel's header reports. */
export type TodoPanelEffectMessage = { readonly _tag: 'ToggleCollapsed' }

/** Map Todo lifecycle state onto the shared compact status language. */
function statusDotState(status: TodoItem['status']): 'done' | 'ongoing' | 'idle' {
  switch (status) {
    case 'completed': return 'done'
    case 'in_progress': return 'ongoing'
    case 'pending': return 'idle'
    /* v8 ignore next -- closed TodoItem status union */
    default: throw new Error(`unreachable todo status: ${String(status)}`)
  }
}

/** Return the localized status announced beside one decorative marker. */
function statusLabel(status: TodoItem['status'], t: TodoPanelEffectRead): string {
  switch (status) {
    case 'completed': return t('todo.status.completed')
    case 'in_progress': return t('todo.status.inProgress')
    case 'pending': return t('todo.status.pending')
    /* v8 ignore next -- closed TodoItem status union */
    default: throw new Error(`unreachable todo status: ${String(status)}`)
  }
}

/** Header summary: "·"-joined per-status counts; zero-count segments are omitted as noise (a non-empty list keeps at least one). */
function progressLabel(todos: readonly TodoItem[], t: TodoPanelEffectRead): string {
  const done = todos.filter(item => item.status === 'completed').length
  const active = todos.filter(item => item.status === 'in_progress').length
  const pending = todos.length - done - active
  // En spaces (U+2002): HTML collapses runs of ASCII spaces, so widening the
  // separator breathing room needs a literal wide space.
  return [
    ...done > 0 ? [t('todo.progress.done', { done })] : [],
    ...active > 0 ? [t('todo.progress.active', { active })] : [],
    ...pending > 0 ? [t('todo.progress.pending', { pending })] : [],
  ].join('\u2002·\u2002')
}

const CHECKLIST_ID = 'dsw-icon-checklist-outline-regular'
const CHEVRON_UP_ID = 'dsw-icon-chevron-up-outline-regular'
const CHEVRON_DOWN_ID = 'dsw-icon-chevron-down-outline-regular'

export const TodoPanelEffect = Html.component({
  name: 'TodoPanel',
  model: Schema.Struct({
    collapsed: Schema.optional(Schema.Boolean),
  }),
  message: Schema.Struct({
    _tag: Schema.Literals(['ToggleCollapsed']),
  }),
  props: Schema.Struct({
    todos: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: ($, message) => {
    if (message._tag === 'ToggleCollapsed') {
      const collapsed = $.model.collapsed ?? true
      return $.evolve({ collapsed: !collapsed })
    }
    return $.model
  },
  view: (h, model) => {
    const todos = h.props.todos as readonly TodoItem[]
    const t = h.props.t as TodoPanelEffectRead
    if (todos.length === 0) return h.el('span', '')
    const collapsed = model.collapsed ?? true
    // One inline sprite icon at the shared artwork default size (14).
    const icon = (id: string) =>
      h.svg
        .attr('data-icon', id)
        .attr('aria-hidden', 'true')
        .attr('width', '14')
        .attr('height', '14')
        .children(h.use.attr('href', `#${id}`))
    return h.section
      .class(css.root)
      .attr('data-testid', 'todo-panel')
      .attr('aria-label', t('todo.title'))
      .children(
        h.div
          .class(css.body)
          .children(
            h.button
              .class(css.header)
              .attr('type', 'button')
              .attr('aria-expanded', collapsed ? 'false' : 'true')
              .on('click', { _tag: 'ToggleCollapsed' })
              .children(
                h.span.class(css.lead).attr('aria-hidden', 'true').children(icon(CHECKLIST_ID)),
                h.span.class(css.title).children(t('todo.title')),
                h.span.class(css.progress).children(progressLabel(todos, t)),
                h.span
                  .class(css.chevron)
                  .attr('aria-hidden', 'true')
                  .children(icon(collapsed ? CHEVRON_UP_ID : CHEVRON_DOWN_ID)),
              ),
            collapsed
              ? undefined
              : h.ul
                .class(css.list)
                .children(
                  todos.map((item) => {
                    const dotState = statusDotState(item.status)
                    return h.li
                      .key(item.content)
                      .class(css.item)
                      .attr('data-status', item.status)
                      .children(
                        h.span
                          .class(css.glyph)
                          .attr('role', 'img')
                          .attr('aria-label', statusLabel(item.status, t))
                          .children(
                            dotState === 'ongoing'
                              ? h.svg
                                .class(cssDot.spinner)
                                .attr('data-state', 'ongoing')
                                .attr('width', '14')
                                .attr('height', '14')
                                .attr('viewBox', '0 0 24 24')
                                .attr('aria-hidden', 'true')
                                .children(
                                  h.g.class(cssDot.spinnerMotion).children(
                                    h.circle.class(cssDot.spinnerTrack).attr('cx', '12').attr('cy', '12').attr('r', '9.5'),
                                    h.circle.class(cssDot.spinnerArc).attr('cx', '12').attr('cy', '12').attr('r', '9.5'),
                                  ),
                                )
                              : h.span
                                .class(cssDot.dot)
                                .attr('data-state', dotState)
                                .attr('style', 'width:10px;height:10px')
                                .attr('aria-hidden', 'true'),
                          ),
                        h.span.class(css.content).children(item.content),
                      )
                  }),
                ),
          ),
      )
  },
})
