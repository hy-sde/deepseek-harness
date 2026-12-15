/** Access address, QR login, and pairing approvals for browser sign-in. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { Button, componentProps, IconWarningOutlineMedium, StateDot } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { RemoteConnectionFace, RemoteConnectionState } from './remote-connection-controller.ts'
import type { LoginLinkFace, LoginLinkState } from './login-link-controller.ts'
import type { PairingInjected } from './PairingRequests.ts'
import { PairingRequests } from './PairingRequests.ts'
import { QrCode } from './QrCode.ts'
import css from './RemoteConnectionSection.module.css'

/** Renderer-derived section data, localized copy, and actions. */
export type RemoteConnectionSectionProps = ComposedProps<
  'settings.remoteConnection.content', string, never, undefined,
  RemoteConnectionFace & LoginLinkFace & PairingInjected, never, 'remoteConnection'
>

const ConnectionRead = atomRead('RemoteConnection.state', (state: RemoteConnectionState) => state)
const LinkRead = atomRead('RemoteConnection.link', (state: LoginLinkState) => state)
const ApprovalRead = atomRead('RemoteConnection.approval', (state: { available: boolean; busy: boolean; notice: string | null; sequence: number }) => state)

/** Renderer-owned state read through the injected faces. */
interface SectionState {
  readonly connection: RemoteConnectionState
  readonly link: LoginLinkState
  readonly approval: { readonly available: boolean }
}

function ConnectionNotice<Msg>(h: Html.H<Msg> & { props: { t: (key: never, params?: Record<string, unknown>) => string } },
  state: SectionState) {
  const deployment = state.connection.deployment
  if (deployment === null) return null
  const t = h.props.t as (key: string) => string
  if (deployment.availability === 'available') return h.p.class(css.intro).children(t('addressDescription'))
  const [message, ...steps] = t(deployment.availability).split('\n')
  return h.div.class(css.caution).attr('role', 'status').children(
    h.span.class(css.cautionIcon).attr('aria-hidden', 'true').children(IconWarningOutlineMedium(h, { props: {} })),
    h.div.class(css.cautionBody).children(
      h.p.class(css.warning).children(message),
      steps.length > 0
        ? h.ol.class(css.warning, css.warningList).children(steps.map(step => h.li.key(step).children(step)))
        : null,
    ),
  )
}

function CredentialWarning<Msg>(h: Html.H<Msg> & { props: { t: (key: never) => string } }, http: boolean, method: 'qr' | 'link') {
  const t = h.props.t as (key: string) => string
  return h.div.class(css.caution).key(method).children(
    h.span.class(css.cautionIcon).attr('aria-hidden', 'true').children(IconWarningOutlineMedium(h, { key: method, props: {} })),
    h.div.class(css.cautionBody).children(
      h.p.class(css.cautionTitle).children(t(method === 'qr' ? 'warningTitle' : 'linkWarningTitle')),
      h.p.class(css.warning).children(t(method === 'qr' ? 'warning' : 'linkWarning')),
      http ? h.p.class(css.warning).children(t('httpWarning')) : null,
    ),
  )
}

function AccessAddressCard<Msg>(h: Html.H<Msg> & {
  props: RemoteConnectionSectionProps
}, state: SectionState) {
  const deployment = state.connection.deployment
  const error = state.connection.error
  const link = state.link
  const credentialUrl = deployment?.loginUrlAllowed ? link.url : null
  const http = deployment?.url.startsWith('http:') === true
  return h.section.class(css.card).attr('aria-label', h.props.t('addressTitle')).children(
    h.header.class(css.header).children(h.h3.class(css.methodTitle).children(h.props.t('addressTitle'))),
    deployment?.availability !== 'available' && error !== null
      ? [
        h.p.class(css.error).attr('role', 'alert').children(h.props.t(error)),
        h.div.class(css.actions).children(Button(h, { variant: 'outline', size: 'sm' }).attr('type', 'button')
          .on('click', () => { h.props.reload(); return undefined }).children(h.props.t('retry'))),
      ]
      : null,
    deployment !== null
      ? h.div.class(css.linkRow).children(
        h.div.class(css.linkPreview).children(h.code.class(css.linkUrl).children(credentialUrl ?? deployment.url)),
        Button(h, { variant: 'outline', size: 'sm' }).attr('type', 'button')
          .prop('disabled', link.phase === 'copying')
          .on('click', () => { h.props.copyLink(); return undefined }).children(h.props.t('copyLink')),
      )
      : null,
    credentialUrl !== null && link.copied ? CredentialWarning(h, http, 'link') : null,
  )
}

function QrLoginCard<Msg>(h: Html.H<Msg> & { props: RemoteConnectionSectionProps }, state: SectionState) {
  const { deployment, phase, ticket, error, remainingSeconds, retainDetails } = state.connection
  const busy = phase === 'loading' || phase === 'creating' || phase === 'cancelling'
  const http = deployment?.url.startsWith('http:') === true
  const visibleTicket = phase === 'pending' && ticket !== null ? ticket : null
  const showQrPreview = visibleTicket !== null || busy
  const showDetails = visibleTicket !== null || retainDetails
  const regenerate = ticket !== null || retainDetails || phase === 'used' || phase === 'expired' || phase === 'replaced'
  const showQrBody = phase !== 'ready' && phase !== 'cancelled'
  return h.section.class(css.card).attr('aria-label', h.props.t('qrTitle')).attr('aria-busy', busy ? 'true' : undefined).children(
    h.header.class(css.cardHeader).children(
      h.h3.class(css.methodTitle).children(h.props.t('qrTitle')),
      h.div.class(css.cardActions).children(
        Button(h, { variant: 'primary', size: 'sm' }).attr('type', 'button').prop('disabled', busy)
          .on('click', () => { h.props.create(); return undefined })
          .children(h.props.t(regenerate ? 'regenerate' : 'generate')),
        ticket !== null || phase === 'creating'
          ? Button(h, { variant: 'outline', size: 'sm' }).attr('type', 'button').prop('disabled', busy)
            .on('click', () => { h.props.cancel(); return undefined }).children(h.props.t('cancel'))
          : null,
      ),
    ),
    (() => {
      if (!showQrBody) return null
      const qrSymbol = (() => {
        if (!showQrPreview) return null
        const qr = visibleTicket !== null
          ? QrCode(h, { value: visibleTicket.url, size: 240, margin: 4, level: 'M', label: h.props.t('qr'), className: css.qr })
          : null
        const progress = busy
          ? h.div.class(css.progress).attr('role', 'status').attr('aria-label', h.props.t(phase))
            .children(StateDot(h, { props: { state: 'ongoing', size: 20 } }))
          : null
        return h.div.class(css.symbol).children(qr, progress)
      })()
      const qrField = (() => {
        if (!showQrPreview) return null
        let fieldClass = css.field
        if (!showDetails) fieldClass = `${css.field} ${css.placeholder}`
        const ariaHidden = showDetails ? undefined : 'true'
        return h.div.class(fieldClass).attr('aria-hidden', ariaHidden).children(
          h.p.class(css.qrDetails).children(h.span.class(css.countdown).attr('role', 'timer').attr('aria-live', 'off')
            .children(h.props.t('expires', { seconds: String(remainingSeconds) }))),
          CredentialWarning(h, http, 'qr'),
        )
      })()
      return h.div.class(css.cardBody).children(
        qrSymbol,
        h.div.class(css.field).children(
          qrField,
          phase === 'expired' ? h.div.class(css.caution).attr('role', 'status').children(
            h.span.class(css.cautionIcon).attr('aria-hidden', 'true').children(IconWarningOutlineMedium(h, { props: {} })),
            h.div.class(css.cautionBody).children(h.p.class(css.warning).children(h.props.t('expired'))),
          ) : null,
          phase === 'used' || phase === 'replaced' ? h.p.class(css.notice).attr('role', 'status').children(h.props.t(phase)) : null,
          error !== null ? h.p.class(css.error).attr('role', 'alert').children(h.props.t(error)) : null,
          error === 'loadFailed' || error === 'statusFailed'
            ? h.div.class(css.actions).children(Button(h, { variant: 'outline', size: 'sm' }).attr('type', 'button')
              .on('click', () => { h.props.reload(); return undefined }).children(h.props.t('retry')))
            : null,
        ),
      )
    })(),
  )
}

/** Present address prerequisites, an access address, available QR login, and pairing cards. */
export const RemoteConnectionSection = Html.component({
  name: 'RemoteConnectionSection',
  props: componentProps<RemoteConnectionSectionProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: {
    connection: { owner: ConnectionRead, select: (_model, props) => props.sources.remoteConnection },
    link: { owner: LinkRead, select: (_model, props) => props.sources.loginLink },
    approval: { owner: ApprovalRead, select: (_model, props) => props.sources.approval },
  },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const state: SectionState = { connection: h.reads.connection, link: h.reads.link, approval: h.reads.approval }
    const available = state.connection.deployment?.availability === 'available'
    const loading = state.connection.phase === 'loading' && state.connection.deployment === null
    const pairing = state.approval.available
      ? PairingRequests(h, {
        props: {
          sources: { approval: h.props.sources.approval },
          decide: h.props.decide, dismiss: h.props.dismiss, t: h.props.t,
          resource: address => h.props.keyedSources.resource(address),
        },
      })
      : null
    if (loading) {
      return h.section.class(css.section).attr('aria-label', h.props.t('title')).children(
        pairing,
        h.div.class(css.loading).attr('role', 'status').attr('aria-label', h.props.t('loading'))
          .children(StateDot(h, { props: { state: 'ongoing', size: 20 } })),
      )
    }
    return h.section.class(css.section).attr('aria-label', h.props.t('title')).children(
      h.h2.class(css.title).children(h.props.t('title')),
      ConnectionNotice(h, state),
      AccessAddressCard(h, state),
      available ? QrLoginCard(h, state) : null,
      pairing,
    )
  },
})
