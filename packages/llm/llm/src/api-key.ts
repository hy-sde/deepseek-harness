/**
 * The one definition of a well-formed provider API key, shared by every
 * adapter that puts one in an HTTP header, and the diagnostic wording for a
 * supplied key that cannot be used. A consumer raises its own failure, because
 * the LLM error class this package throws must be the one the entry exports.
 * @module @deepseek-ai/dsh-llm/api-key
 */

/**
 * Characters an HTTP header value carries verbatim and every known provider
 * key uses: printable ASCII, space excluded. A key outside this set cannot
 * reach any provider — `fetch` refuses to build the header — so this is a
 * transport invariant rather than one provider's policy. Latin-1 is excluded
 * deliberately: a header could carry it, but no provider issues it, and
 * admitting it trades a local explained refusal for an opaque 401.
 */
const LEGAL_API_KEY = /^[\x21-\x7E]+$/

/** Why a supplied API key cannot be used. */
export type ApiKeyRejection = 'empty' | 'illegalCharacters'

/** The verdict on one supplied API key. */
export type ApiKeyCheck =
  | { readonly ok: true; readonly value: string }
  | { readonly ok: false; readonly reason: ApiKeyRejection }

/**
 * Judge one *supplied* API key, trimming surrounding whitespace first.
 *
 * Trimming is silent because a padded key has one unambiguous reading; every
 * other defect is reported. Absence is a configuration state this function
 * never sees — a profile naming no credential authenticates through the
 * provider's own ambient discovery or OAuth — so callers decide whether a
 * value was supplied before asking.
 * @param raw - the key exactly as configured, stored, or typed.
 * @returns the trimmed key, or why it cannot be used.
 */
export function normalizeApiKey(raw: string): ApiKeyCheck {
  const value = raw.trim()
  if (value.length === 0) return { ok: false, reason: 'empty' }
  if (!LEGAL_API_KEY.test(value)) return { ok: false, reason: 'illegalCharacters' }
  return { ok: true, value }
}

/**
 * Word the diagnostic for a supplied key that cannot be used.
 *
 * The key never enters the message: `ref` names where to fix it, and echoing
 * any part of a secret into a log or a UI is the failure this diagnosis avoids.
 * Wording stays here rather than in each adapter so every provider refuses a
 * key the same way; the caller raises its own error for the verdict.
 * @param checked - the refusal returned by {@link normalizeApiKey}.
 * @param pkg - the refusing package name, prefixed to the diagnostic.
 * @param ref - the credential reference the value resolved through.
 * @returns the diagnostic naming where to set a usable key.
 */
export function unusableApiKeyMessage(
  checked: Extract<ApiKeyCheck, { ok: false }>,
  pkg: string,
  ref: string,
): string {
  return checked.reason === 'empty'
    ? `${pkg}: the API key resolved from ${ref} is blank; set ${ref} to the raw key`
      + ' (the web Models page writes it) or export it in the launching environment'
    : `${pkg}: the API key resolved from ${ref} contains characters no HTTP header can carry;`
      + ` set ${ref} to the raw key alone (the web Models page writes it)`
}
