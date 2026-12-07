/** Confirmation shown when this page reconnects to a Host running another release. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { Button, componentProps, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { ClientReleaseChange, WebBootRelease } from '@deepseek-ai/dsh-client-modules/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import css from './HostReleasePrompt.module.css'

/** Registrant-private face: the page's release change and its two decisions. */
export interface HostReleasePromptInjected {
  dismissRelease: () => void
  reloadPage: () => void
  sources: { releaseChange: { getSnapshot(): ClientReleaseChange | undefined; subscribe(listener: () => void): () => void } }
}

/** Overlay props: the root overlay owner share, the `settings` copy, and the injected face. */
export type HostReleasePromptProps = ComposedProps<
  'shell.overlay', string, never, undefined, HostReleasePromptInjected, never, 'settings'
>

const ReleaseChange = atomRead('HostReleasePrompt.change', (value: ClientReleaseChange | undefined) => value)

function transitionText(from: WebBootRelease | undefined, to: WebBootRelease | undefined, unknown: string): [string, string] {
  const field = from?.version !== to?.version ? 'version' : 'commit'
  return [from?.[field] ?? unknown, to?.[field] ?? unknown]
}

function Transition<Msg>(h: Html.H<Msg>, { label, from, to, done }: { label: string; from: string; to: string; done: boolean }) {
  return h.span.style({ display: 'contents' }).children(
    h.span.class(css.label).children(label),
    h.span.class(css.release, done ? css.faded : css.solid).children(from),
    h.span.attr('aria-hidden', 'true').class(css.line, done ? css.done : css.pending),
    h.span.class(css.release, done ? css.solid : css.faded).children(to),
  )
}

/**
 * Ask whether to reload after the Host changed releases; closing the dialog keeps the page.
 * @param h - the owning view helper.
 * @returns the dialog while a change is announced; otherwise nothing.
 */
export const HostReleasePrompt = Html.component({
  name: 'HostReleasePrompt',
  props: componentProps<HostReleasePromptProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { change: { owner: ReleaseChange, select: (_model, props) => props.sources.releaseChange } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const change = h.reads.change
    if (change === undefined) return h.span.attr('hidden', '')
    const { t } = h.props
    const unknown = t('hostRelease.unknown')
    const [serviceFrom, serviceTo] = transitionText(change.previous, change.host, unknown)
    const [pageFrom, pageTo] = transitionText(change.page, change.host, unknown)
    return Modal(h, {
      props: {
        open: true,
        title: t('hostRelease.title'),
        description: t('hostRelease.description'),
        closeLabel: t('hostRelease.later'),
        className: css.dialog ?? '',
      },
      onEmit: { RequestedClose: () => { h.props.dismissRelease(); return undefined } },
      slots: {
        body: h.div.class(css.transitions).children(
          Transition(h, { label: t('hostRelease.service'), from: serviceFrom, to: serviceTo, done: true }),
          Transition(h, { label: t('hostRelease.page'), from: pageFrom, to: pageTo, done: false }),
        ),
        footer: [
          Button(h, { variant: 'outline' }).attr('data-modal-autofocus', '')
            .on('click', () => { h.props.dismissRelease(); return undefined })
            .children(t('hostRelease.later')),
          Button(h, { variant: 'primary' })
            .on('click', () => { h.props.reloadPage(); return undefined })
            .children(t('hostRelease.reload')),
        ],
      },
    })
  },
})
