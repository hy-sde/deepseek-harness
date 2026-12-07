/** Short report content, its duration, and links to the included reports. */
import { Html } from '@effect/ui/html'
import { Button, IconListPenOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { IntervalReport, TimelineView } from '../records.ts'
import { formatDuration, formatPeriod, savedPeriod } from '../periods.ts'
import { DetailHeader } from './DetailHeader.ts'
import { AnnotationEditor, Annotations, annotationDraftOf } from './Annotations.ts'
import type { AnnotationDraftControl } from './store.ts'
import type { AnnotationRequest } from './actions.ts'

/** Props of one report's detail page. */
export interface ReportDetailsProps extends PropsLocale<'timeline'> {
  readonly view: TimelineView
  readonly locale?: string
  readonly reportId: IntervalReport['id'] | null
  readonly openReport: (id: IntervalReport['id']) => void
  readonly back: () => void
  readonly annotate: (request: AnnotationRequest) => Promise<{ notified: boolean }>
  readonly annotationDraft?: AnnotationDraftControl | undefined
}

/** Render the short report content with actual duration and included reports. */
export function ReportDetails<Msg>(h: Html.H<Msg>, props: ReportDetailsProps) {
  const { view, locale = 'en', reportId, openReport, back, annotate, t } = props
  const draft = annotationDraftOf(props.annotationDraft)
  const noteOpen = draft.draft.open
  const report = view.reports.find(item => item.id === reportId)
  const period = report === undefined ? undefined : savedPeriod(report)
  return h.section.class('timeline-details timeline-summary timeline-detail-layout')
    .attr('data-level', report === undefined ? undefined : String(report.level))
    .attr('aria-label', t('details')).children(
      report === undefined
        ? h.span.style({ display: 'contents' }).children(
          DetailHeader(h, { title: t('details'), back, t }),
          h.p.class('timeline-muted').children(t('selectReport')),
        )
        : h.span.style({ display: 'contents' }).children(
          DetailHeader(h, {
            title: `${t('rollup')} · ${t('level')} ${report.level + 1}`,
            back,
            t,
            children: h.span.class('timeline-muted').children(formatDuration(report.end - report.start)),
          }),
          h.div.class('timeline-detail-scroll').children(
            h.p.class('timeline-muted').children(
              h.time.attr('datetime', new Date(report.start).toISOString())
                .children(new Date(report.start).toLocaleString(locale)),
              ' – ',
              h.time.attr('datetime', new Date(report.end).toISOString())
                .children(new Date(report.end).toLocaleString(locale)),
            ),
            h.p.class('timeline-report-meta').children(
              `${report.toolCount} ${t('toolCalls')}`,
              period !== undefined && ` · ${t('savedPeriod')}: ${formatPeriod(period)}`,
              report.workMs !== undefined && report.workMs !== period
                && ` · ${t('coveredWork')}: ${formatDuration(report.workMs)}`,
            ),
            (['progress', 'uncertainties', 'userActions'] as const).map(key =>
              report.summary[key].length === 0 ? null : h.section.key(key).attr('data-section', key).children(
                h.h4.children(t(key === 'progress' ? 'reportProgress' : key)),
                h.ul.children(report.summary[key].map(line => h.li.key(line).children(line))),
              )),
            report.children.length === 0 ? null : h.details.children(
              h.summary.children(`${t('children')} · ${report.children.length}`),
              report.children.map((id) => {
                const child = view.reports.find(item => item.id === id)
                return child === undefined ? null : h.button.class('timeline-report-link')
                  .attr('data-report-id', id).key(id).attr('data-level', String(child.level))
                  .on('click', () => { openReport(id) })
                  .children(h.span.class('timeline-level-dot'), child.summary.progress[0])
              }),
            ),
            Annotations(h, {
              locale,
              annotations: view.annotations.filter(annotation =>
                annotation.target.kind === 'report' && annotation.target.report === report.id),
              t,
            }),
          ),
          h.footer.class('timeline-detail-actions').children(
            AnnotationEditor(h, {
              props: {
                target: { kind: 'report', report: report.id },
                draft: draft.draft,
                update: draft.update,
                save: annotate,
                t,
              },
            }),
            Button(h, { className: 'timeline-task-action timeline-report-note' })
              .attr('aria-pressed', noteOpen ? 'true' : 'false')
              .attr('aria-expanded', noteOpen ? 'true' : 'false')
              .on('click', () => { draft.update({ open: !noteOpen }) })
              .children(IconListPenOutlineRegular(h, { props: { size: 18 } }), h.span.children(t('addAnnotation'))),
          ),
        ),
    )
}
