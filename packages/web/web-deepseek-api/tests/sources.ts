/** Credential sources for provider tests that construct a provider or a request directly. */
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import type { DeepSeekWebAuthSource } from '../src/transport.ts'

/**
 * Construct an API-key source for one operation endpoint.
 * @param endpoint - Absolute URL the operation dispatches to.
 * @param key - API key; an empty string means none is configured.
 * @param reference - Credential reference named by the source.
 * @returns The API-key source.
 */
export function keyCandidate(endpoint: string, key: string, reference = 'TEST_KEY'): DeepSeekWebAuthSource {
  const ref = credentialRef(reference)
  return {
    kind: 'api-key',
    baseURL: endpoint.replace(/\/(?:search|fetch)$/, ''),
    key: {
      ref,
      configured: async () => key.length > 0,
      resolve: async () => key.length > 0 ? key : undefined,
    },
  }
}
