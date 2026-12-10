// @vitest-environment jsdom
/** Direct component fixture for the tree's framework seats; integration specs use the real renderer. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { FactoryComponentPropsOf, FactoryLocalComponent } from '@deepseek-ai/dsh-client-ui-slots'
import { FileTree } from '../src/client/FileTree.ts'
import type { FileTreeInput } from '../src/client/FileTree.ts'
import { en } from '../src/client/locales.ts'

export type Accessory = FactoryLocalComponent<'sidebar.files.tree', 'accessory'>

const defaultTranslate = makeTranslate(en)

/** The tree's input plus the local Component a spec selects and the copy it draws. */
export interface TreeFixtureProps extends FileTreeInput {
  readonly accessory?: Accessory | undefined
  readonly t?: typeof defaultTranslate | undefined
}

/**
 * The tree over an input a spec owns, with the local-renderer seat a spec
 * mounts it directly: `factorySlot` binds the chosen accessory, and the frame
 * seats those local Components cannot read throw when called.
 */
export const TreeFixture = Html.component({
  name: '@dsh/test/files-tree-fixture',
  props: componentProps<TreeFixtureProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { accessory, t = defaultTranslate, ...input } = h.props
    const factorySlot = ((ih, name, fallback, slotProps) => {
      const Selected = name === 'accessory' ? accessory ?? fallback : fallback
      return (Selected as never as (h: unknown, options: { props: object }) => unknown)(
        ih,
        { props: { ...slotProps, t } },
      )
    }) as FactoryComponentPropsOf<'sidebar.files.tree'>['factorySlot']
    return FileTree(h, { props: { ...input, t, factorySlot } as never })
  },
})
