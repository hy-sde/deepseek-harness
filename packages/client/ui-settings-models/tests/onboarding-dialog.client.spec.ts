// @vitest-environment jsdom
/**
 * First-run DeepSeek prompt behavior over the shared Models join.
 *
 * The step mounts through the native renderer inside the application root, so
 * the facts these cases pin are the ones the product shows: the shared dialog,
 * the reused credential editor, the product beside it marked inert, and the
 * join writes the step asks for.
 */
import { waitFor } from '@testing-library/dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Schema from '@deepseek-ai/schemastery'
import type { SettingsNamespaceView } from '@deepseek-ai/dsh-api-remotes/client'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { mountComponent, RemoteError, settle } from '@deepseek-ai/dsh-client-test-runtime'
import type { ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { DeepSeekOnboardingDialog } from '../src/client/DeepSeekOnboardingDialog.ts'
import { SettingsDescribeMirror } from '@deepseek-ai/dsh-client-ui-settings/src/client/settings-mirror.ts'
import { ModelsSettingsStore } from '../src/client/store.ts'
import { createModelsOperations } from '../src/client/operations.ts'
import { en } from '../src/client/locales.ts'
import { settingsSchema } from './settings-schema.client.ts'

const t = (key: keyof typeof en): string => en[key]

const mounts: ComponentMount[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

/** Credentials answers over the Remote carrier, which has no envelope. */
function remoteOk<T>(value: T) {
  return { ok: true as const, value }
}
function remoteFail(message: string) {
  return { ok: false as const, error: new RemoteError('gateway/internal', message, {}) }
}

const DeepSeekConfig = Schema.object({
  apiKeyEnv: Schema.string().role('credential-ref'),
  baseURL: Schema.string().pattern(/^https:\/\//),
  reasoningEffort: Schema.union(['off', 'low', 'high', 'max']),
  defaultContextWindow: Schema.number().step(1).min(1),
  models: Schema.array(Schema.object({
    id: Schema.string().required(),
    name: Schema.string(),
    description: Schema.string(),
    contextWindow: Schema.number().step(1).min(1),
  })),
})

function deepSeekNamespace(apiKeyEnv: string | null): SettingsNamespaceView {
  const value = apiKeyEnv === null ? {} : { apiKeyEnv }
  return {
    ns: 'llm-deepseek',
    schema: JSON.parse(JSON.stringify(DeepSeekConfig.toJSON())) as JsonValue,
    value,
    base: value,
    user: {},
    autoGenerate: true, applies: 'live',
    secrets: [],
    revision: 0,
  }
}

interface HarnessOptions {
  provider?: boolean
  providerSettingsNs?: string
  providerActive?: boolean
  settingsNamespace?: boolean
  apiKeyEnv?: string | null
  configured?: () => boolean
  credential?: { source?: string; writable: boolean }
  describeFailure?: string
  settingsWritable?: boolean
  providersFailure?: string
  setFailure?: string
  automatic?: boolean
  explicit?: boolean
  /** Whether the step mounts inside an application root (the shell `#root`). */
  shellRoot?: boolean
}

/**
 * Mount the step inside an application root, beside the product it covers.
 * @param options - which parts of the joined face answer, and how.
 * @returns the mount and the scripted answers it recorded.
 */
async function harness(options: HarnessOptions = {}) {
  const appRoot = document.createElement('div')
  appRoot.id = 'root'
  const product = document.createElement('button')
  product.textContent = 'Composer'
  const mountPoint = document.createElement('div')
  appRoot.append(product, mountPoint)
  document.body.append(appRoot)
  if (options.shellRoot === false) {
    document.body.append(mountPoint)
    appRoot.remove()
  }

  let fileConfigured = false
  const configured = options.configured ?? (() => fileConfigured)
  const apiKeyEnv = options.apiKeyEnv === undefined ? 'DEEPSEEK_API_KEY' : options.apiKeyEnv
  const mutate = vi.fn(() => Promise.resolve(remoteOk(deepSeekNamespace(apiKeyEnv))))
  const set = vi.fn((_ref: string, _value: string) => {
    if (options.setFailure !== undefined) return Promise.resolve(remoteFail(options.setFailure))
    fileConfigured = true
    return Promise.resolve(remoteOk(undefined))
  })
  const face = {
    llm: {
      listProviders: () => {
        if (options.providersFailure !== undefined) return Promise.resolve(remoteFail(options.providersFailure))
        return Promise.resolve(remoteOk(
          options.provider === false || options.providerActive === false
            ? []
            : [{ id: 'deepseek-official', name: 'DeepSeek' }],
        ))
      },
      listConfigurableProviders: () => Promise.resolve(remoteOk(
        options.provider === false
          ? []
          : [{
            provider: 'deepseek-official',
            displayName: 'DeepSeek',
            settingsNs: options.providerSettingsNs ?? 'llm-deepseek',
            settingsPath: [],
          }],
      )),
      discoverModels: () => Promise.resolve(remoteOk([])),
    },
    settings: {
      describe: () => Promise.resolve(remoteOk({
        writable: options.settingsWritable ?? true,
        hasDocument: false,
        namespaces: options.settingsNamespace === false ? [] : [deepSeekNamespace(apiKeyEnv)],
      })),
      mutate,
    },
    credentials: {
      describe: () => {
        if (options.describeFailure !== undefined) return Promise.resolve(remoteFail(options.describeFailure))
        const source = configured() && options.credential?.source !== undefined
          ? { source: options.credential.source }
          : {}
        return Promise.resolve(remoteOk({
          DEEPSEEK_API_KEY: {
            configured: configured(),
            ...source,
            writable: options.credential?.writable ?? true,
          },
        }))
      },
      set,
    },
  }
  // The page plugin's context, scripted down to the namespaces the step reaches.
  const ctx = { remote: { ...face, session: {} } } as never
  const operations = createModelsOperations(ctx)
  const controller = new ModelsSettingsStore(ctx, settingsSchema, new SettingsDescribeMirror(ctx))
  const complete = vi.fn()
  const openSection = vi.fn()
  const automatic = createSnapshotStore(options.automatic ?? true)
  const track = vi.fn()
  const mount = await mountComponent(DeepSeekOnboardingDialog as never, {
    stepId: 'deepseek-official',
    ...options.explicit === true ? { explicit: true } : {},
    complete,
    openSection,
    controller,
    sources: { models: controller.store, automatic },
    operations,
    schema: settingsSchema,
    t,
    track,
  } as never, { container: mountPoint })
  await settle()
  mounts.push(mount)
  return {
    appRoot, product, mountPoint, container: mount.container,
    automatic, controller, complete, openSection, mutate, set, track,
    configure: () => { fileConfigured = true },
  }
}

function dialog(): HTMLElement | null {
  return document.querySelector('[role="dialog"]')
}

function labelled(label: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>('[aria-label]')]
    .find(node => node.getAttribute('aria-label') === label)
  if (found === undefined) throw new Error(`no control labelled "${label}"`)
  return found
}

function buttonByText(text: string): HTMLButtonElement {
  const found = [...document.querySelectorAll('button')].find(button => button.textContent?.trim() === text)
  if (found === undefined) throw new Error(`no button "${text}"`)
  return found
}

async function press(element: Element): Promise<void> {
  ;(element as HTMLElement).click()
  await settle()
}

describe('DeepSeekOnboardingDialog', () => {
  it('renders when the shell root is absent', async () => {
    await harness({ shellRoot: false })
    expect(document.getElementById('root')).toBeNull()
    expect(dialog()?.getAttribute('aria-label')).toBe(en.onboardingTitle)
  })

  it('loads a credential-only modal, inerts the product, and focuses the key', async () => {
    const h = await harness()
    expect(dialog()?.getAttribute('aria-label')).toBe(en.onboardingTitle)
    // The step renders inside the root, so the product beside it is what keeps the
    // pointer and the keyboard out; the dialog's own controls stay reachable.
    expect(h.product.hasAttribute('inert')).toBe(true)
    const key = labelled(en.keyInput)
    expect(key.closest('[inert]')).toBeNull()
    expect(document.body.textContent).toContain(en.onboardingDescription)
    await waitFor(() => { expect(document.activeElement).toBe(key) })
    // The credential-only editor hides the provider's own settings fold.
    expect(document.body.textContent).not.toContain(en.customized)
  })

  it('cannot be dismissed implicitly and restores the previous inert state', async () => {
    const h = await harness()
    const other = document.createElement('div')
    other.setAttribute('inert', '')
    h.appRoot.append(other)
    await settle()
    expect(dialog()).not.toBeNull()

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await settle()
    document.querySelector<HTMLElement>('[class*="mask"]')!.click()
    await settle()
    expect(dialog()).not.toBeNull()
    expect(h.complete).not.toHaveBeenCalled()

    for (const mount of mounts.splice(0)) await mount.dispose()
    // A sibling that already carried inert belongs to its owner, which keeps it.
    expect(other.hasAttribute('inert')).toBe(true)
    expect(h.product.hasAttribute('inert')).toBe(false)
  })

  it('requires a non-blank key before Save and continue is available', async () => {
    const h = await harness()
    const save = buttonByText(en.onboardingSave)
    expect(save.disabled).toBe(true)
    const key = labelled(en.keyInput) as HTMLInputElement
    key.value = '   '
    key.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    expect(buttonByText(en.onboardingSave).disabled).toBe(true)
    expect(document.body.textContent).toContain(en.keyRequired)
    expect(h.set).not.toHaveBeenCalled()
  })

  it('keeps the modal open and reports a refused credential write', async () => {
    const h = await harness({ setFailure: 'credential was rejected' })
    const key = labelled(en.keyInput) as HTMLInputElement
    key.value = 'sk-live'
    key.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    await press(buttonByText(en.onboardingSave))
    await waitFor(() => { expect(document.body.textContent).toContain('credential was rejected') })
    expect(dialog()).not.toBeNull()
    expect(buttonByText(en.onboardingSave).disabled).toBe(false)
    expect(h.complete).not.toHaveBeenCalled()
    expect(h.mutate).not.toHaveBeenCalled()
  })

  it('allows configure-later dismissal without opening settings', async () => {
    const h = await harness()
    await press(buttonByText(en.onboardingLater))
    expect(h.complete).toHaveBeenCalledOnce()
    expect(h.openSection).not.toHaveBeenCalled()
    expect(h.set).not.toHaveBeenCalled()
    expect(h.mutate).not.toHaveBeenCalled()
  })

  it('does not block the product when DeepSeek setup is unavailable', async () => {
    for (const options of [
      { describeFailure: 'credentials service is absent' },
      { credential: { writable: false } },
      { settingsWritable: false },
      { providersFailure: 'the provider directory is unavailable' },
      { providerActive: false },
      { settingsNamespace: false },
      { apiKeyEnv: null },
    ] satisfies HarnessOptions[]) {
      const h = await harness(options)
      await h.controller.load()
      await settle()
      expect(dialog()).toBeNull()
      await waitFor(() => { expect(h.complete).toHaveBeenCalledOnce() })
      expect(h.openSection).not.toHaveBeenCalled()
    }
  })

  it('skips an absent adapter and an already-configured environment credential', async () => {
    for (const options of [
      { provider: false },
      { providerSettingsNs: '' },
      { configured: () => true, credential: { source: 'env', writable: false } },
    ] satisfies HarnessOptions[]) {
      const h = await harness(options)
      await h.controller.load()
      await settle()
      expect(dialog()).toBeNull()
      await waitFor(() => { expect(h.complete).toHaveBeenCalledOnce() })
    }
  })

  it('closes when an external credential invalidation refreshes the shared join', async () => {
    const h = await harness()
    expect(dialog()).not.toBeNull()
    h.configure()
    await h.controller.load()
    await settle()
    await waitFor(() => { expect(dialog()).toBeNull() })
    expect(h.complete).toHaveBeenCalledOnce()
  })

  it('explicit setup reuses the credential editor without a provider choice', async () => {
    const h = await harness({ configured: () => true, explicit: true })
    expect(dialog()).not.toBeNull()
    expect(labelled(en.keyInput)).toBeTruthy()
    expect(h.complete).not.toHaveBeenCalled()
  })

  it('keeps an open step after automatic onboarding turns off', async () => {
    const h = await harness()
    expect(dialog()).not.toBeNull()
    h.automatic.set(false)
    await settle()
    expect(dialog()).not.toBeNull()
    expect(h.complete).not.toHaveBeenCalled()
  })

  it('completes without loading when automatic onboarding is off at mount', async () => {
    const load = vi.spyOn(ModelsSettingsStore.prototype, 'load')
    const h = await harness({ automatic: false })
    expect(dialog()).toBeNull()
    expect(h.complete).toHaveBeenCalled()
    expect(load).not.toHaveBeenCalled()
  })

  it('keeps explicit API key setup available when automatic onboarding is disabled', async () => {
    const h = await harness({ automatic: false, explicit: true })
    expect(dialog()).not.toBeNull()
    expect(h.complete).not.toHaveBeenCalled()
  })
})
