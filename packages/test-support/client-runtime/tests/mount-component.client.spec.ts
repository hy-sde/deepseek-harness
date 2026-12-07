// @vitest-environment jsdom
/** Component-level native fixtures: direct mounts, prop updates, messages, and source binding. */
import { describe, expect, it } from 'vitest'
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import type { Atom } from 'effect/reactivity'
import { atomRead, createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-renderer/src/client/props.ts'
import { mountComponent, settle } from '../src/index.ts'

const Message = UiSchema.TaggedEnum({ Bump: {} })
const Never = UiSchema.TaggedEnum({})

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
})
