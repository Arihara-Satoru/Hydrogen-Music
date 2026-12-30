import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createContext, SourceTextModule, SyntheticModule, runInContext } from 'node:vm'

const notices = []
const dialogs = []
const navigations = []
const timers = []
const cookies = new Map([['token', 'old-token'], ['userid', '123'], ['t1', 'renewal-proof']])
let clearCount = 0
let requestHooks, responseHooks
const context = createContext({ setTimeout: fn => timers.push(fn), console })
const mock = exports => new SyntheticModule(Object.keys(exports), function () {
    for (const [key, value] of Object.entries(exports)) this.setExport(key, value)
}, { context })
async function load(file, dependencies = {}) {
    const module = new SourceTextModule(await readFile(file, 'utf8'), {
        context, identifier: file,
        importModuleDynamically: async key => {
            assert.equal(key, '../router/router')
            const router = mock({ default: { push: route => navigations.push(route.name) } })
            await router.link(() => {})
            await router.evaluate()
            return router
        },
    })
    await module.link(key => {
        assert.ok(dependencies[key], `Unexpected import: ${key}`)
        return dependencies[key]
    })
    await module.evaluate()
    return module
}
const auth = await load('src/utils/authFailure.js')
const { isAccountAuthFailure } = auth.namespace
assert.equal(isAccountAuthFailure({ error_code: 20018, status: 0 }, '/user/detail', 502), true)
assert.equal(isAccountAuthFailure({ errcode: '20018' }, '/user/playlist', 502), true)
assert.equal(isAccountAuthFailure({ code: '301' }, '/user/detail'), true)
assert.equal(isAccountAuthFailure({ data: { errmsg: '请先登录' } }, '/user/detail'), true)
for (const data of [{ status: 0, msg: 'ECONNRESET' }, { error_code: 20010 }, { errcode: 20028, error: '本次请求需要验证' }, { error_code: 203 }]) {
    assert.equal(isAccountAuthFailure(data, '/song/url', 502), false)
}
assert.equal(isAccountAuthFailure({}, '/user/detail', 401), true)
for (const url of ['/login/token', '/login/device', '/login/device/kick']) {
    assert.equal(isAccountAuthFailure({ error_code: 20018 }, url, 502), true)
}
assert.equal(isAccountAuthFailure({}, '/login/cellphone', 403), false)

const request = config => config
request.interceptors = {
    request: { use: (...hooks) => { requestHooks = hooks } },
    response: { use: (...hooks) => { responseHooks = hooks } },
}
const authority = mock({
    getCookie: key => cookies.get(key),
    isLogin: () => cookies.has('token') && cookies.has('userid'),
    updateStoredAuthCookies() {},
})
const module = await load('src/utils/request.js', {
    axios: mock({ default: { create: () => request } }),
    '../utils/authority': authority,
    '../store/pinia': mock({ default: {} }),
    '../store/libraryStore': mock({ useLibraryStore: () => ({ needTimestamp: [] }) }),
    '../store/userStore': mock({ useUserStore: () => ({}) }),
    './accountState': mock({ clearAccountScopedState: async () => { clearCount++; cookies.clear() } }),
    './loginDevices': mock({ buildKugouDeviceCookieString: () => 'KUGOU_API_GUID=device-guid' }),
    './authFailure': auth,
    './dialog': mock({ noticeOpen: text => notices.push(text), dialogOpen: (title, text, callback) => dialogs.push({ title, text, callback }) }),
})
const renewal = await requestHooks[0]({ url: '/login/token', params: {} })
assert.match(renewal.headers.Authorization, /token=old-token/)
assert.match(renewal.headers.Authorization, /t1=renewal-proof/)
assert.match(renewal.headers.Authorization, /KUGOU_API_GUID=device-guid/)
const login = await requestHooks[0]({ url: '/login/qr/check', params: {} })
assert.doesNotMatch(login.headers.Authorization, /token=|t1=/)

const oldRequest = await requestHooks[0]({ url: '/user/detail' })
const fail = (data, url = '/user/detail', status = 502, config = oldRequest) => ({ config: { ...config, url }, response: { status, data } })
const refused = fail({ status: 0, msg: { code: 'ECONNREFUSED', message: 'connect ECONNREFUSED 127.0.0.1:7890' } }, '/privilege/lite')
await assert.rejects(responseHooks[1](refused), error => error.isNetworkError && error.message === refused.response.data.msg.message)
await assert.rejects(responseHooks[1](fail({ error_code: 203, msg: '音质不可用' }, '/song/url')), error => !error.isNetworkError)
assert.equal(notices.length, 0)
const networkError = fail({ status: 0, msg: 'ECONNRESET' })
await assert.rejects(responseHooks[1](networkError), error => error === networkError)
assert.equal(clearCount, 0)
assert.equal(notices.length, 1)
notices.length = 0
await assert.rejects(responseHooks[1](fail({ error_code: 20018, status: 0 })))
await assert.rejects(responseHooks[1](fail({ error_code: 20018, status: 0 })))
assert.equal(clearCount, 1, 'parallel expired requests should clear the account only once')
assert.equal(notices.length, 0)
assert.equal(dialogs.length, 1)
assert.equal(dialogs[0].title, '登录状态已失效')
assert.match(dialogs[0].text, /已清除.*重新登录/)
dialogs[0].callback(false)
assert.equal(navigations.length, 0, 'cancel must leave the user logged out without redirecting')
dialogs[0].callback(true)
await new Promise(resolve => setImmediate(resolve))
assert.deepEqual(navigations, ['login'])
for (const fn of timers.splice(0)) fn()
cookies.set('token', 'new-token')
cookies.set('userid', '456')
const newRequest = await requestHooks[0]({ url: '/user/detail' })
assert.match(newRequest.headers.Authorization, /token=new-token/)
assert.doesNotMatch(newRequest.headers.Authorization, /old-token/)
const result = { status: 0, error_code: 20018 }
await assert.rejects(responseHooks[1](fail(result)))
assert.equal(clearCount, 1, 'late failures from the old session must not clear a new login')
dialogs[0].callback(true)
assert.equal(navigations.length, 1, 'a stale prompt must not redirect an already logged-in user')
assert.equal(responseHooks[0]({ config: newRequest, status: 200, data: result }), result)
assert.equal(clearCount, 2, 'HTTP 200 business failures must also invalidate the session')
for (const fn of timers.splice(0)) fn()
cookies.set('token', 'renewal-expired')
cookies.set('userid', '456')
const expiredRenewal = await requestHooks[0]({ url: '/login/token' })
await assert.rejects(responseHooks[1](fail(result, '/login/token', 502, expiredRenewal)))
assert.equal(clearCount, 3, 'explicit renewal authentication failures must clear the account')

const loginModule = await load('src/api/login.js', { '../utils/request': mock({ default: config => config }) })
const refresh = loginModule.namespace.refreshLoginToken()
assert.deepEqual(Object.keys(refresh.params), ['timestamp'], 'credentials must never appear in the logged renewal URL')
assert.equal(typeof refresh.params.timestamp, 'number', 'token renewal must bypass the API response cache')
assert.equal(module.namespace.default, request)

// Persist JSON renewal credentials even when the browser hides Set-Cookie.
const stored = new Map([['cookie:t1', 'existing-proof'], ['cookie:dfid', 'device-fingerprint']])
context.localStorage = { getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value), removeItem: key => stored.delete(key) }
context.document = { cookie: '' }
const realAuthority = await load('src/utils/authority.js', { 'js-cookie': mock({ default: { get() {} } }) })
realAuthority.namespace.updateStoredAuthCookies({ status: 1, data: { token: 'renewed-token', userid: 123, t1: undefined } })
assert.equal(stored.get('cookie:token'), 'renewed-token')
assert.equal(stored.get('cookie:userid'), '123')
assert.equal(stored.get('cookie:t1'), 'existing-proof')
assert.equal(stored.get('cookie:dfid'), 'device-fingerprint')
stored.set('cookie:vip_type', '1')
stored.set('cookie:vip_token', 'vip-token')
realAuthority.namespace.clearLoginCookies()
for (const key of ['token', 'userid', 't1', 'vip_type', 'vip_token']) assert.equal(stored.has(`cookie:${key}`), false)
assert.equal(stored.get('cookie:dfid'), 'device-fingerprint', 'logout must preserve device identity')

const sessionSource = await readFile('src/utils/accountSession.js', 'utf8')
const initializeSource = sessionSource.slice(sessionSource.indexOf('export async function initializeCurrentAccountSession'), sessionSource.indexOf('export async function applyLoginSession'))
const startupOrder = []
let active = true
let loggedIn = true
const startupContext = createContext({
    nextAccountSessionToken: () => 1, isAccountSessionTokenActive: () => active,
    isLogin: () => loggedIn, getCookie: key => key === 'token' ? 'old-token' : '123',
    clearAccountScopedState: async () => {}, invalidateNcmApiCookieCache() {},
    refreshLoginToken: async () => ({ status: 1, data: { token: 'new-token' } }),
    updateStoredAuthCookies: data => { assert.equal(data.data.token, 'new-token'); startupOrder.push('persist') },
    hydrateAccountSession: async () => { startupOrder.push('profile'); return {} },
    runDailyVipAutoClaim() {},
})
runInContext(initializeSource.replace('export async function', 'async function'), startupContext)
await runInContext('initializeCurrentAccountSession()', startupContext)
assert.deepEqual(startupOrder, ['persist', 'profile'])
startupOrder.length = 0
active = false
await runInContext('initializeCurrentAccountSession()', startupContext)
assert.deepEqual(startupOrder, [], 'a superseded startup must not overwrite another account with renewed credentials')
active = true
startupContext.refreshLoginToken = async () => { loggedIn = false; throw new Error('expired') }
await runInContext('initializeCurrentAccountSession()', startupContext)
assert.deepEqual(startupOrder, [], 'startup must stop account hydration after expiration cleanup')
console.log('account Auth renewal and expiration check passed')
