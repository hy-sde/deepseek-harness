/** Trajectory toolbar on the Effect engine (M5): Elm-program twin of the React component. */

import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import type { NS } from './locales.ts'
import css from './TrajectoryToolbar.module.css'

/** Callback props carried as opaque values; the view casts before calling. */
const Callback = Schema.Unknown

/** Effect props face of {@link TrajectoryToolbarProps}. */
export const TrajectoryToolbarProps = Schema.Struct({
  actualDuration: Schema.Boolean,
  actualTime: Schema.Boolean,
  allTurnsCollapsed: Schema.Boolean,
  allAssistantsCollapsed: Schema.Boolean,
  allSubCallsCollapsed: Schema.Boolean,
  searchQuery: Schema.String,
  t: Callback,
})

/** Interactions the toolbar reports to its owner. */
export const TrajectoryToolbarEvents = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('ActualDuration'), value: Schema.Boolean }),
  Schema.Struct({ _tag: Schema.Literal('ActualTime'), value: Schema.Boolean }),
  Schema.Struct({ _tag: Schema.Literal('ToggleTurns') }),
  Schema.Struct({ _tag: Schema.Literal('ToggleAssistants') }),
  Schema.Struct({ _tag: Schema.Literal('ToggleSubCalls') }),
  Schema.Struct({ _tag: Schema.Literal('Search'), query: Schema.String }),
])

/**
 * Render the sticky trajectory toolbar with the same DOM as the React twin
 * (same CSS module classes, same structure) so shared stylesheets keep
 * styling both engines.
 * @returns the Effect component definition.
 */
export const TrajectoryToolbar = Html.component({
  name: 'TrajectoryToolbar',
  model: Schema.Struct({}),
  message: TrajectoryToolbarEvents,
  events: TrajectoryToolbarEvents,
  props: TrajectoryToolbarProps,
}).make({
  init: () => ({}),
  update: ($, message) => $.emit(message),
  view: (h) => {
    const p = h.props
    const t = p.t as TranslateNS<typeof NS>
    return h.div.class(css.root).attr('role', 'toolbar').attr('aria-label', t('toolbar.aria')).children(
      h.div.class(css.inner).children(
        h.div.class(css.actions).children(
          h.button
            .class(css.toggle)
            .attr('type', 'button')
            .attr('aria-label', t('toolbar.useActualDuration'))
            .attr('aria-pressed', `${p.actualDuration}`)
            .attr('title', p.actualDuration ? t('toolbar.useEqualWidth') : t('toolbar.useActualDuration'))
            .on('click', () => ({ _tag: 'ActualDuration' as const, value: !p.actualDuration }))
            .children(
              h.svg.class(css.toggleIcon).attr('viewBox', '0 0 16 16').attr('fill', 'none').attr('aria-hidden', 'true').children(
                h.circle.attr('cx', '8').attr('cy', '8').attr('r', '5.25'),
                h.path.attr('d', 'M8 4.75V8l2.25 1.5'),
              ),
              t('toolbar.duration'),
            ),
          h.button
            .class(css.control)
            .attr('type', 'button')
            .attr('role', 'switch')
            .attr('aria-checked', `${p.actualTime}`)
            .attr('hidden', 'hidden')
            .on('click', () => ({ _tag: 'ActualTime' as const, value: !p.actualTime }))
            .children(
              h.span.children(t('toolbar.actualTime')),
              h.span.class(css.controlTrack).attr('data-on', p.actualTime ? 'true' : undefined).attr('aria-hidden', 'true').children(
                h.span.class(css.controlThumb),
              ),
            ),
          h.button
            .class(css.action)
            .attr('type', 'button')
            .attr('aria-label', p.allTurnsCollapsed ? t('toolbar.expandTurns') : t('toolbar.collapseTurns'))
            .attr('aria-pressed', `${p.allTurnsCollapsed}`)
            .attr('title', p.allTurnsCollapsed ? t('toolbar.expandTurns') : t('toolbar.collapseTurns'))
            .on('click', () => ({ _tag: 'ToggleTurns' as const }))
            .children(
              h.span.class(css.actionIcon).attr('aria-hidden', 'true').children(p.allTurnsCollapsed ? '⊞' : '⊟'),
              t('toolbar.turns'),
            ),
          h.button
            .class(css.action)
            .attr('type', 'button')
            .attr('aria-label', p.allAssistantsCollapsed ? t('toolbar.expandCalls') : t('toolbar.collapseCalls'))
            .attr('aria-pressed', `${p.allAssistantsCollapsed}`)
            .attr('title', p.allAssistantsCollapsed ? t('toolbar.expandCalls') : t('toolbar.collapseCalls'))
            .on('click', () => ({ _tag: 'ToggleAssistants' as const }))
            .children(
              h.span.class(css.actionIcon).attr('aria-hidden', 'true').children(p.allAssistantsCollapsed ? '⊞' : '⊟'),
              t('toolbar.calls'),
            ),
          h.button
            .class(css.action)
            .attr('type', 'button')
            .attr('aria-label', p.allSubCallsCollapsed ? t('toolbar.expandSubCalls') : t('toolbar.collapseSubCalls'))
            .attr('aria-pressed', `${p.allSubCallsCollapsed}`)
            .attr('title', p.allSubCallsCollapsed ? t('toolbar.expandSubCalls') : t('toolbar.collapseSubCalls'))
            .on('click', () => ({ _tag: 'ToggleSubCalls' as const }))
            .children(
              h.span.class(css.actionIcon).attr('aria-hidden', 'true').children(p.allSubCallsCollapsed ? '⊞' : '⊟'),
              t('toolbar.subCalls'),
            ),
        ),
        h.div.class(css.search).children(
          h.svg
            .class(css.searchIcon)
            .attr('viewBox', '0 0 16 16')
            .attr('fill', 'none')
            .attr('stroke-width', '1')
            .attr('aria-hidden', 'true')
            .children(
              h.path.attr('vector-effect', 'non-scaling-stroke').attr('d', 'M6.58727 11.8586C9.55061 11.8586 11.9529 9.45637 11.9529 6.49304C11.9529 3.5297 9.55061 1.12744 6.58727 1.12744C3.62394 1.12744 1.22168 3.5297 1.22168 6.49304C1.22168 9.45637 3.62394 11.8586 6.58727 11.8586Z').attr('stroke', 'currentColor'),
              h.path.attr('vector-effect', 'non-scaling-stroke').attr('d', 'M10.2991 10.3933L14.7783 14.8725').attr('stroke', 'currentColor'),
            ),
          h.input
            .class(css.searchInput)
            .attr('type', 'search')
            .attr('aria-label', t('toolbar.search'))
            .attr('placeholder', t('toolbar.searchPlaceholder'))
            .value(p.searchQuery)
            .on('input', data => ({ _tag: 'Search' as const, query: (data as { value: string }).value })),
        ),
      ),
    )
  },
})
