// Run: pnpm exec electron scripts/check-kugou-network.cjs
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { Worker, isMainThread, workerData } = require('node:worker_threads')
const { prepareKugouNetwork, isKugouUrl } = require('../src/electron/kugouNetwork')

async function checkAxios(port) {
  const axios = require('axios')
  const lookup = (_host, _options, done) => done(null, '127.0.0.1', 4)
  for (const [host, expected] of [['kugou.com', 'direct'], ['a.kgimg.com', 'direct'],
    ['existing.test', 'direct'], ['notkugou.com', 'proxy']]) {
    const { data } = await axios.get(`http://${host}:${port}/`, { lookup, timeout: 3000 })
    assert.equal(data, expected, host)
  }
}

// 使用实际 Worker 启动流程，在本地模拟独立后端的请求和日志格式。
if (!isMainThread) {
  exports.startService = async () => {
    assert.equal(process.env.KUGOU_API_PROXY, '')
    await checkAxios(workerData.port)
    console.log('[OK]', '/login/token?token=test-secret')
    console.log('[ERR]', '/song/url?auth=test-secret', {
      status: 502, body: { msg: { code: 'ECONNREFUSED', config: { token: 'test-secret' } } },
    })
  }
  return
}

const electron = require('electron')
const { app, session } = electron
const profile = require('node:path').resolve(__dirname, '../output/kugou-network-test')
require('node:fs').mkdirSync(profile, { recursive: true })
app.setPath('userData', profile)
app.commandLine.appendSwitch('host-resolver-rules', 'MAP *.kugou.com 127.0.0.1, MAP *.kgimg.com 127.0.0.1')
if (process.platform === 'win32') {
  delete process.env.NO_PROXY
  process.env.No_Proxy = 'existing.test'
} else process.env.no_proxy = 'existing.test'

prepareKugouNetwork(electron).then(async direct => {
  assert.ok(isKugouUrl('https://IMG.KUGOU.COM/cover'))
  for (const url of ['https://kugou.com.example/', 'https://name@kgimg.com/', 'file:///kugou.com', 'bad']) {
    assert.equal(isKugouUrl(url), false)
  }
  // 普通 HTTP 代理收到的是绝对 URL，直连收到的是路径。同一端口即可区分两种请求。
  const server = require('node:http').createServer((req, res) => {
    if (req.url.startsWith('http://')) return res.end('proxy')
    if (req.headers.range === 'bytes=2-4' && req.url === '/stream?sign=a%2Fb') {
      res.writeHead(206, { 'Content-Range': 'bytes 2-4/6' })
      return res.end('234')
    }
    if (req.method === 'POST') return req.pipe(res)
    res.end('direct')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  const proxy = `http://127.0.0.1:${port}`
  process.env.http_proxy = process.env.HTTP_PROXY = process.env.KUGOU_API_PROXY = proxy
  await checkAxios(port)
  const worker = new Worker(require.resolve('../src/electron/kugouApiWorker'), {
    workerData: { entry: __filename, port }, stdout: true,
  })
  let log = ''
  worker.stdout.on('data', chunk => { log += chunk })
  const [message] = await once(worker, 'message')
  assert.equal(message.type, 'ready', message.error)
  worker.postMessage({ type: 'stop' })
  await once(worker, 'exit')
  assert.match(log, /\[ERR\] \/song\/url 502 ECONNREFUSED/)
  assert.doesNotMatch(log, /test-secret/)
  assert.equal(process.env.KUGOU_API_PROXY, proxy)

  const main = session.defaultSession
  await main.setProxy({ mode: 'fixed_servers', proxyRules: proxy })
  const origin = `http://media.kugou.com:${port}`
  const stream = await main.fetch(origin + '/stream?sign=a%2Fb', { headers: { Range: 'bytes=2-4' } })
  assert.equal(stream.status, 206)
  assert.equal(await stream.text(), '234')
  assert.equal(await (await main.fetch(origin, { method: 'POST', body: 'sample' })).text(), 'sample')
  assert.equal(await (await main.fetch(`http://c1.kgimg.com:${port}/`)).text(), 'direct')
  assert.equal(await (await main.fetch(`http://kugou.com.example:${port}/`)).text(), 'proxy')
  const download = new Promise(resolve => direct.once('will-download', (event, item) => {
    resolve(item.getURL())
    event.preventDefault()
  }))
  direct.downloadURL(origin + '/download')
  assert.equal(await download, origin + '/download')
  server.close()
  console.log('KuGou direct API, media, range, downloads, log redaction and unrelated proxy routing passed')
}).then(() => app.exit(0), error => { console.error(error); app.exit(1) })
