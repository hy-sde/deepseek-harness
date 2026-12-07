/**
 * Controlled risk acknowledgement dialog shared by product surfaces that
 * must gate a sensitive action behind an explicit checkbox.
 */
import type { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { Button } from './Button.tsx'
import { Checkbox } from './Checkbox.tsx'
import { Modal } from './Modal.tsx'
import css from './RiskConfirmation.module.css'

export interface RiskConfirmationProps {
  open: boolean
  title: string
  description: string
  acknowledgeLabel: string
  cancelLabel: string
  closeLabel: string
  confirmLabel: string
  acknowledged: boolean
  disabled?: boolean | undefined
  onAcknowledgedChange?: ((acknowledged: boolean) => void) | undefined
  onCancel?: (() => void) | undefined
  onConfirm?: (() => void) | undefined
}

/** Owner messages for the confirmation's three interactions; each returns the parent's message. */
export interface RiskConfirmationActions<Msg> {
  readonly Acknowledged?: ((acknowledged: boolean) => Msg | undefined) | undefined
  readonly Cancel?: (() => Msg | undefined) | undefined
  readonly Confirm?: (() => Msg | undefined) | undefined
}

/**
 * Render one in-page confirmation whose primary action is unavailable until
 * the caller-controlled acknowledgement is checked.
 * @param h - The owning component's native HTML helper.
 * @param props - Copy, acknowledgement state, and optional caller actions.
 * @param actions - Optional message-returning handlers, preferred over the callbacks.
 * @returns The modal element with acknowledgement body and action footer.
 */
export function RiskConfirmation<Msg>(
  h: Html.H<Msg>,
  {
    open,
    title,
    description,
    acknowledgeLabel,
    cancelLabel,
    closeLabel,
    confirmLabel,
    acknowledged,
    disabled = false,
    onAcknowledgedChange,
    onCancel,
    onConfirm,
  }: RiskConfirmationProps,
  actions: RiskConfirmationActions<Msg> = {},
): View.Content<Msg> {
  return Modal(h, {
    props: {
      open,
      title,
      tone: 'warning',
      closeLabel,
      className: css.confirmation ?? '',
      contentClassName: css.confirmationContent ?? '',
    },
    slots: {
      body: [
        h.p.class(css.description).children(description),
        Checkbox(h, {
          className: css.acknowledgement,
          checked: acknowledged,
          disabled,
          modalAutofocus: true,
          label: acknowledgeLabel,
        }).on('change', ({ checked }) => {
          if (actions.Acknowledged !== undefined) return actions.Acknowledged(checked)
          onAcknowledgedChange?.(checked)
          return undefined
        }),
      ],
      footer: [
        Button(h, { variant: 'outline', className: css.modalAction })
          .on('click', () => {
            if (actions.Cancel !== undefined) return actions.Cancel()
            onCancel?.()
            return undefined
          })
          .children(cancelLabel),
        Button(h, { variant: 'primary', className: css.confirmAction })
          .prop('disabled', disabled || !acknowledged)
          .on('click', () => {
            if (actions.Confirm !== undefined) return actions.Confirm()
            onConfirm?.()
            return undefined
          })
          .children(confirmLabel),
      ],
    },
  })
}
