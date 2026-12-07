import {
  createClientModuleSystem, type ClientModuleLoaderTarget,
} from '@deepseek-ai/dsh-client-modules/client'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { getStaticModules } from '../src/seed.ts'

// Source imports have no emitted static manifest; platform dependencies remain real.
vi.mock('@deepseek-ai/dsh-client-store', () => ({
  __$dsh_client_module_manifest: { id: '@deepseek-ai/dsh-client-store', factory: () => ({}) },
}))
vi.mock('@deepseek-ai/dsh-client-ui-slots', () => ({
  __$dsh_client_module_manifest: { id: '@deepseek-ai/dsh-client-ui-slots', factory: () => ({}) },
}))
vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  __$dsh_client_module_manifest: { id: '@deepseek-ai/dsh-client-ui-primitives', factory: () => ({}) },
}))
vi.mock('@deepseek-ai/dsh-client-ui-dockkit', () => ({
  __$dsh_client_module_manifest: { id: '@deepseek-ai/dsh-client-ui-dockkit', factory: () => ({}) },
}))

/** One module loader over the shell's own platform table. */
function loader() {
  const target: ClientModuleLoaderTarget = {
    mode: 'queue', pendingQueue: [], load: () => {},
    create: options => createClientModuleSystem(target, { id: 'bootstrap', exports: {} }, options),
  }
  const modules = target.create({
    boot: { rev: '1', entries: [], batches: [] },
    staticModules: getStaticModules(),
    loadBundle: async (url) => { throw new Error(`unexpected plugin transport: ${url}`) },
  })
  onTestFinished(() => modules.dispose())
  return { target, modules }
}

describe('shell platform modules', () => {
  it('shares the native UI platform with installed-style plugins', async () => {
    const { target, modules } = loader()
    target.load({
      id: 'native-plugin',
      factory: (require) => {
        const html = require('@effect/ui/html') as { Html?: { component?: unknown } }
        const reactivity = require('effect/reactivity') as { Atom?: { make?: unknown } }
        return {
          renders: typeof html.Html?.component === 'function',
          reactive: typeof reactivity.Atom?.make === 'function',
        }
      },
    })
    expect(await modules.import('native-plugin')).toEqual({ renders: true, reactive: true })
  })

  it('reports a React require as absent from the module table', async () => {
    const { target, modules } = loader()
    target.load({
      id: 'react-plugin',
      factory: require => ({ element: require('react') }),
    })
    await expect(modules.import('react-plugin')).rejects.toThrow('missed the module table')
  })
})
