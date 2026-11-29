import type { DesktopSyncApi } from '../../preload';

function isDesktopSyncApi(value: unknown): value is DesktopSyncApi {
  return (
    typeof value === 'object' &&
    value !== null &&
    'getStatus' in value &&
    typeof value.getStatus === 'function' &&
    'loginAndPair' in value &&
    typeof value.loginAndPair === 'function' &&
    'forgetCredentials' in value &&
    typeof value.forgetCredentials === 'function' &&
    'syncNow' in value &&
    typeof value.syncNow === 'function'
  );
}

const bridge: unknown = Reflect.get(window, 'pharmacyDesktop');
if (!isDesktopSyncApi(bridge)) {
  throw new Error(
    'Desktop sync APIs are not available from the preload process',
  );
}

export const desktopApi = bridge;
