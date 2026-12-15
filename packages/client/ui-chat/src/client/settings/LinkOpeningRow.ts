/** General Settings row for Chat HTTP(S) link destinations. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { atomRead, type ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { LinkOpening } from '../../chat-settings.ts'
import { PreferenceRow } from './PreferenceRow.ts'

export interface LinkOpeningRowInjected {
  sources: { linkOpening: ObservableSnapshot<LinkOpening>; browserAvailable: ObservableSnapshot<boolean> }
  setLinkOpening: (destination: LinkOpening) => void
}
export type LinkOpeningRowProps = PropsRuntime<'settings.general.item'> & PropsLocale<'chat'> & InjectFace<LinkOpeningRowInjected>
const Destination = atomRead('chat/settings/link-opening', (value: LinkOpening) => value)
const BrowserAvailable = atomRead('chat/settings/browser-available', (value: boolean) => value)

export const LinkOpeningRow = Html.component({
  name: 'LinkOpeningRow', props: componentProps<LinkOpeningRowProps>(), model: Schema.Null, message: Schema.Never,
  reads: {
    destination: { owner: Destination, select: (_model, props) => props.sources.linkOpening },
    browserAvailable: { owner: BrowserAvailable, select: (_model, props) => props.sources.browserAvailable },
  },
}).make({
  init: () => null, update: $ => $.model,
  view: (h) => {
    const { t } = h.props
    if (!h.reads.browserAvailable) return h.span.attr('hidden', '')
    const selectedLabel = t(h.reads.destination === 'sidebar' ? 'settings.links.sidebar' : 'settings.links.newTab')
    return h.span.style({ display: 'contents' }).children(
      PreferenceRow(h, { props: {
        title: t('settings.links.title'), description: t('settings.links.description'),
        value: h.reads.destination, selectedLabel,
        options: [{ id: 'sidebar', label: t('settings.links.sidebar') }, { id: 'new-tab', label: t('settings.links.newTab') }],
        onSelect: (value) =>{ h.props.setLinkOpening(value as LinkOpening) },
      } }),
    )
  },
})
