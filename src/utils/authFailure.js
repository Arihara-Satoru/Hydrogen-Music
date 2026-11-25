// KuGou 的业务失败也会由本地 API 映射为 HTTP 502，不能只判断 HTTP 状态。
export function isAccountAuthFailure(data, url = '', status) {
    const accountLoginApi = url === '/login/token' || url === '/login/device' || url === '/login/device/kick'
    if ((url.startsWith('/login/') && !accountLoginApi) || url === '/captcha/sent') return false
    if (status === 401 || status === 403) return true
    const code = Number(data?.error_code ?? data?.errcode ?? data?.code)
    if (code === 301 || code === 20018) return true
    const text = [data?.msg, data?.message, data?.errmsg, data?.error, data?.error_msg, data?.data?.errmsg]
        .filter(value => typeof value === 'string').join(' ')
    return /需要登录|请先登录|登录(?:状态)?已?(?:失效|过期)|not\s*login|invalid\s*(?:session|token)|token\s*(?:expired|invalid)/i.test(text)
}
