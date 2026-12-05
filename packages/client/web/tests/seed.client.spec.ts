import * as React from 'react'
import * as ReactJSXRuntime from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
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

describe('shell platform modules', () => {
  it('renders an installed-style CommonJS plugin with the shell React dispatcher and JSX runtime', async () => {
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
    target.load({
      id: 'installed-plugin',
      factory: (require) => {
        const react = require('react') as typeof React
        const runtime = require('react/jsx-runtime') as typeof ReactJSXRuntime
        function PluginView(): React.ReactElement {
          const [label] = react.useState('Installed plugin')
          return runtime.jsx('span', { children: label })
        }
        return { element: runtime.jsx(PluginView, {}) }
      },
    })
    const plugin = await modules.import('installed-plugin') as { element: React.ReactElement }
    expect(renderToStaticMarkup(plugin.element)).toBe('<span>Installed plugin</span>')
  })
})
