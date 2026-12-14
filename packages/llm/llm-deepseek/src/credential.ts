/** Credential values shared by DeepSeek model and web providers; callers own protocol headers and missing-key errors. */
import type { Context } from '@deepseek-ai/cordis'
import type { CredentialRef } from '@deepseek-ai/dsh-credentials'
import { launchEnvironmentOf } from '@deepseek-ai/dsh-launch-environment'
import { INVALID_CREDENTIAL_CODE, LlmError } from '@deepseek-ai/dsh-llm'
import { normalizeApiKey, unusableApiKeyMessage } from '@deepseek-ai/dsh-llm/api-key'

/**
 * Accept one supplied credential, or refuse it as unusable.
 *
 * The check and its wording belong to `@deepseek-ai/dsh-llm/api-key`; the
 * failure is raised here because an `LlmError` must come from the class the
 * package entry exports, not from the separate copy its subpath module loads.
 * A stored key arrives from the credentials seam, a `.env` line, or a shell
 * export, all of which pick up surrounding whitespace, so trimming is silent.
 * @param raw - the credential exactly as supplied.
 * @param ref - the credential reference the value resolved through.
 * @returns the trimmed, usable key.
 */
function usableApiKey(raw: string, ref: CredentialRef): string {
  const checked = normalizeApiKey(raw)
  if (checked.ok) return checked.value
  throw new LlmError(unusableApiKeyMessage(checked, 'llm-deepseek', ref), INVALID_CREDENTIAL_CODE)
}

/**
 * Read and validate one API key. An installed credentials service is authoritative, including absence;
 * only deployments without that service read the launch environment. Store and format failures propagate.
 * @param ctx - context providing the credential and launch-environment services.
 * @param ref - credential reference to resolve.
 * @returns the validated key, or undefined when no key is configured.
 */
export async function resolveDeepSeekApiKey(ctx: Context, ref: CredentialRef): Promise<string | undefined> {
  const credentials = ctx.get('credentials')
  if (credentials !== undefined) {
    const hit = await credentials.resolve(ref)
    return hit === undefined ? undefined : usableApiKey(hit.value, ref)
  }
  const ambient = launchEnvironmentOf(ctx).get(ref)
  return ambient === undefined || ambient.value.length === 0 ? undefined : usableApiKey(ambient.value, ref)
}

/**
 * Check key presence without resolving a credential-store value or validating its format. Store failures propagate.
 * @param ctx - context providing the credential and launch-environment services.
 * @param ref - credential reference to inspect.
 * @returns whether the authoritative credential source reports a configured key.
 */
export async function deepSeekApiKeyConfigured(ctx: Context, ref: CredentialRef): Promise<boolean> {
  const credentials = ctx.get('credentials')
  return credentials === undefined
    ? (launchEnvironmentOf(ctx).get(ref)?.value.length ?? 0) > 0
    : (await credentials.describe(ref)).configured
}

