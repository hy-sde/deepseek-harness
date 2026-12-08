/** A bundle's long description on its page: the Markdown document the Host reads for it. */
import { Schema } from 'effect'
import { Effect, Stream } from 'effect'
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
  DetailDocument, detailDocumentLabels, detailDocumentState,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { MarkdownPathImages } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { bundleDetailKey, type BundleDetailFailure, type BundleDetailsState } from './detail-store.ts'

type Translate = PropsLocale<'pluginManager'>['t']

const FAILURE_KEYS = {
  'too-large': 'detailTooLarge',
  'network': 'detailNetwork',
  'denied': 'detailFailed',
  'git-unavailable': 'detailFailed',
  'invalid': 'detailInvalid',
  'other': 'detailFailed',
} as const satisfies Record<BundleDetailFailure, string>

/** What the section reads and calls; the page passes them from its injected face. */
export interface BundleDetailSectionProps {
  readonly name: string
  readonly version: string | undefined
  readonly fromNpm: boolean
  readonly language: string
  readonly details: BundleDetailsState
  readonly t: Translate
  readonly load: (name: string, version: string | undefined, language: string, fromNpm: boolean) => void
  readonly retry: (name: string, version: string | undefined, language: string, fromNpm: boolean) => void
  readonly image: (name: string, document: string, destination: string, fromNpm: boolean) => string | undefined
}

const Load = Mount.makeStream('BundleDetailSection.load', {
  args: Schema.Struct({
    key: Schema.String,
    name: Schema.String,
    version: Schema.Union([Schema.String, Schema.Undefined]),
    language: Schema.String,
    fromNpm: Schema.Boolean,
    load: Schema.declare<BundleDetailSectionProps['load']>(
      (value): value is BundleDetailSectionProps['load'] => typeof value === 'function',
    ),
  }),
}, (_node, initial, changes) => Stream.callback<typeof Component.noop>(() => Effect.scoped(Effect.gen(function*() {
  let current = initial
  const read = (): void => { current.load(current.name, current.version, current.language, current.fromNpm) }
  yield* Effect.sync(read)
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    const changed = next.key !== current.key
    current = next
    if (changed) read()
  }))
}))))

/**
 * Read and render a bundle's detail document in the active language.
 * @param h - the owning view helper.
 * @param props - the bundle, the language, the reads, and the page's callbacks.
 * @returns the section, or null when the bundle has no document.
 */
export function BundleDetailSection<Msg>(h: Html.H<Msg>, props: BundleDetailSectionProps ) {
  const { name, version, fromNpm, language, details, t, load, retry, image } = props
  const key = bundleDetailKey(name, version, language)
  const state = details[key]
  const labels = detailDocumentLabels({
    title: t('detailTitle'),
    loading: t('detailLoading'),
    retry: t('retry'),
    copy: t('copy'),
    copied: t('copied'),
    codeBlock: t('codeBlock.title'),
    wrap: t('codeBlock.wrap'),
    unwrap: t('codeBlock.unwrap'),
    footnotes: t('detailFootnotes'),
  })
  const detail = state?.status === 'ready' ? state.detail : undefined
  const document = detail?.status === 'found' ? detail.path : undefined
  const images: MarkdownPathImages | undefined = document === undefined
    ? undefined
    : { resolve: value => image(name, document, value, fromNpm) }
  const shown = detailDocumentState(state?.status === 'error'
    ? { status: 'error', message: t(FAILURE_KEYS[state.failure]) }
    : state === undefined || state.status === 'loading'
      ? state
      : { status: 'ready', markdown: detail?.status === 'found' ? detail.markdown : undefined })
  // DetailDocument's exported requirement is `any` because its Markdown mount
  // carries the renderer-owned Scope/AtomRegistry; this section contributes no
  // Command of its own, so its parent sees the section as requirement-free.
  return h.div.onMount(Load({ key, name, version, language, fromNpm, load })).children(
    DetailDocument(h, {
      props: {
        state: shown,
        labels,
        ...(images === undefined ? {} : { images }),
        onRetry: () => { retry(name, version, language, fromNpm) },
      },
    }),
  ) as never
}
