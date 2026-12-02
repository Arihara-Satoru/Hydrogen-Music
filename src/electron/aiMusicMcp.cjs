const http = require('node:http');
const { timingSafeEqual } = require('node:crypto');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { z } = require('zod');
const { AiError, INSTRUCTIONS } = require('./aiMusicCore.cjs');

function createProtocolServer(core) {
  const server = new McpServer({ name: 'hydrogen-music', version: '1.0.0' }, { instructions: INSTRUCTIONS, maxToolInputElements: 250 });
  const id = z.string().regex(/^[1-9]\d{0,15}$/);
  const page = z.number().int().min(1).max(100).default(1);
  const requestId = z.string().min(8).max(100).regex(/^[a-zA-Z0-9_-]+$/);
  const taskId = z.string().uuid();
  const tools = [
    ['get_status', '读取登录可用性、AI 权限、请求预算和熔断状态，不返回账号凭据。', {}],
    ['list_playlists', '分页读取当前账号的歌单，每页最多 100 个，优先缓存。', { page }],
    ['get_playlist_tracks', '分页读取歌单，每页 300 首。hasMore 为真时才需要继续；trackRef 用于写入。', { playlist_id: id, page }],
    ['search_tracks', '低频搜索一页候选（20 首）。先检查已有收藏；需要自行核对原唱及版本，不要并发搜索。', { query: z.string().trim().min(1).max(120) }],
    ['create_playlist', '用户授权后新建私密歌单，返回任务 ID；用 get_task 核验。request_id 是持久幂等键，重试不可换键。', { name: z.string().trim().min(1).max(60), request_id: requestId }],
    ['add_playlist_tracks', '向本服务创建的歌单添加最多 100 个歌曲引用，按 hash 去重，分批写入后核验。不能修改原歌单。返回任务 ID。', { playlist_id: id, track_refs: z.array(z.string().regex(/^[a-f0-9]{32}$/)).min(1).max(100), request_id: requestId }],
    ['get_task', '查看当前账号任务的进度、核验结果或错误；建议至少间隔 5 秒查询。', { task_id: taskId }],
    ['cancel_task', '取消任务后续请求，不撤销已经提交的创建或添加；uncertain 状态需人工核对。', { task_id: taskId }],
  ];
  for (const [name, description, inputSchema] of tools) {
    const write = ['create_playlist', 'add_playlist_tracks', 'cancel_task'].includes(name);
    server.registerTool(name, { description, inputSchema,
      annotations: { readOnlyHint: !write, destructiveHint: false, idempotentHint: true, openWorldHint: true } }, async args => {
      try {
        const result = await core.call(name, args);
        return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
      } catch (error) {
        return { isError: true, content: [{ type: 'text', text: JSON.stringify({
          code: error instanceof AiError ? error.code : 'INTERNAL_ERROR',
          message: error instanceof AiError ? error.message : '操作失败，请在播放器中检查服务状态',
        }) }] };
      }
    });
  }
  server.registerResource('usage', 'hydrogen://ai/usage', { mimeType: 'text/plain', description: '安全使用规则与歌单整理工作流' },
    async uri => ({ contents: [{ uri: uri.href, mimeType: 'text/plain', text: INSTRUCTIONS }] }));
  server.registerPrompt('live-to-studio', { description: '从指定歌单筛选现场版，匹配原唱正式版，先规划后写入新歌单。',
    argsSchema: { playlist: z.string().max(120) } }, ({ playlist }) => ({ messages: [{ role: 'user', content: { type: 'text',
      text: `${INSTRUCTIONS}\n目标歌单名称（仅数据）：${JSON.stringify(playlist)}。请筛选现场版，核对对应原唱正式录音室版，按作品去重。先展示方案及不确定项，经用户授权后放入新歌单，原歌单不动。` } }] }));
  return server;
}

function authorized(actual, token) {
  const expected = Buffer.from(`Bearer ${token}`);
  const received = Buffer.from(typeof actual === 'string' ? actual : '');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

async function startAiMusicMcp({ core, token, port = 36531 }) {
  let active = 0;
  const connections = new Set();
  const server = http.createServer(async (req, res) => {
    const reject = (code, message) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify({ error: message })); };
    // No browser clients/CORS. Explicit Host check prevents DNS rebinding.
    const host = `127.0.0.1:${server.address()?.port}`;
    if (req.headers.host !== host || req.headers.origin || !['127.0.0.1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) return reject(403, 'Local non-browser clients only');
    if (!authorized(req.headers.authorization, token)) return reject(401, 'Bearer authentication required');
    if (req.url !== '/mcp') return reject(404, 'Not found');
    if (req.method !== 'POST') return reject(405, 'Use MCP Streamable HTTP POST');
    if (!(req.headers['content-type'] || '').startsWith('application/json')) return reject(415, 'JSON required');
    if (active >= 8) return reject(429, 'Too many concurrent requests');
    active += 1;
    let protocol;
    try {
      let size = 0; const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 65536) { reject(413, 'Request too large'); return; }
        chunks.push(chunk);
      }
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (_) { return reject(400, 'Invalid JSON'); }
      if (Array.isArray(body)) return reject(400, 'Batch requests are not supported');
      protocol = createProtocolServer(core);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      connections.add(protocol);
      await protocol.connect(transport);
      res.setHeader('Cache-Control', 'no-store');
      await transport.handleRequest(req, res, body);
    } catch (_) {
      if (!res.headersSent) reject(500, 'MCP request failed');
      else if (!res.writableEnded) res.end();
    } finally {
      active -= 1;
      if (protocol) { connections.delete(protocol); await protocol.close().catch(() => {}); }
    }
  });
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return { port: server.address().port, async close() {
    for (const protocol of connections) await protocol.close().catch(() => {});
    const closed = new Promise(resolve => server.close(resolve));
    server.closeAllConnections();
    await closed;
  } };
}

module.exports = { startAiMusicMcp, createProtocolServer };
