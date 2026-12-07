/** Load xterm only after a terminal body is mounted. */
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { TerminalBodyProps } from './terminal.ts'

const ChunkMessage = Schema.Struct({ _tag: Schema.Literal('Loaded'), component: Schema.Unknown })

/** Import the terminal chunk once and report the component. */
const LoadChunk = Mount.makeStream('TerminalLazyChunk', {},
  (_node: HTMLElement) => Stream.fromEffect(Effect.promise(async () => ({
    _tag: 'Loaded' as const,
    component: (await import('./terminal.ts')).TerminalBody as Component.Any,
  }))))

/** Defer the terminal body chunk until the first body mounts. */
export const LazyTerminalBody = Html.component({
  name: 'LazyTerminalBody',
  props: componentProps<TerminalBodyProps>(),
  model: componentProps<{ Loaded: Component.Any | undefined }>(),
  message: ChunkMessage,
}).make({
  init: () => ({ Loaded: undefined }),
  update: {
    Loaded: (_$, message) => ({ Loaded: message.component as Component.Any }),
  },
  view: (h, model) => model.Loaded === undefined
    ? h.span.style({ display: 'none' }).onMount(LoadChunk())
    : (model.Loaded)(h, { props: h.props }),
})
