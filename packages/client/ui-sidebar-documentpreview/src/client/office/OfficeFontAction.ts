import { propsFamily } from '@deepseek-ai/dsh-client-store'
/** Font warning for the Office revision displayed by the document toolbar. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { Atom } from 'effect/reactivity'
import { UiAtom } from '@effect/ui'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type { OfficeStore } from './store.ts'
import type { DocumentSlotCapabilities } from '../contract/document.ts'
import { FontNotice } from './FontNotice.ts'

/** Office toolbar inputs share the body’s conversion result. */
export type OfficeFontActionProps = PropsRuntime<'sidebar.right.tab.document.action'>
  & PropsStore<OfficeStore> & PropsLocale<'sidebarOffice'> & DocumentSlotCapabilities

const ViewRead = UiAtom.family(propsFamily((props: OfficeFontActionProps) => Atom.map(props.store, state => state.byTab[props.tabId])), {
  name: 'sidebarOffice/toolbarView',
})

/**
 * Expose font details only for the currently loaded Office revision.
 */
export const OfficeFontAction = Html.component({
  name: 'OfficeFontAction',
  props: componentProps<OfficeFontActionProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { view: { owner: ViewRead, select: (_model, props) => props } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const held = h.reads.view
    if (h.props.content.kind !== 'renderer' || held?.revision !== h.props.content.revision || held.file === undefined) return h.span.attr('hidden', '')
    return FontNotice(h, { key: String(h.props.content.revision), props: { fonts: held.file.missingFonts, t: h.props.t } })
  },
})
