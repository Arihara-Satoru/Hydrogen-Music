const { randomBytes, randomUUID } = require('node:crypto');
const http = require('node:http');
const { createAiMusicCore } = require('./aiMusicCore.cjs');
// Keep the bridge CommonJS and independent of renderer bundling.
const buildKugouDeviceCookieString = device => [['KUGOU_API_MID', device?.mid], ['KUGOU_API_GUID', device?.guid], ['KUGOU_API_DEV', device?.dev]]
  .filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join(';');

function requestBackend(path, params, authorization, write) {
  return new Promise((resolve, reject) => {
    const body = write ? JSON.stringify(params) : null;
    const url = new URL(path, 'http://127.0.0.1:36530');
    if (!write) for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    else url.searchParams.set('timestamp', params.timestamp);
    // The bundled API caches by URL, not Authorization. Never share that cache
    // with player requests or another account; the AI core owns its scoped cache.
    url.searchParams.set('_hydrogen_ai_request', randomUUID());
    const req = http.request(url, { method: write ? 'POST' : 'GET', headers: {
      Authorization: authorization, ...(write ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } : {}),
    } }, res => {
      let size = 0; const chunks = [];
      res.on('data', chunk => {
        size += chunk.length;
        if (size > 8 * 1024 * 1024) req.destroy(new Error('response-too-large'));
        else chunks.push(chunk);
      });
      res.on('error', reject);
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error('upstream-http-error'));
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (_) { reject(new Error('upstream-json-error')); }
      });
    });
    req.setTimeout(25000, () => req.destroy(new Error('upstream-timeout')));
    const deadline = setTimeout(() => req.destroy(new Error('upstream-deadline')), 30000);
    req.on('close', () => clearTimeout(deadline));
    req.on('error', reject);
    req.end(body);
  });
}

async function installAiMusicService({ ipcMain, getWindow, getApiReady, getElectronStore, safeStorage }) {
  const Store = await getElectronStore();
  const store = new Store({ name: 'ai-music' });
  let options = { enabled: false, allowWrites: false, ...store.get('options', {}) };
  let listener = null;
  let error = '';
  let token = '';
  let closing = false;
  let settingsTail = Promise.resolve();
  const pendingAuth = new Map();
  function trusted(event) {
    const win = getWindow();
    return win && !win.isDestroyed() && event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame;
  }
  ipcMain.on('ai-music:auth-response', (event, response) => {
    if (!trusted(event)) return;
    const pending = pendingAuth.get(response?.id);
    if (!pending) return;
    pendingAuth.delete(response.id); clearTimeout(pending.timer);
    const allowed = {};
    for (const key of ['token', 'userid', 'vip_type', 'vip_token', 't1', 'dfid']) {
      const value = response.cookies?.[key];
      if (typeof value === 'string' && value.length <= 2048 && !/[;\s\r\n]/.test(value)) allowed[key] = value;
    }
    pending.resolve(allowed);
  });
  async function getAuth() {
    const win = getWindow();
    if (!win || win.isDestroyed() || win.webContents.isLoadingMainFrame()) return null;
    const cookies = await new Promise(resolve => {
      const id = randomUUID();
      const timer = setTimeout(() => { pendingAuth.delete(id); resolve({}); }, 5000);
      pendingAuth.set(id, { resolve, timer });
      win.webContents.send('ai-music:auth-request', { id });
    });
    if (!cookies.token || !/^[1-9]\d+$/.test(cookies.userid || '')) return null;
    const ready = await getApiReady();
    if (!ready?.ready) return null;
    return { account: cookies.userid,
      authorization: [...Object.entries(cookies).map(([key, value]) => `${key}=${value}`), buildKugouDeviceCookieString(ready.device)].filter(Boolean).join(';') };
  }
  const core = createAiMusicCore({ getAuth, request: requestBackend,
    load: () => store.get('journal', {}), save: value => store.set('journal', value) });
  function state() {
    return { ...options, running: !!listener, error, endpoint: 'http://127.0.0.1:36531/mcp',
      credentialAvailable: !!token, ...core.status() };
  }
  async function apply(next, rotate = false) {
    if (closing) return state();
    options = { enabled: next.enabled === true, allowWrites: next.allowWrites === true };
    core.configure({ enabled: false, allowWrites: false });
    if (listener) { await listener.close(); listener = null; }
    token = '';
    error = '';
    try {
      if (options.enabled) {
        if (!safeStorage.isEncryptionAvailable() || safeStorage.getSelectedStorageBackend?.() === 'basic_text') {
          throw new Error('系统凭据加密不可用，无法启用 AI 服务');
        }
        if (rotate || !store.get('credential')) {
          token = randomBytes(32).toString('hex');
          store.set('credential', safeStorage.encryptString(token).toString('base64'));
        } else token = safeStorage.decryptString(Buffer.from(store.get('credential'), 'base64'));
        const { startAiMusicMcp } = require('./aiMusicMcp.cjs');
        listener = await startAiMusicMcp({ core, token });
        core.configure(options);
      }
    } catch (_) {
      error = 'AI 服务未启动：请检查端口 36531 是否被占用及系统凭据加密是否可用';
      options.enabled = false;
      token = '';
    }
    store.set('options', options);
    return state();
  }
  const handlers = {
    'ai-music:get-state': () => state(),
    'ai-music:configure': next => {
      settingsTail = settingsTail.catch(() => {}).then(() => apply(next || {}));
      return settingsTail;
    },
    'ai-music:rotate-token': () => {
      settingsTail = settingsTail.catch(() => {}).then(() => apply(options, true));
      return settingsTail;
    },
    'ai-music:resume': () => { core.clearCircuit(); return state(); },
    'ai-music:get-connection': () => {
      if (!listener || !token) throw new Error('请先启用 AI 服务');
      // Only the trusted UI receives this independent MCP credential, never the KuGou auth.
      return { endpoint: state().endpoint, token,
        config: { mcp: { servers: { 'hydrogen-music': { type: 'remote', url: state().endpoint,
          oauth: false, headers: { Authorization: 'Bearer {env:HYDROGEN_MCP_TOKEN}' } } } } } };
    },
  };
  for (const [channel, handler] of Object.entries(handlers)) ipcMain.handle(channel, (event, ...args) => {
    if (!trusted(event)) throw new Error('不允许的窗口');
    return handler(...args);
  });
  await apply(options);
  return { async close() {
    closing = true;
    core.configure({ enabled: false, allowWrites: false });
    for (const pending of pendingAuth.values()) { clearTimeout(pending.timer); pending.resolve({}); }
    pendingAuth.clear();
    await settingsTail.catch(() => {});
    core.configure({ enabled: false, allowWrites: false });
    if (listener) { await listener.close(); listener = null; }
  } };
}

module.exports = { installAiMusicService, requestBackend };
