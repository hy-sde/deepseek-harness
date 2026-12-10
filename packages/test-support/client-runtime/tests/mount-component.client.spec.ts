// @vitest-environment jsdom
/** Component-level native fixtures: direct mounts, prop updates, messages, and source binding. */
import { describe, expect, it } from 'vitest'
import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import type { Atom } from 'effect/reactivity'
import { atomRead, createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-renderer/src/client/props.ts'
import { mountComponent, settle } from '../src/index.ts'

const Message = UiSchema.TaggedEnum({ Bump: {} })
const Never = UiSchema.TaggedEnum({})

/**
 * A mount that never settles: its body yields without end, so the synchronous
 * scheduler dispatches task after task and no timer can run between them.
 */
const Spin = Mount.make('TestRuntimeSpin', {}, () => Effect.forever(Effect.yieldNow))

const Spinning = Html.component({
  name: 'TestRuntimeSpinningMount',
  props: componentProps<{}>(),
  model: Schema.Null,
  message: Never,
}).make({
  init: () => null,
  update: () => null,
  view: h => h.div.onMount(Spin()).children('spinning'),
})

const Counter = Html.component({
  name: 'TestRuntimeCounter',
  props: componentProps<{ label: string }>(),
  model: Schema.Number,
  message: Message,
}).make({
  init: () => 0,
  update: { Bump: $ => $.model + 1 },
  view: (h, count) => h.button.on('click', Message.Bump()).children(`${h.props.label}:${count}`),
})

/**
 * A snapshot source shaped like the Chat node collections: a `read` member
 * beside `getSnapshot`/`subscribe`.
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

const FixedNameRead = atomRead('TestRuntimeFixedName', (value: { name: string }) => value.name)
const KeyedNameRead = atomRead('TestRuntimeKeyedName', (value: { name: string }) => value.name)

const SourceProbe = Html.component({
  name: 'TestRuntimeSourceProbe',
  props: componentProps<{
    sources: { theme: Atom.Atom<{ name: string }> }
    keyedSources: { turn: (key: string) => Atom.Atom<{ name: string }> }
  }>(),
  model: Schema.Null,
  message: Never,
  reads: {
    theme: { owner: FixedNameRead, select: (_model, props) => props.sources.theme },
    turn: { owner: KeyedNameRead, select: (_model, props) => props.keyedSources.turn('1') },
  },
}).make({
  init: () => null,
  update: () => null,
  view: h => h.span.children(`${h.reads.theme}/${h.reads.turn}`),
})

describe('mountComponent', () => {
  it('mounts, updates props, delivers messages, and unmounts', async () => {
    const mount = await mountComponent(Counter, { label: 'a' })
    try {
      const button = mount.container.querySelector('button')
      expect(button?.textContent).toBe('a:0')
      button!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await settle()
      expect(mount.container.textContent).toBe('a:1')
      expect(mount.model()).toBe(1)

      mount.setProps({ label: 'b' })
      await settle()
      expect(mount.container.textContent).toBe('b:1')

      mount.send(Message.Bump())
      await settle()
      expect(mount.container.textContent).toBe('b:2')
    } finally {
      await mount.dispose()
    }
    expect(document.body.contains(mount.container)).toBe(false)
  })

  it('binds observable source props to atoms and follows their updates', async () => {
    const ThemeRead = atomRead('TestRuntimeTheme', (theme: { name: string }) => theme.name)
    const Theme = Html.component({
      name: 'TestRuntimeThemeProbe',
      props: componentProps<{ sources: { theme: Atom.Atom<{ name: string }> } }>(),
      model: Schema.Null,
      message: Never,
      reads: { theme: { owner: ThemeRead, select: (_model, props) => props.sources.theme } },
    }).make({
      init: () => null,
      update: () => null,
      view: h => h.span.children(h.reads.theme),
    })
    const theme = createSnapshotStore({ name: 'dark' })
    const mount = await mountComponent(Theme, { sources: { theme } })
    try {
      expect(mount.container.textContent).toBe('dark')
      theme.set({ name: 'light' })
      await settle()
      expect(mount.container.textContent).toBe('light')
    } finally {
      await mount.dispose()
    }
  })

  it('binds fixed and keyed sources that carry a read member', async () => {
    let themeName = 'dark'
    let turnName = 'first'
    const theme = new ReadMemberSource(() => ({ name: themeName }))
    const turn = new ReadMemberSource(() => ({ name: turnName }))
    const mount = await mountComponent(SourceProbe, {
      sources: { theme },
      keyedSources: { turn: () => turn },
    })
    try {
      expect(mount.container.textContent).toBe('dark/first')
      themeName = 'light'
      theme.publish()
      turnName = 'second'
      turn.publish()
      await settle()
      expect(mount.container.textContent).toBe('light/second')
    } finally {
      await mount.dispose()
    }
  })

  it('fails a mount that never settles instead of hanging the worker', async () => {
    const mount = await mountComponent(Spinning, {})
    try {
      // A timer cannot run while the mount's chain spins: it fires only once the
      // budget stops the chain, which is what a hung spec never reached.
      await new Promise<void>((resolve) => { setTimeout(resolve, 0) })
      await expect(settle()).rejects.toThrow(
        /client-test-runtime: the TestRuntimeSpinningMount mount dispatched 10001 scheduler tasks without settling/,
      )
    } finally {
      await mount.dispose()
    }
  })
})
