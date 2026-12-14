/** Device identity helpers used by Remote host specs without mounting the Device Hub row. */
import {
  BROWSER_DEVICE_HINTS, newDeviceId, readBrowserDeviceDetails,
  type DeviceIdentityService,
} from '@deepseek-ai/dsh-device-hub/identity'

/** Complete deviceIdentity service value for fixtures that mount RemoteConnection. */
export const testDeviceIdentity: DeviceIdentityService = {
  newDeviceId,
  readBrowserDeviceDetails,
  browserDeviceHints: BROWSER_DEVICE_HINTS,
}
