/** Detail page for one task or report. */
import { Html } from '@effect/ui/html'
import { Button, IconQuestionOutlineRegular, Tag, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { ProgressPrecision } from '../policy.ts'
import type { TimelineView } from '../records.ts'
import { measureAll } from '../tasks.ts'
import type { DetailTarget } from './navigation.ts'
import { ReportDetails } from './ReportDetails.ts'
import { statusTones } from './status.ts'
import { formatProgress, formatWeight } from './Progress.ts'
import { DetailHeader } from './DetailHeader.ts'
import { TaskActions } from './TaskActions.ts'
import { TaskHistory } from './TaskHistory.ts'
import { Markdown } from './Markdown.ts'
import type { PlaybackState } from './TaskActions.ts'
import { AnnotationEditor, Annotations, annotationDraftOf } from './Annotations.ts'
import type { AnnotationDraftControl } from './store.ts'
import type { AnnotationRequest, PriorityRequest, TaskRequest } from './actions.ts'

/** Props of the Task Tree or Timeline detail page. */
export interface DetailsProps extends PropsLocale<'timeline'> {
  readonly view: TimelineView
  readonly locale?: string
  readonly target: DetailTarget
  readonly decimals: ProgressPrecision
  readonly back: () => void
  readonly open: (target: DetailTarget) => void
  readonly requestTask: (request: TaskRequest) => Promise<void>
  readonly playback: PlaybackState
  readonly setPriority: (request: PriorityRequest) => Promise<void>
  readonly annotate: (request: AnnotationRequest) => Promise<{ notified: boolean }>
  readonly annotationDraft?: AnnotationDraftControl | undefined
}

/** The active Task Tree or Timeline tab owns this detail page and its return history. */
export function Details<Msg>(h: Html.H<Msg>, props: DetailsProps) {
  const { target, open, locale = 'en', view, t } = props
  return h.div.class('timeline-detail-page').children(
    target.kind === 'report'
      ? ReportDetails(h, {
        locale,
        view,
        reportId: target.report,
        openReport: (report) => { open({ kind: 'report', report }) },
        t,
        back: props.back,
        annotate: props.annotate,
        annotationDraft: props.annotationDraft,
      })
      : TaskDetails(h, { ...props, target }),
  )
}

function TaskDetails<Msg>(h: Html.H<Msg>, props: DetailsProps & { target: Extract<DetailTarget, { kind: 'task' }> }) {
  const { view, locale = 'en', target, decimals, back, requestTask, playback, setPriority, annotate, t } = props
  const draft = annotationDraftOf(props.annotationDraft)
  const noteOpen = draft.draft.open
  const tree = view.trees.find(item => item.id === target.tree)
  const task = tree?.tasks.find(item => item.id === target.task)
  if (tree === undefined || task === undefined) {
    return h.span.style({ display: 'contents' }).children(
      DetailHeader(h, { title: t('details'), back, t }),
      h.p.attr('role', 'status').children(t('detailUnavailable')),
    )
  }
  const measure = measureAll(tree.tasks).get(task.id)
  const group = tree.tasks.some(child => child.parent === task.id && child.status !== 'retired')
  return h.article.class('timeline-detail-layout').attr('aria-label', t('details')).children(
    DetailHeader(h, {
      title: task.title,
      back,
      t,
      children: Tag(h, { tone: statusTones[measure?.status ?? task.status] }).children(t(measure?.status ?? task.status)),
    }),
    h.div.class('timeline-detail-scroll').children(
      h.p.class('timeline-eyebrow').children(tree.title),
      task.description !== undefined && Markdown(h, { text: task.description, t }),
      task.note !== undefined && Markdown(h, { text: task.note, t }),
      h.dl.class('timeline-task-metrics').children(
        h.div.children(h.dt.children(t('progress')), h.dd.children(`${formatProgress(measure?.progress ?? 0, decimals)}%`)),
        h.div.children(
          h.dt.children(
            t('durationWeight'),
            Tooltip(h, {
              props: { label: t('weightHint'), side: 'top', maxWidth: 320, portal: true, openOnClick: true },
              view: tip => h.span.style({ display: 'contents' }).children(
                tip.trigger(Button(h, { className: 'timeline-icon-button timeline-estimate-help' })
                  .attr('aria-label', t('weightHint'))
                  .children(IconQuestionOutlineRegular(h, { props: { size: 14 } }))),
                tip.open ? tip.popup(h.span) : null,
              ),
            }),
          ),
          h.dd.children(formatWeight(task.timeShare)),
        ),
        group ? null : h.div.children(
          h.dt.children(t('completedUnits')),
          h.dd.children(`${task.done[0]} / ${task.done[1]}`),
        ),
      ),
      task.details !== undefined && Markdown(h, { text: task.details, t }),
      Annotations(h, {
        locale,
        annotations: view.annotations.filter(annotation =>
          annotation.target.kind === 'task'
          && annotation.target.tree === tree.id
          && annotation.target.task === task.id),
        t,
      }),
      TaskHistory(h, { props: { locale, task, decimals, t } }),
    ),
    h.footer.class('timeline-detail-actions').children(
      AnnotationEditor(h, {
        props: {
          target: { kind: 'task', tree: tree.id, task: task.id },
          draft: draft.draft,
          update: draft.update,
          save: annotate,
          t,
        },
      }),
      TaskActions(h, {
        props: {
          playback,
          tree,
          task,
          status: measure?.status ?? task.status,
          request: requestTask,
          setPriority: priority => setPriority({ tree: tree.id, task: task.id, priority }),
          annotationOpen: noteOpen,
          annotate: () => { draft.update({ open: !noteOpen }) },
          t,
        },
      }),
    ),
  )
}
