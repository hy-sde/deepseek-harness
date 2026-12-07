/** Append-only user feedback, its read-only history, and the draft editor. */
import { Command, Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { Effect, Schema } from 'effect'
import { Button, Tag, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { Annotation, AnnotationTarget, TimelineView } from '../records.ts'
import { newId } from '../records.ts'
import { formatPeriod, savedPeriod } from '../periods.ts'
import type { AnnotationRequest } from './actions.ts'
import { Markdown } from './Markdown.ts'
import { emptyDraft } from './store.ts'
import type { AnnotationDraftControl } from './store.ts'

const controlStatuses = {
  applied: { labelKey: 'controlApplied', tone: 'success' },
  completed: { labelKey: 'taskCompleted', tone: 'success' },
  unavailable: { labelKey: 'controlUnavailable', tone: 'warning' },
  answered: { labelKey: 'controlAnswered', tone: 'warning' },
  superseded: { labelKey: 'controlSuperseded', tone: 'neutral' },
  waiting: { labelKey: 'controlWaiting', tone: 'info' },
  unknown: { labelKey: 'controlDeliveryUnknown', tone: 'warning' },
} as const

function annotationStatus(annotation: Annotation) {
  if (annotation.control !== undefined) {
    return controlStatuses[
      annotation.control.outcome?.status
        ?? (annotation.control.delivery === 'unknown' ? 'unknown' : 'waiting')
    ]
  }
  return annotation.reply === null
    ? ({ labelKey: 'annotationOpen', tone: 'info' } as const)
    : ({ labelKey: 'annotationResolved', tone: 'success' } as const)
}

/** Read the session-owned draft, or a local empty one when the surface owns no draft. */
export function annotationDraftOf(control?: AnnotationDraftControl): AnnotationDraftControl {
  return control ?? { draft: emptyDraft, update: () => {} }
}

/** Append-only user feedback with one agent resolution. */
export function Annotations<Msg>(h: Html.H<Msg>, { annotations, locale = 'en', targetTitle, t }: {
  locale?: string
  annotations: readonly Annotation[]
  targetTitle?: ((target: AnnotationTarget) => View.Content<Msg, unknown>) | undefined
} & PropsLocale<'timeline'>) {
  if (annotations.length === 0) {
    return h.section.class('timeline-annotations').attr('aria-labelledby', h.id('annotations')).children(
      h.h3.attr('id', h.id('annotations')).children(t('annotations'), ' ', h.span.class('timeline-muted').children(String(annotations.length))),
      h.p.class('timeline-muted').children(t('emptyAnnotations')),
    )
  }
  return h.section.class('timeline-annotations').attr('aria-labelledby', h.id('annotations')).children(
    h.h3.attr('id', h.id('annotations')).children(t('annotations'), ' ', h.span.class('timeline-muted').children(String(annotations.length))),
    h.ol.class('timeline-annotation-list').attr('aria-live', 'polite').children(
      annotations.map((annotation) => {
        const status = annotationStatus(annotation)
        return h.li.key(annotation.id).class('timeline-annotation')
          .attr('data-resolved', annotation.reply !== null ? 'true' : 'false')
          .children(
            targetTitle === undefined ? null : h.p.class('timeline-annotation-target').children(targetTitle(annotation.target)),
            h.div.class('timeline-annotation-heading').children(
              h.strong.children(t(annotation.control === undefined ? 'annotationUser' : 'controlRequest')),
              h.time.attr('datetime', new Date(annotation.createdAt).toISOString())
                .children(new Date(annotation.createdAt).toLocaleString(locale)),
              Tag(h, { tone: status.tone }).children(t(status.labelKey)),
            ),
            Markdown(h, { text: annotation.text, t }),
            annotation.reply === null ? null : h.div.class('timeline-annotation-reply').children(
              h.div.class('timeline-annotation-heading').children(
                h.strong.children(t('annotationAgent')),
                h.time.attr('datetime', new Date(annotation.reply.createdAt).toISOString())
                  .children(new Date(annotation.reply.createdAt).toLocaleString(locale)),
              ),
              Markdown(h, { text: annotation.reply.text, t }),
            ),
          )
      }),
    ),
  )
}

/** One read-only Session history shared by the main pages, newest first; collapsed content stays unmounted. */
export function DiscussionHistory<Msg>(h: Html.H<Msg>, { view, locale = 'en', open, onToggle, t }: {
  view: TimelineView
  locale?: string
  open: boolean
  onToggle: (open: boolean) => void
} & PropsLocale<'timeline'>) {
  if (view.annotations.length === 0) return null
  return h.details.class('timeline-discussion-history').attr('open', open ? '' : undefined)
    .on('toggle', (event) => {
      if (event.open !== open) onToggle(event.open)
      return undefined
    })
    .children(
      h.summary.children(
        t('discussionHistory'), ' ',
        h.span.class('timeline-tab-count').children(String(view.annotations.length)),
      ),
      !open ? null : Annotations(h, {
        locale,
        annotations: view.annotations.toReversed().sort((a, b) => b.createdAt - a.createdAt),
        targetTitle: (target) => {
          if (target.kind === 'report') {
            const report = view.reports.find(item => item.id === target.report)
            return report === undefined
              ? h.span.children(t('detailUnavailable'))
              : h.span.children(
                t('levelSummary', {
                  level: report.level + 1,
                  period: formatPeriod(savedPeriod(report) ?? report.end - report.start),
                }),
                `: ${new Date(report.start).toLocaleString(locale)} – ${new Date(report.end).toLocaleString(locale)}`,
              )
          }
          const tree = view.trees.find(item => item.id === target.tree)
          return h.span.children(target.kind === 'tree'
            ? `${t('tasks')}: ${tree?.title ?? t('detailUnavailable')}`
            : `${tree?.title ?? ''} · ${tree?.tasks.find(item => item.id === target.task)?.title ?? t('detailUnavailable')}`)
        },
        t,
      }),
    )
}

const FocusField = Mount.make('TimelineAnnotation.focus', { args: {} }, (node: HTMLElement) =>
  Effect.sync(() => { node.focus({ preventScroll: true }) }).pipe(Effect.as(Component.noop)))

const EditorMessage = UiSchema.TaggedEnum({ Submit: {}, Done: {} })

const RunSave = Command.make('TimelineAnnotation.save', {
  args: {
    id: Schema.String,
    target: componentProps<AnnotationTarget>(),
    text: Schema.String,
    save: componentProps<(request: AnnotationRequest) => Promise<{ notified: boolean }>>(),
    update: componentProps<(patch: Partial<typeof emptyDraft>) => void>(),
  },
}, ({ id, target, text, save, update }) => Effect.promise(async (): Promise<typeof EditorMessage.Type> => {
  try {
    const result = await save({ id, target, text })
    update({ ...emptyDraft, messageKey: result.notified ? 'annotationSaved' : 'annotationNotifyFailed' })
  } catch {
    update({ busy: false, messageKey: 'annotationSaveFailed' })
  }
  return EditorMessage.Done()
}))

/** Props of the annotation draft editor. */
export interface AnnotationEditorProps {
  readonly target: AnnotationTarget
  readonly draft: AnnotationDraftControl['draft']
  readonly update: AnnotationDraftControl['update']
  readonly save: (request: AnnotationRequest) => Promise<{ notified: boolean }>
  readonly t: PropsLocale<'timeline'>['t']
}

/** Edit a discussion draft and retain the same identity across failed saves. */
export const AnnotationEditor = Html.component({
  name: 'TimelineAnnotationEditor',
  props: componentProps<AnnotationEditorProps>(),
  model: Schema.Struct({ sending: Schema.Boolean }),
  message: EditorMessage,
}).make({
  init: () => ({ sending: false }),
  update: ($, message) => {
    if (message._tag === 'Done') return { sending: false }
    const draft = $.props.draft
    if ($.model.sending || draft.busy || draft.text.trim() === '') return $.model
    const identity = draft.id ?? newId('note')
    $.props.update({ id: identity, busy: true, messageKey: null })
    return $.set({ sending: true }).run(RunSave.make({
      id: identity,
      target: $.props.target,
      text: draft.text.trim(),
      save: $.props.save,
      update: $.props.update,
    }))
  },
  view: (h) => {
    const { draft: { open, text, busy, messageKey }, update, t } = h.props
    return h.span.style({ display: 'contents' }).children(
      open && h.form.class('timeline-annotation-editor').attr('aria-busy', busy ? 'true' : 'false')
        .on('submit', () => EditorMessage.Submit(), { preventDefault: true })
        .children(
          h.label.attr('for', h.id('annotation-input')).children(t('addAnnotation')),
          h.textarea.attr('id', h.id('annotation-input')).attr('maxlength', '4000').attr('rows', '4')
            .attr('placeholder', t('annotationPlaceholder')).attr('disabled', busy ? 'true' : undefined)
            .prop('value', text).onMount(FocusField({}))
            .on('input', (event) => {
              update({ text: event.value, id: null, messageKey: null })
              return undefined
            }),
          h.div.children(
            h.span.class('timeline-annotation-count').children(`${text.length} / 4,000`),
            Button(h, { variant: 'outline' }).attr('type', 'button')
              .attr('disabled', busy ? 'true' : undefined)
              .on('click', () => { update(emptyDraft) }).children(t('cancelAnnotation')),
            Button(h, { variant: 'primary' }).attr('type', 'submit')
              .attr('disabled', busy || !text.trim() ? 'true' : undefined)
              .children(t('saveAnnotation')),
          ),
        ),
      messageKey !== null && h.p
        .class(messageKey === 'annotationSaveFailed' ? 'timeline-error' : 'timeline-muted')
        .attr('role', messageKey === 'annotationSaveFailed' ? 'alert' : 'status')
        .children(t(messageKey)),
    )
  },
})
