/** Session header entry that shows or hides the Session panel. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { Button, ButtonIcon, IconFlatListOutlineRegular, Tooltip, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { panelElementId, toggleElementId } from './element-ids.ts'
import type { SessionPanelDockable, SessionPanelToggleProps, SessionPanelVisibility } from './slots.ts'
import { presentationOf } from './visibility.ts'
import css from './SessionPanelToggle.module.css'

const visibilityRead = atomRead('SessionPanelToggle.visibility', (value: SessionPanelVisibility) => value)
const dockableRead = atomRead('SessionPanelToggle.dockable', (value: SessionPanelDockable) => value)

/** The toggle with its indicator seat. */
export const SessionPanelToggle = Html.component({
  name: 'SessionPanelToggle',
  props: componentProps<SessionPanelToggleProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: {
    visibility: { owner: visibilityRead, select: (_model, props) => props.sources.visibility },
    dockable: { owner: dockableRead, select: (_model, props) => props.sources.dockable },
  },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const dockable = h.reads.dockable.get(h.props.sessionId)
    const shown = presentationOf(dockable === true, h.reads.visibility, h.props.sessionId) !== 'hidden'
    const available = dockable !== undefined
    const open = available && shown
    const label = (() => {
      if (!available) return h.props.t('toggle.unavailable')
      return h.props.t(open ? 'toggle.hide' : 'toggle.show')
    })()
    const nameId = h.id('name')
    const indicatorsId = h.id('indicators')
    return Tooltip(h, {
      props: { label, side: 'bottom', delayMs: 500 },
      view: tip => h.span.style({ display: 'contents' }).children(
        tip.trigger(Button(h, { size: 'sm', className: css.trigger })
          .attr('id', toggleElementId(h.props.sessionId))
          .attr('aria-expanded', open ? 'true' : 'false')
          .attr('aria-controls', open ? panelElementId(h.props.sessionId) : undefined)
          .attr('aria-disabled', available ? undefined : 'true')
          .attr('aria-labelledby', `${nameId} ${indicatorsId}`)
          .attr('data-session-panel-toggle', '')
          .on('click', () => { h.props.toggle(h.props.sessionId); return undefined })
          .children(
            ButtonIcon(h).children(IconFlatListOutlineRegular(h, { props: { size: 16 } })),
            h.span.attr('id', nameId).class(css.name).children(h.props.t('panel.name')),
            h.span.attr('id', indicatorsId).class(css.indicators).children(
              h.props.renderSlot(h, 'conversation.session.panel.indicator', { panelShown: open }),
            ),
          )),
        tip.open ? tip.popup(h.span) : null,
      ),
    })
  },
})
