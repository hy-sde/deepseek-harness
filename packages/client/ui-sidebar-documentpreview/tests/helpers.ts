/** Local doubles for engine and component specs, independent of the React test runtime. */
import type { RemoteFailure } from '@deepseek-ai/dsh-api-remotes/client'
import type { DocumentPreviewDefinition } from '@deepseek-ai/dsh-client-ui-sidebar-documentpreview/src/client/contract/document'

/** Serializable remote failure matching the wire error surface. */
export class RemoteError extends Error {
  readonly code: string
  readonly details: Record<string, unknown>
  readonly isDSHRemoteError = true as const

  constructor(code: string, message: string, details: Record<string, unknown> = {}) {
    super(message)
    this.name = 'RemoteError'
    this.code = code
    this.details = details
  }
}

/** A failure-shaped value for resource and Remote doubles. */
export function remoteFailure(code: string, message = 'boom', details: Record<string, unknown> = {}): RemoteFailure {
  return new RemoteError(code, message, details) as unknown as RemoteFailure
}

/**
 * Build a dictionary translator that echoes missing keys.
 * @param dictionary - namespace dictionary.
 * @returns translate function accepting the dictionary's keys.
 */
export function makeTranslate<Key extends string>(dictionary: Partial<Record<Key, string>>) {
  return (key: Key, params?: Record<string, unknown>): string => {
    const template = dictionary[key] ?? (key)
    return params === undefined
      ? template
      : template.replace(/\{(\w+)\}/g, (hit, name: string) => String(params[name] ?? hit))
  }
}

/** A Markdown source implementation used by document dispatch specs. */
export const codeBodyDefinition = (): DocumentPreviewDefinition => ({
  id: '@deepseek-ai/dsh-client-ui-sidebar-documentpreview/code',
  extensions: ['md'],
  priority: 'builtin',
  title: () => 'Code',
  loading: 'text-pages',
  wrap: true,
})
