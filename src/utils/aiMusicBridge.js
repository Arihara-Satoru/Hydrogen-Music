import { getCookie } from './authority';

// Credentials only cross the isolated Electron bridge on demand; no disk parsing,
// polling, local HTTP exposure, or model-visible auth fields.
export function installAiMusicBridge(api = globalThis.windowApi) {
  if (!api?.onAiMusicAuthRequest) return () => {};
  return api.onAiMusicAuthRequest(({ id }) => {
    if (typeof id !== 'string') return;
    const cookies = {};
    for (const key of ['token', 'userid', 'vip_type', 'vip_token', 't1', 'dfid']) {
      const value = getCookie(key);
      if (value) cookies[key] = String(value);
    }
    api.respondAiMusicAuth({ id, cookies });
  });
}
