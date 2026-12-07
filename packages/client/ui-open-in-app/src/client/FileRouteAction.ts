import { propsFamily } from '@deepseek-ai/dsh-client-store'
/** Adapt authorized delivery and changed-file routes to the shared opening control. */
import { Schema } from 'effect'
import { UiAtom } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Atom } from 'effect/reactivity'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps, HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-deliverables/client'
import type { FileApplicationsKind, FileApplicationsResult } from './file-applications.ts'
import { OpenTargetButton, type OpenTargetReporter } from './OpenTargetButton.ts'

/** Route reader retained for one authorized delivery or changed-file surface. */
export interface FileRouteInjected extends OpenTargetReporter {
  keyedSources: {
    fileApplications: (target: string, kind?: string) => HostObservable<FileApplicationsResult>
  }
  refreshFileApplications: (target: string, kind: FileApplicationsKind) => void
}

/** Owner data and the shared association capability of one route contribution. */
export type FileRouteActionProps = ComposedProps<
  'deliverables.file.actions', string, never, undefined, FileRouteInjected, never, 'open-in-app'
>

const EMPTY: FileApplicationsResult = { apps: [], loading: true, failed: false }

const RouteRead = UiAtom.family(propsFamily((props: FileRouteActionProps) => Atom.readable(get => (
  props.available
    ? get(props.keyedSources.fileApplications(props.actionUrl, 'route')) ?? EMPTY
    : EMPTY
))), { name: 'open-in-app/route-association' })

/**
 * Render file actions without bypassing the owning Session's authorization route.
 * @returns the shared compact control, or null without an available route.
 */
export const FileRouteAction = Html.component({
  name: 'FileRouteAction',
  props: componentProps<FileRouteActionProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { association: { owner: RouteRead, select: (_model, props) => props } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { available, pending, onAction, report, refreshFileApplications, t, actionUrl } = h.props
    if (!available) return h.span.attr('hidden', '')
    const association = h.reads.association
    return OpenTargetButton(h, {
      key: actionUrl,
      props: {
        kind: 'file',
        applications: association.apps.map(app => ({ id: app.id, name: app.name, icon: app.icon })),
        defaultId: association.apps.find(app => app.default)?.id,
        failed: association.failed,
        loading: association.loading,
        busy: pending,
        t,
        refresh: () => { refreshFileApplications(actionUrl, 'route') },
        report,
        execute: operation => onAction(
          operation.kind === 'reveal' ? 'reveal' : 'open',
          operation.kind === 'application' ? operation.id : undefined,
        ),
      },
    })
  },
})
