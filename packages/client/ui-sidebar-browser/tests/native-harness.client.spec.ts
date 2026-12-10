// @vitest-environment jsdom
/** The native mount harness binds a source that carries its own read member, as the Chat node collections do. */
import { describe, expect, it } from 'vitest'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import type { Atom } from 'effect/reactivity'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { mountNative, settle } from './native-harness.ts'

/**
 * A snapshot source shaped like the Chat node collections: a private `read`
 * reader beside `getSnapshot`/`subscribe`.
 */
class ReadMemberSource<Value> {
  private readonly listeners = new Set<() => void>()

  constructor(private readonly read: () => Value) {}

  readonly getSnapshot = (): Value => this.read()

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  publish(): void {
    for (const listener of [...this.listeners]) listener()
  }
}

const FixedNameRead = atomRead('NativeHarnessFixedName', (value: { name: string }) => value.name)
const KeyedNameRead = atomRead('NativeHarnessKeyedName', (value: { name: string }) => value.name)

const SourceProbe = Html.component({
  name: 'NativeHarnessSourceProbe',
  props: componentProps<{
    sources: { tabInfo: Atom.Atom<{ name: string }> }
    keyedSources: { browserState: (key: string) => Atom.Atom<{ name: string }> }
  }>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: {
    tabInfo: { owner: FixedNameRead, select: (_model, props) => props.sources.tabInfo },
    browserState: { owner: KeyedNameRead, select: (_model, props) => props.keyedSources.browserState('1') },
  },
}).make({
  init: () => null,
  update: () => null,
  view: h => h.span.children(`${h.reads.tabInfo}/${h.reads.browserState}`),
})

describe('mountNative', () => {
  it('binds fixed and keyed sources that carry their own read member', async () => {
    let tabTitle = 'Browser'
    let stateName = 'idle'
    const tabInfo = new ReadMemberSource(() => ({ name: tabTitle }))
    const browserState = new ReadMemberSource(() => ({ name: stateName }))
    const mount = await mountNative(SourceProbe as never, {
      sources: { tabInfo },
      keyedSources: { browserState: () => browserState },
    })
    try {
      expect(mount.container.textContent).toBe('Browser/idle')
      tabTitle = 'Docs'
      tabInfo.publish()
      stateName = 'loading'
      browserState.publish()
      await settle()
      expect(mount.container.textContent).toBe('Docs/loading')
    } finally {
      await mount.dispose()
    }
  })
})
