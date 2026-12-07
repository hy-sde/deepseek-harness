import { propsFamily } from '@deepseek-ai/dsh-client-store'
/** Directory adapter for the shared opening control. */
import { Schema } from 'effect'
import { UiAtom } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Atom } from 'effect/reactivity'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { ShortcutCatalogEntry } from '@deepseek-ai/dsh-client-shortcuts/client'
import type { OpenInAppLaunchState } from './controller.ts'
import type { OpenInAppOutcome } from './outcome.ts'
import { APP_LABEL_KEY } from './applications.ts'
import type { OpenTargetReporter } from './OpenTargetButton.ts'
import { OpenTargetButton } from './OpenTargetButton.ts'

/** Directory operations and state shared with Session application submenus. */
export interface OpenInAppActionInjected extends OpenTargetReporter {
  sources: {
    openInAppApps: ObservableSnapshot<readonly string[] | null>
    openInAppChoice: ObservableSnapshot<string>
    openInAppLaunch: ObservableSnapshot<OpenInAppLaunchState>
    shortcuts: ObservableSnapshot<readonly ShortcutCatalogEntry[]>
  }
  launch: (appId: string, path: string) => Promise<OpenInAppOutcome>
  choose: (appId: string) => void
  iconUrl: (appId: string) => string
}

/** Directory path, installed applications, and launch operations for the split button. */
export type OpenInAppActionProps = ComposedProps<
  'sidebar.right.tab.files.actions', string, never, undefined, OpenInAppActionInjected, never, 'open-in-app'
>

interface DirectoryState {
  readonly available: readonly string[] | null
  readonly choice: string
  readonly operation: OpenInAppLaunchState
  readonly shortcut: ShortcutCatalogEntry | undefined
}

const DirectoryRead = UiAtom.family(propsFamily((props: OpenInAppActionProps) => Atom.readable(get => ({
  available: get(props.sources.openInAppApps),
  choice: get(props.sources.openInAppChoice),
  operation: get(props.sources.openInAppLaunch),
  shortcut: get(props.sources.shortcuts).find(row => row.id === 'workspace.openLocal'),
}) satisfies DirectoryState)), { name: 'open-in-app/directory' })

/**
 * Adapt the installed directory catalog to the shared opening control.
 * @returns the shared control, or null without an eligible application.
 */
export const OpenInAppAction = Html.component({
  name: 'OpenInAppAction',
  props: componentProps<OpenInAppActionProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { directory: { owner: DirectoryRead, select: (_model, props) => props } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { absolutePath, choose, iconUrl, launch, report, t } = h.props
    const state = h.reads.directory
    const apps = (state.available ?? []).flatMap((id) => {
      const key = APP_LABEL_KEY[id]
      return key === undefined ? [] : [{ id, name: t(key), icon: iconUrl(id) }]
    })
    const preferred = apps.find(app => app.id === state.choice) ?? apps[0]
    if (preferred === undefined) return h.span.attr('hidden', '')
    return OpenTargetButton(h, {
      key: absolutePath,
      props: {
        kind: 'directory',
        applications: apps,
        defaultId: preferred.id,
        failed: false,
        busy: state.operation.phase === 'busy',
        shortcut: state.shortcut,
        report,
        t,
        execute: async (operation) => {
          const id = operation.kind === 'application' ? operation.id : preferred.id
          const outcome = await launch(id, absolutePath)
          if (outcome.kind === 'opened' && operation.kind === 'application') choose(id)
          return outcome
        },
      },
    })
  },
})
