import axios from "axios";
import { getCookie, isLogin, updateStoredAuthCookies } from '../utils/authority'
import pinia from "../store/pinia";
import { useLibraryStore } from '../store/libraryStore'
import { useUserStore } from '../store/userStore'
import { clearAccountScopedState } from './accountState'
import { buildKugouDeviceCookieString } from './loginDevices'
import { isAccountAuthFailure } from './authFailure'

import { dialogOpen, noticeOpen } from "./dialog";

const libraryStore = useLibraryStore(pinia)

const request = axios.create({
    baseURL: 'http://127.0.0.1:36530',
    withCredentials: true,
    timeout: 20000,
});

const LOGIN_COOKIE_KEYS = ['token', 'userid', 'vip_type', 'vip_token', 't1']
const NETWORK_ERROR_CODES = new Set([
  'ERR_NETWORK', 'ECONNREFUSED', 'ECONNRESET', 'ECONNABORTED', 'ETIMEDOUT',
  'ENETUNREACH', 'EHOSTUNREACH', 'ENOTFOUND', 'EAI_AGAIN',
])

let cachedAuthCookieString = null
let kugouApiReadyPromise = null
let kugouApiStatus = null

function waitForKugouApiReady() {
  const api = globalThis.windowApi
  if (typeof api?.waitForKugouApiReady !== 'function') return Promise.resolve({ ready: true })
  if (!kugouApiReadyPromise) {
    kugouApiReadyPromise = api.waitForKugouApiReady()
      .then((status) => {
        kugouApiStatus = status
        return status
      })
      .catch((error) => {
        kugouApiReadyPromise = null
        kugouApiStatus = null
        throw error
      })
  }
  return kugouApiReadyPromise
}

function buildAuthCookieString(device, includeAccountCookies) {
  if (includeAccountCookies && cachedAuthCookieString === null) {
    cachedAuthCookieString = LOGIN_COOKIE_KEYS
      .map((key) => {
        const value = getCookie(key)
        return value ? `${key}=${value}` : ''
      })
      .filter(Boolean)
      .join(';')
  }

  const dfid = getCookie('dfid')
  const dfidCookie = dfid ? `dfid=${dfid}` : ''

  return [includeAccountCookies ? cachedAuthCookieString : '', dfidCookie, buildKugouDeviceCookieString(device)]
    .filter(Boolean)
    .join(';')
}

export function invalidateNcmApiCookieCache() {
  cachedAuthCookieString = null
}

export function getKugouApiDeviceIdentity() {
  return kugouApiStatus?.device || null
}

let autoLoggingOut = null

function matchesCurrentAccount(config) {
  const account = config?._hydrogenAccountSession
  return account && account.token === getCookie('token') && account.userid === getCookie('userid')
}

function triggerAutoLogout() {
  const sessionKey = JSON.stringify([getCookie('userid'), getCookie('token')])
  if (autoLoggingOut === sessionKey) return
  autoLoggingOut = sessionKey
  invalidateNcmApiCookieCache()

  void clearAccountScopedState().catch(error => {
    console.error('清理失效账号状态失败:', error)
  }).finally(() => {
    setTimeout(() => { if (autoLoggingOut === sessionKey) autoLoggingOut = null }, 1500)
  })

  const userStore = useUserStore(pinia)
  userStore.appOptionShow = false

  dialogOpen('登录状态已失效', '已清除失效的账号登录信息，请重新登录。是否现在前往登录页面？', confirmed => {
    if (!confirmed || isLogin()) return
    void import('../router/router').then(({ default: router }) => {
      if (!isLogin()) return router.push({ name: 'login' })
    }).catch(error => {
      console.error('打开重新登录页面失败:', error)
      noticeOpen('请点击右上角头像，选择账号登录', 3)
    })
  })
}

request.interceptors.request.use(async function (config) {
  const apiStatus = await waitForKugouApiReady()
  if (apiStatus?.ready === false) {
    const error = new Error(apiStatus.error || 'kugou-api-unavailable')
    error.config = config
    error.isNetworkError = true
    throw error
  }

  config.params = config.params || {}
  config.headers = config.headers || {}

  const requestUrl = config.url || ''
  const skipAuthCookie = (
    requestUrl.startsWith('/login/')
    && requestUrl !== '/login/token'
    && !requestUrl.startsWith('/login/device')
    && requestUrl !== '/login/qr/authorize'
  ) || requestUrl === '/captcha/sent'

  const authCookieString = buildAuthCookieString(apiStatus?.device, !skipAuthCookie && isLogin())
  config._hydrogenAccountSession = !skipAuthCookie && isLogin()
    ? { token: getCookie('token'), userid: getCookie('userid') }
    : null
  if (authCookieString) config.headers.Authorization = authCookieString

  if (libraryStore.needTimestamp.indexOf(config.url) != -1) {
    config.params.timestamp = new Date().getTime()
  }

  return config
}, function (error) {
  noticeOpen('发起请求错误', 2)
  return Promise.reject(error)
});

function persistSetCookieHeader(response) {
  const setCookieHeader = response?.headers?.['set-cookie']
  if (!setCookieHeader) return
  const cookies = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader]
  const cookieString = cookies.map(c => c.split(';')[0]).join('; ')
  if (cookieString && Object.keys(updateStoredAuthCookies({ cookie: cookieString })).length) {
    invalidateNcmApiCookieCache()
  }
}

request.interceptors.response.use(function (response) {
    if (matchesCurrentAccount(response?.config)) persistSetCookieHeader(response)
    const url = response?.config?.url || ''
    const data = response?.data

    if (isLogin() && matchesCurrentAccount(response?.config) && isAccountAuthFailure(data, url, response.status)) {
      triggerAutoLogout()
    }
    return data
  }, function (error) {
    const url = error?.config?.url || ''
    const status = error?.response?.status
    const data = error?.response?.data
    // 本地 API 把上游连接错误放在 msg 中，歌曲权限等业务错误也可能返回 502。
    if (NETWORK_ERROR_CODES.has(data?.msg?.code || error?.code)) error.isNetworkError = true
    const detail = data?.message || data?.msg || data?.errmsg || data?.error
    const msg = typeof detail === 'object' ? detail?.message : detail
    if (msg) error.message = String(msg)
    const authFailure = isAccountAuthFailure(data, url, status)
    if (authFailure && isLogin() && matchesCurrentAccount(error?.config)) {
      triggerAutoLogout()
    }

    const suppressGlobalNotice = url.startsWith('/listen/together/') || url === '/comment/music/send'
      || (error?.isNetworkError && (url === '/song/climax' || url === '/comment/count'
        || (url === '/comment/music' && error.config.params?.pagesize === 1)))
      || url === '/pc/diantai'
      || url === '/yueku/banner'
      || url === '/audio/match'
      || url === '/search'
      || url === '/comment/floor/send'
      || url === '/get/verify/info'
      || url === '/verify/user/info'
      || url === '/like'
      || url === '/playlist/tracks'
      || url === '/playlist/tracks/add'
      || url === '/playlist/tracks/del'
      || url === '/server/now'
      || url === '/youth/union/vip'
      || url === '/youth/month/vip/record'
      || url === '/youth/day/vip'
      || url === '/youth/day/vip/upgrade'
      || url === '/user/grade/info'
      || url === '/user/listen/report'
      || url === '/user/purchased/songs'
      || url === '/user/purchased/albums'
      || url === '/login/device'
      || url === '/login/device/kick'
      || url.startsWith('/song/url')
      || url === '/user/verify'
      || url === '/register/dev'
      || url === '/privilege/lite'
    if (!suppressGlobalNotice && !authFailure) {
      if (msg) noticeOpen(`请求错误：${msg}`, 2)
      else if (status) noticeOpen(`请求错误 (${status})`, 2)
      else noticeOpen('请求错误', 2)
    }
    return Promise.reject(error)
  });

export default request;
