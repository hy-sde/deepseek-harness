/** Archive hover button and confirmation for stopping the Session's running work. */
import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { SessionActivity } from '@deepseek-ai/dsh-api-workspace-controller/client'
// Type-only: the family keys each provider merges; a key this program did not compile takes the generic line.
import type {} from '@deepseek-ai/dsh-agent/types'
import type {} from '@deepseek-ai/dsh-jobs/view'
import type {} from '@deepseek-ai/dsh-schedule/client'
import type {} from '@deepseek-ai/dsh-subagent/client'
import {
  Button, IconArchiveOutlineRegular, IconUnarchiveOutlineRegular, Modal, Tooltip, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {
  ArchiveSessionInjected, SessionArchiveConfirmInjected, SessionArchiveConfirmProps, SessionArchiveConfirmRequest,
  SessionRowActionProps,
} from '../contract/slots.ts'
import css from '../rows/Rows.module.css'
import browserCss from '../rows/WorkspaceBrowser.module.css'

const archivedRead = atomRead('SessionArchive.archived', (value: ReadonlySet<SessionId>) => value)
const archiveAllowedRead = atomRead('SessionArchive.archiveAllowed', (value: boolean) => value)
const unarchiveAllowedRead = atomRead('SessionArchive.unarchiveAllowed', (value: boolean) => value)
const requestRead = atomRead('SessionArchive.request', (value: SessionArchiveConfirmRequest | null) => value)

/**
 * Hover button (order 100): archive, or restore an archived row. Absent while the Session's access
 * snapshot excludes that toggle.
 * @returns the button, or nothing when the caller may not toggle this Session's archival.
 */
export const ArchiveSessionRowButton = Html.component({
  name: 'WorkspaceArchiveSessionButton',
  props: componentProps<SessionRowActionProps<ArchiveSessionInjected>>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: {
    archived: { owner: archivedRead, select: (_model, props) => props.sources.archived },
    archiveAllowed: {
      owner: archiveAllowedRead,
      select: (_model, props) => props.keyedSources.sessionAccess(props.sessionId, 'workspace/archiveSession'),
    },
    unarchiveAllowed: {
      owner: unarchiveAllowedRead,
      select: (_model, props) => props.keyedSources.sessionAccess(props.sessionId, 'workspace/unarchiveSession'),
    },
  },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { sessionId, archiveSession, unarchiveSession, t } = h.props
    const archived = h.reads.archived.has(sessionId)
    const allowed = archived ? h.reads.unarchiveAllowed : h.reads.archiveAllowed
    if (!allowed) return h.span.attr('hidden', '')
    const label = t(archived ? 'actions.unarchive' : 'actions.archive')
    return Tooltip(h, { key: 'tooltip-ArchiveSession-1',
      props: { label, side: 'bottom', align: 'end', delayMs: 500, portal: true },
      view: tip => h.span.style({ display: 'contents' }).children(
        tip.trigger(h.button
          .attr('type', 'button').class(css.iconButton)
          .attr('aria-label', t(archived ? 'menu.unarchiveSession' : 'menu.archiveSession'))
          .on('click', () => { (archived ? unarchiveSession : archiveSession)(sessionId); return undefined })
          .children(archived
            ? IconUnarchiveOutlineRegular(h, { props: { size: 14 } })
            : IconArchiveOutlineRegular(h, { props: { size: 14 } }))),
        tip.open ? tip.popup(h.span) : null,
      ),
    })
  },
})

/** Local in-flight and error state of one stop-and-archive request. */
interface ConfirmFormModel {
  readonly archiving: boolean
  readonly error: string | null
}

const Message = UiSchema.TaggedEnum({
  Confirm: {},
  Settled: {},
  Failed: { message: Schema.String },
  Close: {},
})

/** Fields one request's confirmation receives. */
interface ConfirmFormProps {
  readonly request: SessionArchiveConfirmRequest
  readonly stopAndArchiveSession: SessionArchiveConfirmInjected['stopAndArchiveSession']
  readonly onSettle: () => void
  readonly t: SessionArchiveConfirmProps['t']
}

const runAction = (name: string, run: () => void) =>
  Command.make(name, { args: {} }, () => Effect.as(Effect.sync(run), Component.noop)).make({})

const StopAndArchive = Command.make('SessionArchiveConfirm.stop', {
  args: {
    request: componentProps<SessionArchiveConfirmRequest>(),
    stopAndArchiveSession: componentProps<SessionArchiveConfirmInjected['stopAndArchiveSession']>(),
  },
}, ({ request, stopAndArchiveSession }) => Effect.match(Effect.tryPromise({ try: () => stopAndArchiveSession(request.sessionId),
  catch: error => error }), {
  onFailure: (error): typeof Message.Type => Message.Failed({ message: String(error instanceof Error ? error.message : error) }),
  onSuccess: () => Message.Settled(),
}))

const ArchiveConfirmForm = Html.component({
  name: 'SessionArchiveConfirmForm',
  props: componentProps<ConfirmFormProps>(),
  model: componentProps<ConfirmFormModel>(),
  message: Message,
}).make({
  init: (): ConfirmFormModel => ({ archiving: false, error: null }),
  update: ($, message) => {
    const model = $.model
    switch (message._tag) {
      case 'Confirm':
        if (model.archiving) return model
        return $.set({ ...model, archiving: true, error: null })
          .run(StopAndArchive.make({ request: $.props.request, stopAndArchiveSession: $.props.stopAndArchiveSession }))
      case 'Settled': return $.set({ ...model, archiving: false })
        .run(runAction('SessionArchiveConfirm.settle', $.props.onSettle))
      case 'Failed': return { ...model, archiving: false, error: message.message }
      case 'Close': return model.archiving ? model : $.set({ ...model, error: null })
        .run(runAction('SessionArchiveConfirm.close', $.props.onSettle))
    }
  },
  view: (h, model) => {
    const { request, t } = h.props
    return Modal(h, {
      props: {
        open: true, title: t('archive.confirm.title'), closeLabel: t('close'),
        description: t('archive.confirm.desc', { title: request.displayTitle }),
      },
      onEmit: { RequestedClose: () => Message.Close() },
      slots: {
        body: h.span.style({ display: 'contents' }).children(
          h.ul.class(browserCss.archiveActivity).attr('aria-label', t('archive.confirm.activity')).children(
            ...request.activity.map((entry, index) => h.li.key(`${entry.kind}-${String(index)}`).children(activityLine(entry, t))),
          ),
          model.archiving ? h.div.class(browserCss.deleteStatus).attr('role', 'status').children(t('archive.confirm.pending')) : null,
          model.error !== null ? h.div.class(browserCss.renameError).attr('role', 'alert').children(model.error) : null,
        ),
        footer: h.span.style({ display: 'contents' }).children(
          Button(h, { variant: 'outline' }).prop('disabled', model.archiving)
            .on('click', () => Message.Close()).children(t('cancel')),
          Button(h, { variant: 'outline', className: browserCss.deleteAction }).prop('disabled', model.archiving)
            .on('click', () => Message.Confirm()).children(t('archive.confirm.action')),
        ),
      },
    })
  },
})

/**
 * The `shell.overlay` entry: nothing while no confirmation is pending,
 * otherwise one dialog per request (keyed by the Session). Confirming asks
 * the Host to stop the listed work and archive; cancelling leaves the
 * Session running and visible.
 */
export const SessionArchiveConfirmDialog = Html.component({
  name: 'SessionArchiveConfirmDialog',
  props: componentProps<SessionArchiveConfirmProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { request: { owner: requestRead, select: (_model, props) => props.sources.archiveRequest } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const request = h.reads.request
    if (request === null) return h.span.attr('hidden', '')
    return ArchiveConfirmForm(h, {
      key: request.sessionId,
      props: {
        request,
        stopAndArchiveSession: h.props.stopAndArchiveSession,
        onSettle: h.props.settleSessionArchive,
        t: h.props.t,
      },
    })
  },
})

/**
 * One family's line: its count and the items' labels (ids when a family
 * carries no label). A family this dictionary does not know — a provider
 * merged into the kind map — falls through to the generic line.
 */
function activityLine(entry: SessionActivity, t: SessionArchiveConfirmProps['t']): string {
  const items = entry.items ?? []
  const n = items.length
  const names = items.map(item => item.label ?? item.id).join(t('archive.confirm.listSeparator'))
  const plural = n === 1 ? 'one' : 'other'
  switch (entry.kind) {
    case 'turn': return t('archive.confirm.turn')
    case 'subagent': return t(`archive.confirm.subagents.${plural}`, { n, names })
    case 'job': return t(`archive.confirm.jobs.${plural}`, { n, names })
    case 'schedule': return t(`archive.confirm.schedules.${plural}`, { n, names })
    default: return t(`archive.confirm.other.${plural}`, { kind: entry.kind, n })
  }
}
