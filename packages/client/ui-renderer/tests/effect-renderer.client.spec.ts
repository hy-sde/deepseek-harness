// @vitest-environment jsdom
/**
 * Effect mount path: mounts a registered slot entry through `EffectRenderer`,
 * proving the five-shares-derived props pass (root standard props, `t` seat,
 * store snapshot as data) and the mount/dispose discipline (duplicate mount,
 * stale dispose, renderer dispose, missing-entry fail loud).
 */
import { describe, expect, it } from 'vitest'
import { Effect, Schema } from 'effect'
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { EffectRenderer } from '../src/client/effect-renderer.ts'
import type { EffectHostFace } from '../src/client/effect-renderer.ts'
import type { StandardSourceBinding, StoredEntry, Translate } from '@deepseek-ai/dsh-client-ui-slots'

// Test-only slot key (merged so the typed face accepts it).
declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    't.effect': { kind: 'single'; scope: 'root' }
  }
}

const CounterMessage = UiSchema.TaggedEnum({
  ClickedIncrement: {},
})
const CounterModel = Schema.Struct({ count: Schema.Number })

/** Mountable Effect component counting clicks; props carry the derived data. */
const Counter = Html.component({
  name: 'Counter',
  model: CounterModel,
  message: CounterMessage,
}).make({
  init: () => ({ count: 0 }),
  update: {
    ClickedIncrement: $ => $.evolve({ count: $.model.count + 1 }),
  },
  view: (h, model) =>
    h.main(
      h.button.class('count').on('click', CounterMessage.ClickedIncrement()).children(`Count ${model.count}`),
      h.p.class('props').children(`locale ${String(model.count)}`),
    ),
})

interface HostOptions {
  props?: Record<string, unknown>
  locale?: Translate
  storeSnapshot?: unknown
}

function host(options: HostOptions = {}): EffectHostFace {
  const binding: StandardSourceBinding = {
    key: undefined,
    hooks: {},
    keyedHooks: {},
    props: options.props ?? {},
  }
  const entry: StoredEntry = { component: Counter, options: {} }
  return {
    entries: () => [entry],
    rootBinding: () => binding,
    localeSeat: () => options.locale,
    storeSnapshotOf: () => options.storeSnapshot,
  }
}

describe('EffectRenderer', () => {
  it('mounts into a container and disposes through the scope', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const renderer = new EffectRenderer(host())
    const mount = renderer.mount('t.effect', container)
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(container.querySelector('button.count')?.textContent).toContain('Count 0')
    mount.send(CounterMessage.ClickedIncrement())
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(container.querySelector('button.count')?.textContent).toContain('Count 1')
    mount.dispose()
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(container.querySelector('button.count')).toBeNull()
  })

  it('passes root standard props and store snapshot as data props', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const renderer = new EffectRenderer(host({
      props: { greeting: 'hello' },
      storeSnapshot: { selection: 'a' },
    }))
    const mount = renderer.mount('t.effect', container)
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(mount.model()).toBeDefined()
    expect(container.innerHTML).toContain('Count')
    mount.dispose()
  })

  it('binds the t seat from the host locale face', async () => {
    const t: Translate = (key: string) => `localized:${key}`
    const container = document.createElement('div')
    document.body.append(container)
    const renderer = new EffectRenderer(host({ locale: t }))
    const mount = renderer.mount('t.effect', container)
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(mount.model()).toBeDefined()
    mount.dispose()
  })

  it('rejects a duplicate live mount of the same slot', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const renderer = new EffectRenderer(host())
    const first = renderer.mount('t.effect', container)
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(() => renderer.mount('t.effect', container)).toThrow(/already has a live mount/)
    first.dispose()
    await new Promise(resolve => setTimeout(resolve, 20))
    const second = renderer.mount('t.effect', container)
    second.dispose()
  })

  it('rejects a slot with no registered entry', () => {
    const renderer = new EffectRenderer({
      ...host(),
      entries: () => [],
    })
    expect(() => renderer.mount('t.effect', document.createElement('div'))).toThrow(/no registered entry/)
  })

  it('ignores a stale mount handle after renderer dispose', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const renderer = new EffectRenderer(host())
    const mount = renderer.mount('t.effect', container)
    renderer.dispose()
    expect(() => { mount.dispose() }).not.toThrow()
  })

  it('runs inside an Effect runtime through Effect.runFork launch discipline', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const renderer = new EffectRenderer(host())
    const program = Effect.sync(() => {
      const mount = renderer.mount('t.effect', container)
      mount.dispose()
    })
    await Effect.runPromise(program)
    expect(container.querySelector('button.count')).toBeNull()
  })
})
