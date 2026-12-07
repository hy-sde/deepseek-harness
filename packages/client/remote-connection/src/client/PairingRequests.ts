/** Approval controls and persistent outcome notices, independent of Cordis contexts. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import type { Atom } from 'effect/reactivity'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { Button, componentProps, IconWarningOutlineMedium, StateDot, Toast } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps, PropsLocale, SlotInjectFace } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-resources/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type { PairingDecision, PairingRequestId } from '../types.ts'
import type { ApprovalState } from './pairing-approval.ts'
import type {} from './pairing-resource.ts'
import css from './PairingRequests.module.css'
import card from './RemoteConnectionSection.module.css'

/** Owner operations and mutation state bound by the client plugin. */
export interface PairingInjected {
  readonly sources: { readonly approval: ObservableSnapshot<ApprovalState> }
  /** @param id - selected request. @param decision - allow or deny. @returns after the operation settles. */
  decide: (id: PairingRequestId, decision: PairingDecision) => Promise<void>
  /** Dismiss the latest approval outcome. */
  dismiss: () => void
}

type Face = SlotInjectFace<PairingInjected> & PropsLocale<'remoteConnection'>

type PairingResource = (address: string) => Atom.Atom<unknown>

/** Approval card for pending requests and list-read feedback. */
export const PairingRequests = Html.component({
  name: 'PairingRequests',
  props: componentProps<Face & { readonly resource: PairingResource }>(),
  model: Schema.Struct({ retry: Schema.Number }),
  message: Schema.Union([Schema.Struct({ _tag: Schema.Literal('Retry') })]),
  reads: {
    requests: { owner: atomRead('PairingRequests.resource', (value: unknown) => value), select: (model, props) => props.resource(`dsh-resource://device-pairing/requests?retry=${String(model.retry)}`) },
    approval: { owner: atomRead('PairingRequests.approval', (value: ApprovalState) => value), select: (_model, props) => props.sources.approval },
  },
}).make({
  init: () => ({ retry: 0 }),
  update: $ => ({ retry: $.model.retry + 1 }),
  view: (h) => {
    const title = h.id('pairing-title')
    const requests = h.reads.requests as {
      readonly status: string
      readonly value?: { readonly requests?: readonly { id: PairingRequestId; code: string; sourceIp?: string }[] }
    }
    const busy = h.reads.approval.busy
    const pendingRequests = requests.status === 'live' ? requests.value?.requests : undefined
    const hasRequests = pendingRequests !== undefined && pendingRequests.length > 0
    return h.section.class(card.card, css.section).attr('aria-labelledby', title).children(
      h.header.class(card.cardHeader).children(h.h3.class(card.methodTitle).attr('id', title).children(h.props.t('pairing.title'))),
      h.p.class(card.description).children(h.props.t('pairing.description')),
      hasRequests ? h.div.class(card.caution).attr('role', 'note').children(
        h.span.class(card.cautionIcon).attr('aria-hidden', 'true').children(IconWarningOutlineMedium(h, { props: {} })),
        h.p.class(card.warning).children(h.props.t('pairing.permission')),
      ) : null,
      requests.status === 'loading'
        ? h.div.class(css.empty).attr('role', 'status').attr('aria-label', h.props.t('pairing.loading'))
          .children(StateDot(h, { props: { state: 'ongoing' } }))
        : null,
      requests.status === 'failed' || requests.status === 'none'
        ? h.div.class(css.notice).children(
          h.p.class(css.error).attr('role', 'alert').children(h.props.t('pairing.readFailed')),
          Button(h, { variant: 'outline', size: 'sm' }).attr('type', 'button')
            .on('click', { _tag: 'Retry' }).children(h.props.t('pairing.retry')),
        )
        : null,
      (pendingRequests ?? []).map(request => h.div.class(css.request).key(String(request.id)).children(
        h.div.class(css.details).children(
          h.div.class(css.identity).children(
            h.span.class(css.label).children(h.props.t('pairing.code')),
            h.code.class(css.code).children(`${request.code.slice(0, 4)} ${request.code.slice(4)}`),
          ),
          h.p.class(css.sourceIp).children(
            h.span.children(h.props.t('pairing.sourceIp')),
            h.span.children(request.sourceIp ?? h.props.t('pairing.sourceIpUnknown')),
          ),
        ),
        h.div.class(card.cardActions, css.actions).children(
          Button(h, { variant: 'primary', size: 'sm' }).attr('type', 'button').prop('disabled', busy)
            .on('click', () => { void h.props.decide(request.id, 'allow'); return undefined })
            .children(h.props.t('pairing.approve')),
          Button(h, { variant: 'outline', size: 'sm' }).attr('type', 'button').prop('disabled', busy)
            .on('click', () => { void h.props.decide(request.id, 'deny'); return undefined })
            .children(h.props.t('pairing.deny')),
        ),
      )),
    )
  },
})

/** Announce the decision even when the owner has closed Settings. */
export const PairingToast = Html.component({
  name: 'PairingToast',
  props: componentProps<ComposedProps<'shell.overlay', string, never, undefined, PairingInjected, never, 'remoteConnection'>>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { approval: { owner: atomRead('PairingToast.approval', (value: ApprovalState) => value), select: (_model, props) => props.sources.approval } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const state = h.reads.approval
    if (state.notice === null) return h.span.attr('hidden', '')
    return Toast(h, {
      key: String(state.sequence),
      props: {
        text: h.props.t(`pairing.${state.notice}`),
        ...state.notice === 'approved' || state.notice === 'denied' ? { tone: 'success' as const } : {},
      },
      onEmit: { Done: () => { h.props.dismiss(); return undefined } },
    })
  },
})
