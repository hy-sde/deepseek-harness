/** File association adapter for the shared file/directory opening control. */
import { Effect, Schema, Stream } from 'effect'
import { Subscription, UiAtom } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Atom } from 'effect/reactivity'
import { atomRead, propsFamily } from '@deepseek-ai/dsh-client-store'
import type { SessionWorkspacePathApplication } from '@deepseek-ai/dsh-api-session-controller/types'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps, HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-documentpreview/client'
import type { FileApplicationsKind, FileApplicationsResult } from './file-applications.ts'
import type { OpenInAppPathAction } from './open-path.ts'
import type { OpenInAppOutcome } from './outcome.ts'
import { OpenTargetButton, type OpenTargetReporter } from './OpenTargetButton.ts'

/** Desktop availability and the gesture carrier injected into both path controls. */
export interface OpenPathInjected extends OpenTargetReporter {
  sources: {
    openInAppDesktop: HostObservable<boolean | null>
  }
  keyedSources: {
    fileApplications: (target: string, kind?: string) => HostObservable<FileApplicationsResult>
  }
  loadDesktop: () => Promise<void>
  openPath: (path: string, action: OpenInAppPathAction, application?: string) => Promise<OpenInAppOutcome>
  refreshFileApplications: (target: string, kind: FileApplicationsKind) => void
}

/** Full props of the document-header contribution. */
export type OpenPathActionProps = ComposedProps<
  'sidebar.right.tab.document.actions', string, never, undefined, OpenPathInjected, never, 'open-in-app'
>

/** Full props of the unpreviewable empty-state contribution. */
export type OpenPathEmptyActionProps = ComposedProps<
  'sidebar.right.tab.document.unpreviewable', string, never, undefined, OpenPathInjected, never, 'open-in-app'
>

const EMPTY: FileApplicationsResult = { apps: [], loading: true, failed: false }
const DesktopRead = atomRead('open-in-app/desktop', (desktop: boolean | null) => desktop)

const AssociationRead = UiAtom.family(propsFamily((props: OpenPathActionProps | OpenPathEmptyActionProps) => Atom.readable((get) => {
  const desktop = get(props.sources.openInAppDesktop)
  if (desktop !== true) return { desktop, association: EMPTY }
  return { desktop, association: get(props.keyedSources.fileApplications(props.absolutePath, 'path')) ?? EMPTY }
})), { name: 'open-in-app/path-association' })

/**
 * Adapt the shared opening control to one verified file path.
 * @param h - the contributing component's HTML helper.
 * @param props - verified file path, desktop answer, association reads, and operations.
 * @param association - the current application answer.
 * @param empty - whether the unpreviewable state shows the larger labeled control.
 * @returns the control, or null without a desktop.
 */
function FileTarget<Msg>(
  h: Html.H<Msg>,
  props: OpenPathActionProps | OpenPathEmptyActionProps,
  association: FileApplicationsResult,
  empty: boolean,
) {
  const { absolutePath, openPath, report, refreshFileApplications, t } = props
  return OpenTargetButton(h, {
    key: absolutePath,
    props: {
      kind: 'file',
      applications: association.apps.map((app: SessionWorkspacePathApplication) => ({
        id: app.id, name: app.name, icon: app.icon,
      })),
      defaultId: association.apps.find(app => app.default)?.id,
      loading: association.loading,
      failed: association.failed,
      prominent: empty,
      t,
      refresh: () => { refreshFileApplications(absolutePath, 'path') },
      report,
      execute: operation => openPath(
        absolutePath,
        operation.kind === 'reveal' ? 'reveal' : 'open',
        operation.kind === 'application' ? operation.id : undefined,
      ),
    },
  })
}

/**
 * Render the file adapter in the document header.
 * @returns the shared split button.
 */
export const OpenPathAction = Html.component({
  name: 'OpenPathAction',
  props: componentProps<OpenPathActionProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: {
    desktop: { owner: DesktopRead, select: (_model, props) => props.sources.openInAppDesktop },
    association: { owner: AssociationRead, select: (_model, props) => props },
  },
}).make({
  init: () => null,
  update: $ => $.model,
  subscriptions: $ => [Subscription.make('open-in-app/load-desktop',
    Stream.fromEffect(Effect.tryPromise(() => $.props.loadDesktop()).pipe(Effect.ignore)).pipe(Stream.drain))],
  view: (h) => {
    const { desktop, association } = h.reads.association
    if (desktop !== true) return h.span.attr('hidden', '')
    return FileTarget(h, h.props, association, false)
  },
})

/**
 * Render the shared file opening menu with a larger labeled main button.
 * @returns the shared file opening action.
 */
export const OpenPathEmptyAction = Html.component({
  name: 'OpenPathEmptyAction',
  props: componentProps<OpenPathEmptyActionProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: {
    desktop: { owner: DesktopRead, select: (_model, props) => props.sources.openInAppDesktop },
    association: { owner: AssociationRead, select: (_model, props) => props },
  },
}).make({
  init: () => null,
  update: $ => $.model,
  subscriptions: $ => [Subscription.make('open-in-app/load-desktop',
    Stream.fromEffect(Effect.tryPromise(() => $.props.loadDesktop()).pipe(Effect.ignore)).pipe(Stream.drain))],
  view: (h) => {
    const { desktop, association } = h.reads.association
    if (desktop !== true) return h.span.attr('hidden', '')
    return FileTarget(h, h.props, association, true)
  },
})
