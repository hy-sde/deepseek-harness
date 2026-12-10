/** Local doubles for engine and component specs. */
import type { RemoteFailure } from '@deepseek-ai/dsh-api-remotes/client'
import { RemoteError } from '@deepseek-ai/dsh-client-test-runtime'
import type { DocumentPreviewDefinition } from '@deepseek-ai/dsh-client-ui-sidebar-documentpreview/src/client/contract/document'

/** The wire failure a Remote call answers, so a scripted result is the one the Client face reads. */
export { RemoteError }

/**
 * A failure-shaped value for a code this spec states as plain text.
 * @param code - the failure code the double answers with.
 * @param message - its human diagnostic.
 * @param details - its structured payload.
 * @returns the failure the Remote result carries.
 */
export function remoteFailure(code: string, message = 'boom', details: Record<string, unknown> = {}): RemoteFailure {
  return new RemoteError(code as never, message, details as never)
}

/**
 * Build a dictionary translator that echoes missing keys.
 * @param dictionary - namespace dictionary.
 * @returns translate function for any key; a dictionary miss shows the key.
 */
export function makeTranslate<Key extends string>(dictionary: Partial<Record<Key, string>>) {
  return (key: string, params?: Record<string, unknown>): string => {
    const template = dictionary[key as Key] ?? key
    return params === undefined
      ? template
      : template.replace(/\{(\w+)\}/g, (hit: string, name: string) => String(params[name] ?? hit))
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
