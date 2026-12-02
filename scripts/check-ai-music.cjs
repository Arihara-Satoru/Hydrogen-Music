const assert = require('node:assert/strict');
const http = require('node:http');
const { createAiMusicCore } = require('../src/electron/aiMusicCore.cjs');
const { startAiMusicMcp } = require('../src/electron/aiMusicMcp.cjs');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const { installAiMusicService } = require('../src/electron/aiMusicService.cjs');

async function checkElectronBridge() {
  const handlers = new Map();
  const listeners = new Map();
  const data = {};
  const window = { isDestroyed: () => false, webContents: {
    mainFrame: {}, isLoadingMainFrame: () => false,
    send: (channel, request) => {
      assert.equal(channel, 'ai-music:auth-request');
      queueMicrotask(() => listeners.get('ai-music:auth-response')(trusted, {
        id: request.id, cookies: { token: 'PRIVATE_AUTH', userid: '123', ignored: 'PRIVATE_AUTH' },
      }));
    },
  } };
  const trusted = { sender: window.webContents, senderFrame: window.webContents.mainFrame };
  class Store {
    get(key, fallback) { return data[key] ?? fallback; }
    set(key, value) { data[key] = structuredClone(value); }
  }
  const service = await installAiMusicService({
    ipcMain: { handle: (name, handler) => handlers.set(name, handler), on: (name, handler) => listeners.set(name, handler) },
    getWindow: () => window,
    getApiReady: async () => ({ ready: true, device: { mid: '1', guid: 'abc', dev: 'TEST' } }),
    getElectronStore: async () => Store,
    safeStorage: { isEncryptionAvailable: () => true,
      encryptString: value => Buffer.from('encrypted:' + value),
      decryptString: value => value.toString().slice(10) },
  });
  const invoke = (name, ...args) => handlers.get('ai-music:' + name)(trusted, ...args);
  try {
    assert.equal(invoke('get-state').enabled, false);
    assert.throws(() => handlers.get('ai-music:get-connection')({ sender: {}, senderFrame: {} }), /不允许/);
    assert.throws(() => handlers.get('ai-music:configure')({ sender: window.webContents, senderFrame: {} }, { enabled: true }), /不允许/);
    await invoke('configure', { enabled: true, allowWrites: false });
    const first = invoke('get-connection');
    assert(!JSON.stringify(first).includes('PRIVATE_AUTH'));
    assert(!JSON.stringify(invoke('get-state')).includes(first.token));
    const response = await fetch(first.endpoint, { method: 'POST', headers: {
      Authorization: `Bearer ${first.token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
    }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_status', arguments: {} } }) });
    const result = await response.json();
    assert.equal(result.result.structuredContent.loggedIn, true);
    assert(!JSON.stringify(result).includes('PRIVATE_AUTH'));
    await invoke('rotate-token');
    const second = invoke('get-connection');
    assert.notEqual(first.token, second.token);
    assert.equal((await fetch(first.endpoint, { method: 'POST', headers: { Authorization: `Bearer ${first.token}` }, body: '{}' })).status, 401);
    await invoke('configure', { enabled: false, allowWrites: false });
    assert.equal(invoke('get-state').credentialAvailable, false);
    assert.throws(() => invoke('get-connection'), /启用/);
    assert(!JSON.stringify(data).includes('PRIVATE_AUTH'), 'KuGou credentials must never persist in AI store');
  } finally { await service.close(); }
}

const hash = 'A'.repeat(32);
const rawTrack = { SongName: '测试 (Live)', OriSongName: '测试', SingerName: '歌手', AlbumName: '专辑',
  Duration: 240, FileHash: hash, MixSongID: '10', AlbumID: '20', token: 'DO_NOT_LEAK', url: 'https://secret.invalid/' };

function fixture(options = {}) {
  let clock = 10000000;
  let account = '123';
  let saved = options.saved || {};
  const calls = [];
  const content = [];
  let created = false;
  const core = createAiMusicCore({
    now: () => clock,
    wait: async ms => { clock += ms; if (options.onWait) await options.onWait(); },
    getAuth: async () => account ? { account, authorization: 'token=DO_NOT_LEAK;userid=' + account } : null,
    load: () => saved,
    save: value => { saved = structuredClone(value); },
    request: async (path, params, auth, write) => {
      calls.push({ path, params, auth, write, time: clock });
      if (options.request) return options.request(path, params, auth, write);
      if (path === '/search') return { status: 1, data: { lists: [rawTrack] } };
      if (path === '/user/playlist') return { status: 1, data: { info: [{ listid: 2, name: '我喜欢', count: 649 }, ...(created ? [{ listid: 99, name: '新歌单', count: content.length }] : [])] } };
      if (path === '/playlist/add') { assert.equal(typeof params.type, 'number'); created = true; return { status: 1, data: { listid: 99 } }; }
      if (path === '/playlist/tracks/add') { content.push({ ...rawTrack, hash, name: '测试', mixsongid: 10 }); return { status: 1 }; }
      if (path === '/playlist/track/all/new') return { status: 1, data: { info: content } };
      throw new Error('unexpected-path');
    },
  });
  core.configure({ enabled: true, allowWrites: true });
  return { core, calls, content, saved: () => saved, account: value => { account = value; } };
}

async function settle(core, id) {
  for (let i = 0; i < 100; i += 1) {
    await new Promise(resolve => setImmediate(resolve));
    const task = await core.call('get_task', { task_id: id });
    if (!['queued', 'running'].includes(task.state)) return task;
  }
  throw new Error('task did not settle');
}

async function main() {
  const f = fixture();
  f.core.configure({ enabled: false, allowWrites: false });
  await assert.rejects(f.core.call('list_playlists'), e => e.code === 'DISABLED');
  f.core.configure({ enabled: true, allowWrites: false });
  await assert.rejects(f.core.call('create_playlist', { name: '新歌单', request_id: 'create-0001' }), e => e.code === 'WRITE_DENIED');
  f.account('');
  assert.equal((await f.core.call('get_status')).loggedIn, false);
  f.account('123');
  f.core.configure({ enabled: true, allowWrites: true });
  const search = await f.core.call('search_tracks', { query: '测试' });
  assert.equal(search.tracks[0].name, '测试 (Live)', 'version marker must survive normalization');
  assert(!JSON.stringify(search).includes('DO_NOT_LEAK'));
  assert(!JSON.stringify(search).includes('secret.invalid'));
  await f.core.call('search_tracks', { query: '测试' });
  assert.equal(f.calls.length, 1, 'search uses cache');
  const start = await f.core.call('create_playlist', { name: '新歌单', request_id: 'create-0001' });
  const created = await settle(f.core, start.id);
  assert.equal(created.state, 'completed');
  assert.equal(created.result.verified, true);
  assert.equal((await f.core.call('create_playlist', { name: '新歌单', request_id: 'create-0001' })).id, start.id);
  await assert.rejects(f.core.call('create_playlist', { name: '不同歌单', request_id: 'create-0001' }), e => e.code === 'IDEMPOTENCY_CONFLICT');
  await assert.rejects(f.core.call('add_playlist_tracks', { playlist_id: '2', track_refs: [search.tracks[0].trackRef], request_id: 'add-00001' }), e => e.code === 'PROTECTED_PLAYLIST');
  const args = { playlist_id: '99', track_refs: [search.tracks[0].trackRef, search.tracks[0].trackRef], request_id: 'add-00001' };
  const added = await settle(f.core, (await f.core.call('add_playlist_tracks', args)).id);
  assert.equal(added.state, 'completed');
  assert.equal(added.result.added, 1);
  assert.equal(f.content.length, 1);
  const duplicate = await settle(f.core, (await f.core.call('add_playlist_tracks', { ...args, request_id: 'add-00002' })).id);
  assert.equal(duplicate.result.alreadyPresent, 1);
  assert.equal(f.content.length, 1);
  for (let i = 1; i < f.calls.length; i += 1) assert(f.calls[i].time - f.calls[i-1].time >= 10000, 'serialized request interval');
  const restored = fixture({ saved: f.saved() });
  assert.equal((await restored.core.call('add_playlist_tracks', args)).id, added.id, 'replay works without track refs after restart');
  f.account('456');
  await assert.rejects(f.core.call('get_task', { task_id: added.id }), e => e.code === 'NOT_FOUND');

  const rejected = fixture({ request: async () => ({ status: 0, error_code: 429, token: 'DO_NOT_LEAK' }) });
  await assert.rejects(rejected.core.call('search_tracks', { query: 'x' }), e => e.code === 'UPSTREAM_STOPPED' && !e.message.includes('DO_NOT_LEAK'));
  await assert.rejects(rejected.core.call('search_tracks', { query: 'y' }), e => e.code === 'CIRCUIT_OPEN');
  assert.equal(rejected.calls.length, 1, 'never retries an upstream failure');

  const uncertain = fixture({ request: async () => { throw new Error('token=DO_NOT_LEAK'); } });
  const uncertainStart = await uncertain.core.call('create_playlist', { name: '新歌单', request_id: 'uncertain-01' });
  const uncertainResult = await settle(uncertain.core, uncertainStart.id);
  assert.equal(uncertainResult.state, 'uncertain');
  assert(!JSON.stringify(uncertainResult).includes('DO_NOT_LEAK'));
  assert.equal(uncertain.calls.length, 1);
  const restarted = fixture({ saved: { tasks: { test: { id: 'test', account: '123', state: 'running' } } } });
  assert.equal((await restarted.core.call('get_task', { task_id: 'test' })).state, 'interrupted');

  let switchAccount;
  const switching = fixture({ onWait: () => switchAccount?.() });
  switchAccount = () => switching.account('456');
  await assert.rejects(switching.core.call('search_tracks', { query: 'account-race' }), e => e.code === 'ACCOUNT_CHANGED');
  assert.equal(switching.calls.length, 0, 'account changes stop upstream before sending');

  const mismatch = fixture({ request: async path => {
    if (path === '/playlist/add') return { status: 1, data: { listid: 99 } };
    return { status: 1, data: { info: [] } };
  } });
  const mismatchStart = await mismatch.core.call('create_playlist', { name: '新歌单', request_id: 'verify-01' });
  assert.equal((await settle(mismatch.core, mismatchStart.id)).state, 'uncertain', 'no success when creation cannot be verified');

  const cancel = fixture();
  const cancelled = await cancel.core.call('create_playlist', { name: '新歌单', request_id: 'cancel-01' });
  await cancel.core.call('cancel_task', { task_id: cancelled.id });
  assert.equal((await settle(cancel.core, cancelled.id)).state, 'cancelled');
  assert.equal(cancel.calls.length, 0);

  let revoke;
  const revoking = fixture({ onWait: () => revoke?.() });
  revoke = () => revoking.core.configure({ enabled: true, allowWrites: false });
  const revoked = await revoking.core.call('create_playlist', { name: '新歌单', request_id: 'revoke-01' });
  assert.notEqual((await settle(revoking.core, revoked.id)).state, 'completed');
  assert.equal(revoking.calls.length, 0, 'revocation stops queued mutation');

  const limited = fixture();
  // Exercise persistent budget without real waits or network requests.
  for (let i = 0; i < 120; i += 1) await limited.core.call('search_tracks', { query: String(i) });
  await assert.rejects(limited.core.call('search_tracks', { query: 'over-budget' }), e => e.code === 'BUDGET_EXHAUSTED');

  const token = 'test-independent-credential';
  const server = await startAiMusicMcp({ core: restored.core, token, port: 0 });
  const url = new URL(`http://127.0.0.1:${server.port}/mcp`);
  const client = new Client({ name: 'regression-client', version: '1.0.0' });
  try {
    assert.equal((await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
    assert.equal((await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, Origin: 'https://evil.invalid', 'Content-Type': 'application/json' }, body: '{}' })).status, 403);
    const rebound = await new Promise((resolve, reject) => {
      const request = http.request(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, Host: 'evil.invalid', 'Content-Type': 'application/json' } }, response => {
        response.resume(); response.on('end', () => resolve(response.statusCode));
      });
      request.on('error', reject); request.end('{}');
    });
    assert.equal(rebound, 403);
    await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
    const list = await client.listTools();
    assert.equal(list.tools.length, 8);
    assert(!list.tools.some(t => /delete|remove|download|execute/.test(t.name)));
    assert((await client.listResources()).resources.some(r => r.uri === 'hydrogen://ai/usage'));
    assert((await client.listPrompts()).prompts.some(p => p.name === 'live-to-studio'));
    const status = await client.callTool({ name: 'get_status', arguments: {} });
    assert.equal(status.isError, undefined);
    const invalid = await client.callTool({ name: 'search_tracks', arguments: { query: '' } });
    assert.equal(invalid.isError, true);
  } finally { await client.close(); await server.close(); }
  await checkElectronBridge();
  console.log('AI Music: 权限、缓存、限速、预算、幂等、去重、核验、取消、重启隔离与真实 MCP 协议测试通过');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
