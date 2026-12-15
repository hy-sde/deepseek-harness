/** Read-only Markdown viewer for logged plans and temporary review documents. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { UiAtom } from '@effect/ui'
import { Atom } from 'effect/reactivity'
import { componentProps, FileTypeIcon, MarkdownText } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRenderFactories, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { ResourceSnapshot, ResourceStatus } from '@deepseek-ai/dsh-client-resources/client'
import type { RemoteFailure } from '@deepseek-ai/dsh-typert-protocol'
import type { SidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {} from './plan-resource.ts'
import type { PlanDocument, SubmittedPlan } from './plan.ts'
import { isReviewPreviewAddress } from './review-preview.ts'
import { planFailureLine } from './failure-line.ts'
import css from './PlanPreview.module.css'

type PlanPreviewProps = PropsRuntime<'sidebar.right.pane.tab'> & PropsRenderSlots<never> & PropsRenderFactories & PropsLocale<'plan'>
type PlanTitleProps = PropsRuntime<'sidebar.right.pane.tab.title'> & PropsRenderSlots<never> & PropsRenderFactories

interface PreviewState {
  readonly info: SidebarRightTabInfo | undefined
  readonly resource: ResourceSnapshot<SubmittedPlan> | undefined
}

const PreviewRead = UiAtom.family((props: PlanPreviewProps | PlanTitleProps) => Atom.readable((get) => {
  const info = get(props.sources.tabInfo)
  if (info === undefined) return { info: undefined, resource: undefined } satisfies PreviewState
  if (isReviewPreviewAddress(info.tab.navigation.address)) return { info, resource: undefined }
  return { info, resource: get(props.keyedSources.resource<'plan'>(info.tab.navigation.address)) } satisfies PreviewState
}), { name: 'ui-plan/preview' })

/** Resolve the document a tab shows: its in-memory review text or its logged resource. */
function documentOf(
  state: PreviewState,
): {
  readonly temporary: boolean
  readonly plan: PlanDocument | undefined
  readonly status: ResourceStatus
  readonly failure: RemoteFailure | undefined
} {
  if (state.info === undefined) return { temporary: false, plan: undefined, status: 'loading', failure: undefined }
  const { address, params } = state.info.tab.navigation
  if (isReviewPreviewAddress(address)) {
    const plan = params !== undefined && 'planReview' in params ? params.planReview : undefined
    return { temporary: true, plan, status: 'none', failure: undefined }
  }
  const snapshot = state.resource
  return { temporary: false, plan: snapshot?.value, status: snapshot?.status ?? 'none', failure: snapshot?.failure }
}

/**
 * Render the submitted plan with its complete Markdown.
 * @returns the plan document or a localized loading/failure state.
 */
export const PlanPreview = Html.component({
  name: 'PlanPreview',
  props: componentProps<PlanPreviewProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { preview: { owner: PreviewRead, select: (_model, props) => props } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { t } = h.props
    const { temporary, plan, status, failure } = documentOf(h.reads.preview)
    if (plan === undefined) {
      return h.div.class(css.message).attr('role', 'status').children(
        (() => {
          if (temporary) return t('preview.expired')
          if (status === 'none') return t('preview.unavailable')
          if (status === 'failed') return t('preview.failed')
          return t('preview.loading')
        })(),
        !temporary && failure !== undefined ? h.p.children(planFailureLine(t, failure)) : undefined,
      )
    }
    const labels = {
      code: {
        copyLabel: t('copy'),
        copiedLabel: t('copied'),
        toolbarLabels: {
          codeLabel: t('codeBlock.title'),
          wrapLabel: t('codeBlock.wrap'),
          unwrapLabel: t('codeBlock.unwrap'),
        },
      },
      footnotes: t('markdown.footnotes'),
    }
    const address = h.reads.preview.info?.tab.navigation.address
    return h.section
      .class(css.preview)
      .attr('data-plan-preview', 'callId' in plan && typeof plan.callId === 'string' ? plan.callId : address)
      .attr('aria-label', plan.title)
      .children(
        h.div.class(css.document).children(
          MarkdownText(h, { props: { text: plan.markdown, labels } }),
        ),
      )
  },
})

/**
 * Display a plain file icon and the heading in its tab after resource recovery.
 * @returns a decorative file icon followed by the recovered title or initial localized label.
 */
export const PlanTitle = Html.component({
  name: 'PlanTitle',
  props: componentProps<PlanTitleProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { preview: { owner: PreviewRead, select: (_model, props) => props } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const state = h.reads.preview
    if (state.info === undefined) return h.el('span').attr('style', 'display: contents')
    const { plan } = documentOf(state)
    return h.span.attr('style', 'display: contents').children(
      FileTypeIcon(h, { props: { kind: 'other', size: 16, className: css.titleIcon } }),
      plan?.title ?? state.info.tab.title,
    )
  },
})
