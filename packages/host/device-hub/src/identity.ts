/** Server-side device identifiers and display classification for authentication providers. */
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { directoryBrowserName } from './browser-details.ts'
import { BROWSER_DEVICE_HINTS, readBrowserRequestInfo, type BrowserRequestHeaders } from './browser-request.ts'
import { browserProfileSource, isBrowserProfileKey, recognizedDeviceId } from './recognition.ts'
import type { BrowserDeviceKind, DeviceBrowserInfo, DeviceId, DeviceIdentity } from './types.ts'

export { BROWSER_DEVICE_HINTS } from './browser-request.ts'

/** Browser-reported display fields and provisional device kind. */
export type BrowserDeviceDetails = Pick<DeviceIdentity, 'model' | 'platform' | 'platformVersion' | 'browser'>
  & { readonly kind: BrowserDeviceKind }

/** Host browser identity helpers shared with login issuers through the deviceIdentity service. */
export interface DeviceIdentityService {
  /** Allocate a public identity for a new Host or device credential. */
  readonly newDeviceId: typeof newDeviceId
  /** Project request headers into device directory display fields. */
  readonly readBrowserDeviceDetails: typeof readBrowserDeviceDetails
  /** Request hint header value that asks browsers for display details. */
  readonly browserDeviceHints: typeof BROWSER_DEVICE_HINTS
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Browser identity helpers provided by the device identity row. */
    deviceIdentity: DeviceIdentityService
  }
}

/**
 * Provide the browser identity helpers to login issuers.
 * @param ctx - Host plugin context that owns the service registration.
 */
export function apply(ctx: Context): void {
  ctx.provide('deviceIdentity', {
    newDeviceId, readBrowserDeviceDetails, browserDeviceHints: BROWSER_DEVICE_HINTS,
  } satisfies DeviceIdentityService)
}

/**
 * Project the requesting browser's reported information into device directory fields.
 * @param headers - Fetch Headers or Node-style lowercase request headers available before or after browser authentication.
 * @param signedPlatform - platform preserved in a verified login or approved pairing. When absent, use the reported platform.
 * @returns provisional device kind and available display fields, with version and model omitted if the reported platform conflicts.
 */
export function readBrowserDeviceDetails(headers: BrowserRequestHeaders, signedPlatform?: string): BrowserDeviceDetails {
  const info = readBrowserRequestInfo(headers)
  const reportedPlatform = info.platform?.toLowerCase().replaceAll(' ', '')
  const platform = signedPlatform ?? reportedPlatform
  const matchesPlatform = platform !== undefined && reportedPlatform === platform
  const model = matchesPlatform ? info.model : undefined
  // Keep the directory's displayed version precision and omit Windows' API contract version.
  const platformVersion = matchesPlatform && platform !== 'windows' ? info.platformVersion ?? info.osVersion ?? info.osBuild : undefined
  let kind: BrowserDeviceKind = 'unknown'
  if (reportedPlatform === 'android' || reportedPlatform === 'ios' || info.formFactor === 'mobile' || info.formFactor === 'tablet') kind = 'phone'
  else if (info.browserName === 'Electron') kind = 'desktop'
  else if (info.hasBrowserUserAgent || info.browserName !== undefined) kind = 'browser'
  const name = info.browserName
  const version = info.browserVersion
  let browser: DeviceBrowserInfo | undefined
  if (name !== undefined) browser = { name: directoryBrowserName(name), ...(version === undefined ? {} : { version }) }
  return {
    kind,
    ...(platform === undefined ? {} : { platform }),
    ...(platformVersion === undefined ? {} : { platformVersion }),
    ...(model === undefined ? {} : { model }),
    ...(browser === undefined ? {} : { browser }),
  }
}

/**
 * Allocate a public identity for a new Host or device credential.
 * @returns a random UUID.
 */
export function newDeviceId(): DeviceId {
  return randomUUID() as DeviceId
}

/**
 * Derive a public directory ID from the browser's private origin-local UUIDv4.
 * @param key - profile key reported by an authenticated browser.
 * @returns a UUIDv8, or undefined for an invalid key.
 */
export function browserProfileId(key: string): DeviceId | undefined {
  return isBrowserProfileKey(key) ? recognizedDeviceId(browserProfileSource, key) : undefined
}
