/**
 * The browse picking occupant (package-internal; the `./client` surface
 * exposes only the Loader exports). Same-package tests exercise it directly
 * through this module.
 */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { DirectoryListing } from '@deepseek-ai/dsh-api-remotes/client'
import type { Translate } from '@deepseek-ai/dsh-client-locale/client'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
// Type-only: the owner contract of the directory-flow holes.
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import { DirectoryBrowser } from './DirectoryBrowser.ts'

/** Injected face: the browse wire calls and copy the dialog drives (bound in apply's closure). */
export interface BrowseFlowInjected {
  /** List one directory level (absent path = the Host home directory); the signal aborts a superseded scan. */
  listDirectory: (path?: string, signal?: AbortSignal) => Promise<DirectoryListing>
  /** Create one child directory under an existing parent. */
  createDirectory: (path: string, name: string) => Promise<string>
  /** Localized dialog copy (this package's namespace). */
  t: Translate
}

/**
 * Flow occupant: adapts the hole's owner conversation onto the browser
 * dialog — a confirmed directory is the picked path, dismissal is the
 * cancellation. Browse failures (unreadable targets, create conflicts) stay
 * inside the dialog's own alert surfaces, so the owner's `onError` arm is
 * never driven by this occupant.
 */
export const BrowseDirectoryFlow = Html.component({
  name: 'BrowseDirectoryFlow',
  props: componentProps<ComposedProps<
    'conversation.hero.workspace.directoryFlow', string, never, undefined, BrowseFlowInjected
  >>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    return DirectoryBrowser(h, {
      props: {
        open: props.open,
        busy: props.busy,
        listDirectory: props.listDirectory,
        createDirectory: props.createDirectory,
        t: props.t,
        onOpen: props.onPicked,
        onClose: props.onCancel,
      },
    })
  },
})
