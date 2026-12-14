/** Capture delivery action ownership without duplicating the opening-control implementation. */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { SlotMap } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-deliverables/client'

/**
 * Build the native action a delivery slot contributes, reading the owner share it receives.
 * @param h - the owning view's HTML helper.
 * @param _name - the child slot key that dispatched this render.
 * @param input - the owner share of the delivery row.
 * @returns the action button, or nothing while the Host cannot act on the file.
 */
export function renderFileActions<Msg>(h: Html.H<Msg>, _name: string, input: object): View.Content<Msg> | null {
  const props = input as SlotMap['deliverables.file.actions']['owner']
  const disabled = props.pending ? '' : undefined
  return props.available ? h.button
    .attr('type', 'button')
    .attr('data-action-url', props.actionUrl)
    .attr('disabled', disabled)
    .on('click', () => { void props.onAction('open'); return undefined })
    .children('Native file action') : null
}
