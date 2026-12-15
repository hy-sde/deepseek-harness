/** Anchored popover shell the timing pickers share. */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import css from './PickerPopover.module.css'

/** Inputs of the picker shell. */
export interface PickerPopoverProps {
  /** CSS anchor name assigned to the trigger. */
  readonly anchorName: string
  /** Accessible name of the panel. */
  readonly label: string
  /** Layout class of this picker's contents.
   * (`| undefined` for exactOptionalPropertyTypes: the CSS module types every class as optional.) */
  readonly className: string | undefined
}

/**
 * Render one picker panel as a top-layer card fixed below its trigger.
 *
 * The panel is a manual popover, so an ancestor's `overflow` cannot crop it.
 * The owning form closes it on outside presses and Escape.
 * @param h - The owning component's native HTML helper.
 * @param props - The trigger's anchor name and the panel's name and layout class.
 * @param children - The picker's columns or month grid.
 * @returns The panel.
 */
export function PickerPopover<Msg>(
  h: Html.H<Msg>,
  props: PickerPopoverProps,
  ...children: ReadonlyArray<View.Input<Msg, unknown>>
): Html.Element<Msg, unknown, Html.Events, HTMLDivElement, 'div'> {
  return h.div
    .class(css.panel ?? false)
    .class(props.className ?? false)
    .popover('manual', true)
    .style({ positionAnchor: props.anchorName })
    // The rows that open a picker declare `aria-haspopup="dialog"`, so the
    // panel is the dialog they announce, named by the row's own label.
    .attr('role', 'dialog')
    .attr('aria-label', props.label)
    .children(...children)
}
