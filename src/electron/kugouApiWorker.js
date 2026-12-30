const { parentPort, workerData } = require("worker_threads");

// 独立后端默认会打印完整 URL 和 Axios 错误对象，二者都可能包含登录或播放凭证。
const log = console.log;
console.log = (...args) => {
  const [tag, url, result] = args;
  if (tag !== "[OK]" && tag !== "[ERR]") return log(...args);
  const body = result?.body;
  const code = body?.msg?.code ?? body?.error_code ?? body?.errcode ?? body?.code;
  log([tag, String(url).split("?", 1)[0], result?.status, code].filter(value => value != null).join(" "));
};

let kugouApiServer = null;

function post(type, payload = {}) {
  try {
    parentPort.postMessage({ type, ...payload });
  } catch (_) {}
}

function errorMessage(error) {
  return error && error.message ? error.message : "unknown error";
}

function waitForServerListening(server, timeoutMs = 4000) {
  if (!server || server.listening) return Promise.resolve();

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("kugou-api-listen-timeout"));
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      server.off("listening", onListening);
      server.off("error", onError);
    };

    const onListening = () => {
      cleanup();
      resolve();
    };

    const onError = (error) => {
      cleanup();
      reject(error);
    };

    server.once("listening", onListening);
    server.once("error", onError);
  });
}

async function start() {
  try {
    const entry = workerData && workerData.entry;
    if (!entry) throw new Error("kugou-api-entry-not-found");

    process.env.platform = process.env.platform || workerData.platform || "lite";
    process.env.PORT = String(workerData.port || 36530);
    process.env.HOST = workerData.host || "127.0.0.1";
    // 独立后端的显式代理会覆盖 NO_PROXY，播放器内的酷狗请求始终直连。
    process.env.KUGOU_API_PROXY = "";
    if (workerData.deviceGuid) process.env.KUGOU_API_GUID = workerData.deviceGuid;
    if (workerData.deviceDev) process.env.KUGOU_API_DEV = workerData.deviceDev;

    const kugouApi = require(entry);
    if (!kugouApi || typeof kugouApi.startService !== "function") {
      throw new Error("kugou-api-startService-not-found");
    }

    const appExt = await kugouApi.startService();
    kugouApiServer = appExt && appExt.service;
    if (
      typeof appExt?.get === "function" &&
      workerData.healthPath &&
      workerData.healthToken
    ) {
      appExt.get(workerData.healthPath, (_req, res) => {
        res.status(200).json({ service: workerData.healthToken });
      });
    }
    await waitForServerListening(kugouApiServer);
    post("ready");
  } catch (error) {
    post("error", { error: errorMessage(error), stack: error && error.stack });
    process.exit(1);
  }
}

function stop() {
  const server = kugouApiServer;
  kugouApiServer = null;

  if (!server) {
    process.exit(0);
    return;
  }

  try {
    server.close(() => process.exit(0));
  } catch (_) {
    process.exit(0);
  }
}

parentPort.on("message", (message) => {
  if (message && message.type === "stop") stop();
});

process.on("uncaughtException", (error) => {
  post("error", { error: errorMessage(error), stack: error && error.stack });
  process.exit(1);
});

process.on("unhandledRejection", (error) => {
  post("error", { error: errorMessage(error), stack: error && error.stack });
  process.exit(1);
});

start();
