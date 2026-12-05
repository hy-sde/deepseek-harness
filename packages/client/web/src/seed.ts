/**
 * Platform-singleton module-table. These are the ONLY entities the shell
 * shares into the frozen module table — fetch bundles resolve their externals
 * against exactly this set through the loader's require. Keys come from the
 * platform constant module ({@link ./platform.ts}, the single source
 * of truth with the tsdown client externals); values stay shell-static
 * imports so every bundle sees the same instance.
 */
import * as React from 'react'
import * as ReactJSXRuntime from 'react/jsx-runtime'
import * as ReactJSXDevRuntime from 'react/jsx-dev-runtime'
import * as ReactDOM from 'react-dom'
import * as ReactDOMClient from 'react-dom/client'
import * as ReactVirtual from '@tanstack/react-virtual'
import * as Cordis from '@deepseek-ai/cordis'
import * as Zod from '@deepseek-ai/zod'
import * as EffectLib from 'effect'
import * as EffectUi from '@effect/ui'
import * as EffectUiHtml from '@effect/ui/html'
import * as ClientStore from '@deepseek-ai/dsh-client-store'
import * as UiSlots from '@deepseek-ai/dsh-client-ui-slots'
import * as UiPrimitives from '@deepseek-ai/dsh-client-ui-primitives'
import * as UiDockkit from '@deepseek-ai/dsh-client-ui-dockkit'
import type { DshClientModuleManifest } from '@deepseek-ai/dsh-package-manifest'
import { STATIC_MODULE_MANIFEST_EXPORT, type PlatformModule } from './platform.ts'
import type { ClientModuleCreateOptions } from '@deepseek-ai/dsh-client-modules/client'

/** Wrap a third-party namespace behind one lazy factory registration. */
function platform(id: string, exports: Record<string, unknown>): DshClientModuleManifest {
  return { id, factory: () => exports }
}

/** Read the manifest a `staticLinked` library exports beside its ordinary exports. */
function compiledModule(id: string, namespace: object): DshClientModuleManifest {
  const manifest: unknown = Reflect.get(namespace, STATIC_MODULE_MANIFEST_EXPORT)
  if (typeof manifest !== 'object' || manifest === null
    || !('id' in manifest) || manifest.id !== id
    || !('factory' in manifest) || typeof manifest.factory !== 'function'
    || ('meta' in manifest && manifest.meta !== undefined && typeof manifest.meta !== 'function')) {
    throw new Error(`web boot: ${id} must be built with staticLinked before shell assembly`)
  }
  return manifest as DshClientModuleManifest
}

/**
 * Build the static registrations handed to the module loader at boot. Owned `staticLinked` libraries register
 * through their exported manifest, carrying the deferred stylesheet metadata; third-party identities register
 * their namespace behind a lazy factory.
 * @returns one registration per platform module; factories and metadata are not evaluated here.
 */
export function getStaticModules(): ClientModuleCreateOptions['staticModules'] {
  // The satisfies pin is the projection contract: a word added to
  // PLATFORM_MODULES without a static import here (or vice versa) fails to
  // compile instead of drifting into a runtime require miss.
  return Object.values({
    'react': platform('react', React),
    'react/jsx-runtime': platform('react/jsx-runtime', ReactJSXRuntime),
    'react/jsx-dev-runtime': platform('react/jsx-dev-runtime', ReactJSXDevRuntime),
    'react-dom': platform('react-dom', ReactDOM),
    'react-dom/client': platform('react-dom/client', ReactDOMClient),
    '@tanstack/react-virtual': platform('@tanstack/react-virtual', ReactVirtual),
    '@deepseek-ai/cordis': platform('@deepseek-ai/cordis', Cordis),
    '@deepseek-ai/zod': platform('@deepseek-ai/zod', Zod),
    'effect': platform('effect', EffectLib),
    '@effect/ui': platform('@effect/ui', EffectUi),
    '@effect/ui/html': platform('@effect/ui/html', EffectUiHtml),
    '@deepseek-ai/dsh-client-store': compiledModule('@deepseek-ai/dsh-client-store', ClientStore),
    '@deepseek-ai/dsh-client-ui-slots': compiledModule('@deepseek-ai/dsh-client-ui-slots', UiSlots),
    '@deepseek-ai/dsh-client-ui-primitives': compiledModule('@deepseek-ai/dsh-client-ui-primitives', UiPrimitives),
    '@deepseek-ai/dsh-client-ui-dockkit': compiledModule('@deepseek-ai/dsh-client-ui-dockkit', UiDockkit),
  } satisfies Record<PlatformModule, DshClientModuleManifest>)
}
