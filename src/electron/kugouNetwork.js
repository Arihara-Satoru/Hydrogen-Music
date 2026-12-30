const domains = ["kugou.com", "kgimg.com"];
const prefix = "kugou-media://direct/";

function isKugouUrl(value) {
  const url = URL.parse(value);
  return !!url && ["http:", "https:"].includes(url.protocol) &&
    !url.username && !url.password &&
    domains.some(domain => url.hostname === domain || url.hostname.endsWith("." + domain));
}

async function prepareKugouNetwork({ app, protocol, session }) {
  // Axios 按进程读取 NO_PROXY。保留已有例外，后台 Worker 也会继承。
  const existing = process.env.no_proxy || process.env.NO_PROXY;
  const bypass = domains.flatMap(domain => [domain, "." + domain]);
  // Windows 主线程保留旧变量名的大小写，但 Worker 的环境副本区分大小写。
  if (process.platform === "win32") delete process.env.NO_PROXY;
  process.env.no_proxy = process.env.NO_PROXY = existing === "*" ? "*" : [existing, ...bypass].filter(Boolean).join(",");

  // Chromium 的系统代理模式会忽略 proxyBypassRules。只把酷狗媒体交给独立会话。
  protocol.registerSchemesAsPrivileged([{
    scheme: "kugou-media",
    privileges: { standard: true, supportFetchAPI: true, stream: true, corsEnabled: true },
  }]);
  await app.whenReady();
  const direct = session.fromPartition("kugou-direct");
  await direct.setProxy({ mode: "direct" });
  const main = session.defaultSession;
  main.protocol.handle("kugou-media", request => {
    const url = request.url.slice(prefix.length);
    if (!request.url.startsWith(prefix) || !isKugouUrl(url)) return Response.error();
    return direct.fetch(url, {
      method: request.method,
      headers: request.headers,
      body: request.body,
      duplex: "half",
      signal: request.signal,
    }).catch(error => {
      // 交还给原请求处理失败。切歌取消时不重复输出 Electron 的异常堆栈。
      if (!request.signal.aborted) console.warn("[KuGou]", new URL(url).hostname, error.message);
      return Response.error();
    });
  });
  main.webRequest.onBeforeRequest(
    { urls: domains.map(domain => `*://*.${domain}/*`) },
    ({ url }, callback) => callback({ redirectURL: prefix + url }),
  );
  return direct;
}

module.exports = { prepareKugouNetwork, isKugouUrl };
