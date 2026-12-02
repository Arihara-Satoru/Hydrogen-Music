<script setup>
import { onMounted, ref } from 'vue';

const state = ref(null);
const busy = ref(false);
const message = ref('');
const error = ref('');
const api = globalThis.windowApi;
const supported = typeof api?.getAiMusicState === 'function';

async function refresh() {
  if (!supported) return;
  try { state.value = await windowApi.getAiMusicState(); }
  catch (_) { error.value = '无法读取 AI 服务状态，请重新打开设置或检查应用日志。'; }
}

async function perform(action, success = '') {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  message.value = '';
  try {
    state.value = await action();
    if (state.value.error) error.value = state.value.error;
    else message.value = success;
  } catch (_) {
    error.value = '操作失败，请刷新状态后重试。';
  } finally { busy.value = false; }
}

function configure(key, value) {
  return perform(() => windowApi.configureAiMusic({
    enabled: state.value.enabled,
    allowWrites: state.value.allowWrites,
    [key]: value,
  }), '权限已立即保存。');
}

async function copyConnection(kind) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  message.value = '';
  try {
    const connection = await windowApi.getAiMusicConnection();
    const value = kind === 'token' ? connection.token : JSON.stringify(connection.config, null, 2);
    await navigator.clipboard.writeText(value);
    message.value = kind === 'token'
      ? '连接密钥已复制。请在 AI 客户端环境变量 HYDROGEN_MCP_TOKEN 中保存，不要粘贴到聊天或提交到仓库。'
      : 'MCP 配置已复制。它引用环境变量，不包含实际密钥。';
  } catch (_) { error.value = '复制失败，请检查剪贴板权限和服务状态。'; }
  finally { busy.value = false; }
}

const taskLabels = {
  queued: '排队中', running: '执行中', completed: '已核验完成', failed: '已停止',
  uncertain: '结果待核对', interrupted: '重启中断，待核对', cancelled: '已取消',
};
onMounted(refresh);
</script>

<template>
  <details class="ai-music-settings" aria-labelledby="ai-music-title">
    <summary class="ai-panel-summary"><h2 id="ai-music-title">AI 连接 · MCP</h2></summary>
    <p class="ai-description">让外部 AI 读取歌单、搜索歌曲，并在授权后创建新歌单。无需在播放器中配置模型。</p>
    <p v-if="!supported" role="status">当前运行的程序尚未提供 AI 服务，请使用包含此功能的新版本。</p>
    <p v-else-if="!state && !error" role="status">正在读取服务状态…</p>
    <template v-if="state">
      <div class="ai-option">
        <div><label for="ai-mcp-enabled">启用本机 MCP 服务</label><p>默认关闭，仅监听 127.0.0.1:36531，使用独立连接密钥。</p></div>
        <input id="ai-mcp-enabled" type="checkbox" :checked="state.enabled" :disabled="busy" @change="configure('enabled', $event.target.checked)">
      </div>
      <div class="ai-option">
        <div><label for="ai-mcp-write">允许 AI 新建歌单与添加歌曲</label><p>仅能向 AI 服务新建的歌单添加，不允许修改、删除原歌单。只连接信任的 AI 客户端。</p></div>
        <input id="ai-mcp-write" type="checkbox" :checked="state.allowWrites" :disabled="busy || !state.enabled" @change="configure('allowWrites', $event.target.checked)">
      </div>
      <div class="ai-status" role="status">
        <strong>{{ state.running ? '服务运行中' : '服务未运行' }}</strong>
        <code v-if="state.running">{{ state.endpoint }}</code>
        <span>{{ state.allowWrites ? '已授权歌单写入' : '只读权限' }} · 上游请求至少间隔 10 秒 · 每小时最多 120 次</span>
      </div>
      <p class="ai-description">限速与缓存只能降低风险，不能保证避开酷狗风控。遇到异常会暂停全部 AI 上游请求，需要你检查后手动恢复。</p>
      <div class="ai-actions">
        <button type="button" :disabled="busy || !state.running" @click="copyConnection('config')">复制 MCP 配置</button>
        <button type="button" :disabled="busy || !state.running" @click="copyConnection('token')">复制连接密钥</button>
        <button type="button" :disabled="busy || !state.running" @click="perform(() => api.rotateAiMusicToken(), '密钥已更换，旧连接密钥已失效，请重新复制。')">更换密钥</button>
        <button type="button" :disabled="busy" @click="refresh">刷新状态</button>
      </div>
      <details class="ai-help">
        <summary>如何连接与使用</summary>
        <ol>
          <li>开启服务，复制 MCP 配置到支持 Streamable HTTP 的 AI 客户端。</li>
          <li>复制连接密钥，在客户端进程的环境变量 <code>HYDROGEN_MCP_TOKEN</code> 中保存。配置中的变量引用语法为 OpenCode V2 格式，其他客户端请按其文档配置 Bearer 请求头。</li>
          <li>保持播放器运行并登录。可以说：“读取我喜欢，找出现场版并匹配原唱录音室版，先给我整理方案。”</li>
          <li>确认方案后再授权写入。相同任务使用相同 request_id，结果不确定时先人工核对，不要盲目重试。</li>
        </ol>
        <p>本版不提供播放控制、下载、删除或覆盖歌单。连接密钥不是酷狗账号密码，但持有它的客户端可以使用你开启的权限。</p>
      </details>
      <div v-if="state.circuit" class="ai-warning" role="alert">
        <p>{{ state.circuit.reason }}</p>
        <button type="button" :disabled="busy" @click="perform(() => api.resumeAiMusicRequests(), '已解除暂停；下一次请求仍受限速和预算约束。')">已检查登录与网络，恢复请求</button>
      </div>
      <details v-if="state.recentTasks?.length" class="ai-help">
        <summary>最近任务记录</summary>
        <ul class="ai-tasks">
          <li v-for="task in state.recentTasks" :key="task.id">
            <strong>{{ taskLabels[task.state] || task.state }}</strong>
            <span>{{ task.kind === 'create_playlist' ? '新建歌单' : '添加歌曲' }} · {{ task.result?.name || task.result?.playlistId || task.id.slice(0, 8) }}</span>
            <span v-if="task.error">{{ task.error.message }}</span>
          </li>
        </ul>
      </details>
    </template>
    <p v-if="error || state?.error" class="ai-warning" role="alert">{{ error || state.error }}</p>
    <p v-if="message" class="ai-feedback" role="status">{{ message }}</p>
  </details>
</template>

<style scoped>
.ai-music-settings { margin: 32px 0; padding: 24px 0; border-top: 1px solid var(--border); color: var(--text); text-align: left; }
.ai-panel-summary { padding: 0; }
.ai-panel-summary h2 { display: inline; margin: 0; font-size: 22px; }
.ai-music-settings[open] > .ai-panel-summary { margin-bottom: 12px; }
.ai-description, .ai-option p, .ai-help { font-size: 14px; line-height: 1.7; }
.ai-description { margin: 10px 0 18px; }
.ai-option { display: flex; justify-content: space-between; align-items: center; gap: 24px; padding: 16px 0; border-bottom: 1px solid var(--border); }
.ai-option label { font-weight: 600; }
.ai-option p { margin: 6px 0 0; }
input[type="checkbox"] { flex: none; width: 20px; height: 20px; accent-color: var(--text); cursor: pointer; }
.ai-status { display: flex; flex-direction: column; gap: 8px; margin-top: 20px; font-size: 14px; }
code { user-select: text; overflow-wrap: anywhere; font-size: 13px; }
.ai-actions { display: flex; flex-wrap: wrap; gap: 10px; margin: 18px 0; }
button { border: 1px solid var(--border); background: var(--layer); color: var(--text); padding: 9px 14px; font: inherit; font-size: 14px; cursor: pointer; white-space: nowrap; }
button:hover:not(:disabled) { background: var(--panel); }
button:active:not(:disabled) { transform: translateY(1px); }
button:disabled, input:disabled { opacity: .5; cursor: not-allowed; }
button:focus-visible, input:focus-visible, summary:focus-visible { outline: 2px solid var(--text); outline-offset: 4px; }
.ai-help { margin: 16px 0; }
summary { cursor: pointer; padding: 8px 0; font-weight: 600; }
ol { padding-left: 24px; }
li { margin: 8px 0; }
.ai-warning { border-left: 3px solid var(--text); padding: 12px 16px; background: var(--layer); font-size: 14px; line-height: 1.7; }
.ai-feedback { font-size: 14px; line-height: 1.7; }
.ai-tasks { list-style: none; padding: 0; }
.ai-tasks li { display: flex; flex-direction: column; gap: 5px; padding: 10px 0; }
@media (max-width: 768px) { .ai-option { gap: 12px; } .ai-actions { align-items: stretch; } .ai-actions button { flex: 1 1 auto; } }
</style>
