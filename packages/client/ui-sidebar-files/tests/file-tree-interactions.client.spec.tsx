// @vitest-environment jsdom
/** Interactive accessories stay outside the primary action and its disabled scope. */
import { afterEach, expect, it, vi } from 'vitest'
import { fireEvent } from '@testing-library/dom'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { FactoryLocalComponentPropsOf } from '@deepseek-ai/dsh-client-ui-slots'
import { cleanupMounts, renderNative } from './native-view.client.ts'
import { TreeFixture as FileTree } from './tree-fixture.client.tsx'
import type { TreeFixtureProps } from './tree-fixture.client.tsx'
import type { TreeEntry, TreeEntryKind } from '../src/client/FileTree.ts'

afterEach(() => cleanupMounts())

type TestInput = TreeFixtureProps

const actions = new Map<string, () => void>()
afterEach(() => { actions.clear() })

/** A local accessory Component drawing its own button, which the caller records. */
const ActionAccessory = Html.component({
  name: '@dsh/test/files-tree-action-accessory',
  props: componentProps<FactoryLocalComponentPropsOf<'sidebar.files.tree', 'accessory'>>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.button
    .attr('type', 'button')
    .on('click', () => { actions.get(h.props.entry.path)?.(); return undefined })
    .children('Action'),
})

const file: TreeEntry = { path: 'pr/src/a', name: 'First.txt', meta: { kind: 'file', size: 1 } }

async function draw(overrides: Partial<TestInput> = {}) {
  const onOpen = vi.fn<TestInput['onOpen']>()
  const props: TestInput = { root: 'pr', entries: [file], expanded: ['pr/src'], onOpen, onToggle: vi.fn(), ...overrides }
  const view = await renderNative(FileTree, props)
  return { view, onOpen }
}

it.each<TreeEntryKind>(['file', 'directory', 'other'])('keeps a %s accessory button outside the primary action and its disabled scope', async (kind) => {
  const accessory = vi.fn()
  const onToggle = vi.fn()
  const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const entry = { ...file, meta: { kind } }
    actions.set(entry.path, accessory)
    const onOpen = vi.fn()
    const view = await renderNative(FileTree, { root: 'pr/src', entries: [entry], expanded: [], onOpen, onToggle,
      accessory: ActionAccessory })
    const action = view.getByRole('button', { name: 'Action' })
    fireEvent.click(action)
    expect(accessory).toHaveBeenCalledTimes(1)
    expect(onOpen).not.toHaveBeenCalled()
    expect(onToggle).not.toHaveBeenCalled()
    expect(view.container.querySelector('button button')).toBeNull()
    expect(action.closest('[aria-disabled="true"]')).toBeNull()
    expect(diagnostic).not.toHaveBeenCalled()
    if (kind !== 'other') {
      fireEvent.click(view.getByRole('button', { name: file.name }))
      if (kind === 'file') expect(onOpen).toHaveBeenCalledWith(entry)
      else expect(onToggle).toHaveBeenCalledWith(entry, true)
    }
  } finally {
    diagnostic.mockRestore()
  }
})

it('leaves an accessory enabled when the caller refuses to open its file', async () => {
  const accessory = vi.fn()
  actions.set(file.path, accessory)
  const { view, onOpen } = await draw({ root: 'pr/src', canOpen: () => false, accessory: ActionAccessory })
  const action = view.getByRole('button', { name: 'Action' })
  expect(action.closest('[aria-disabled="true"]')).toBeNull()
  fireEvent.click(action)
  expect(accessory).toHaveBeenCalledTimes(1)
  expect(onOpen).not.toHaveBeenCalled()
})
