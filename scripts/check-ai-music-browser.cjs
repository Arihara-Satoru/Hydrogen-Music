const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

if (!process.versions.electron) {
  const { spawnSync } = require('node:child_process');
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const result = spawnSync(require('electron'), [__filename], { env, stdio: 'inherit', windowsHide: true });
  process.exit(result.status ?? 1);
}

const { app, BrowserWindow } = require('electron');
const { parse, compileScript, compileStyle } = require('@vue/compiler-sfc');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'src/components/AiMusicSettings.vue'), 'utf8');
const { descriptor } = parse(source);
const script = compileScript(descriptor, { id: 'ai-music-test', inlineTemplate: true }).content
  .replace(/import\s*\{([^}]+)\}\s*from\s*['"]vue['"];?/g, (_, names) => `const {${names.replace(/\bas\b/g, ':')}} = Vue;`)
  .replace('export default', 'window.AiMusicSettings =');
const style = compileStyle({ source: descriptor.styles[0].content, filename: 'AiMusicSettings.vue', id: 'ai-music-test', scoped: false });
assert.deepEqual(style.errors, []);
const vue = fs.readFileSync(require.resolve('vue/dist/vue.global.prod.js'), 'utf8');
const theme = fs.readFileSync(path.join(root, 'src/assets/css/theme.css'), 'utf8');

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1080, height: 900, show: false, webPreferences: { offscreen: true } });
  const runtimeErrors = [];
  win.webContents.on('console-message', details => {
    if (details.level === 'error') runtimeErrors.push(details.message);
  });
  try {
    await win.loadURL('about:blank');
    await win.webContents.executeJavaScript(`
      document.head.innerHTML = '<style>' + ${JSON.stringify(theme + '\n' + style.code + '\nbody{margin:0;padding:24px;background:var(--panel);color:var(--text);font:16px Arial,sans-serif;}')} + '</style>';
      document.body.innerHTML = '<div id="app"></div>';
      window.fixture = { enabled: false, allowWrites: false, running: false, error: '', endpoint: 'http://127.0.0.1:36531/mcp', recentTasks: [] };
      window.actions = [];
      window.windowApi = {
        getAiMusicState: async () => structuredClone(fixture),
        configureAiMusic: async options => { actions.push('configure'); Object.assign(fixture, options, {running: options.enabled}); return structuredClone(fixture); },
        rotateAiMusicToken: async () => { actions.push('rotate'); return structuredClone(fixture); },
        resumeAiMusicRequests: async () => { actions.push('resume'); fixture.circuit = null; return structuredClone(fixture); },
        getAiMusicConnection: async () => ({token:'mock-only-token', config:{mcp:{servers:{}}}})
      };
      ${vue}
      ${script}
      Vue.createApp(AiMusicSettings).mount('#app');
      void 0;
    `);
    await win.webContents.executeJavaScript('Vue.nextTick()');
    assert.equal(await win.webContents.executeJavaScript('document.querySelector(".ai-music-settings").open'), false, 'AI panel must start collapsed');
    const collapsedHeight = await win.webContents.executeJavaScript('document.querySelector(".ai-music-settings").getBoundingClientRect().height');
    assert(collapsedHeight < 120, 'collapsed panel must only occupy its heading row');
    await win.webContents.executeJavaScript('document.querySelector(".ai-panel-summary").click()');
    assert.equal(await win.webContents.executeJavaScript('document.querySelector(".ai-music-settings").open'), true);
    assert(await win.webContents.executeJavaScript('document.querySelector(".ai-music-settings").getBoundingClientRect().height') > collapsedHeight + 200, 'expanded panel must reveal settings');
    assert.equal(await win.webContents.executeJavaScript('document.querySelector("#ai-mcp-enabled").checked'), false);
    await win.webContents.executeJavaScript('document.querySelector("#ai-mcp-enabled").click(); Vue.nextTick()');
    await win.webContents.executeJavaScript('Vue.nextTick()');
    assert.equal(await win.webContents.executeJavaScript('document.querySelector("#ai-mcp-enabled").checked'), true);
    await win.webContents.executeJavaScript('document.querySelector("#ai-mcp-write").click(); Vue.nextTick()');
    await win.webContents.executeJavaScript('Vue.nextTick()');
    assert.equal(await win.webContents.executeJavaScript('document.querySelector("#ai-mcp-write").checked'), true);
    await win.webContents.executeJavaScript('[...document.querySelectorAll("button")].find(b=>b.textContent.includes("更换密钥")).click(); Vue.nextTick()');
    await win.webContents.executeJavaScript('Vue.nextTick()');
    assert((await win.webContents.executeJavaScript('actions')).includes('rotate'), 'template must access bound API instead of undefined _ctx.windowApi');
    await win.webContents.executeJavaScript(`fixture.circuit={reason:'模拟请求暂停'}; [...document.querySelectorAll('button')].find(b=>b.textContent.includes('刷新状态')).click(); Vue.nextTick()`);
    await win.webContents.executeJavaScript('Vue.nextTick()');
    await win.webContents.executeJavaScript(`document.querySelector('.ai-warning button').click(); Vue.nextTick()`);
    await win.webContents.executeJavaScript('Vue.nextTick()');
    assert((await win.webContents.executeJavaScript('actions')).includes('resume'));
    const beforeCollapse = await win.webContents.executeJavaScript('actions.length');
    await win.webContents.executeJavaScript('document.querySelector(".ai-panel-summary").click()');
    assert.equal(await win.webContents.executeJavaScript('document.querySelector(".ai-music-settings").open'), false);
    await win.webContents.executeJavaScript('document.querySelector(".ai-panel-summary").click()');
    assert.equal(await win.webContents.executeJavaScript('document.querySelector("#ai-mcp-enabled").checked && document.querySelector("#ai-mcp-write").checked'), true, 'folding must preserve service and permission states');
    assert.equal(await win.webContents.executeJavaScript('actions.length'), beforeCollapse, 'folding must not change backend settings');
    const output = path.join(root, 'output/ai-music-qa');
    fs.mkdirSync(output, { recursive: true });
    for (const mode of ['light', 'dark']) {
      for (const width of [1080, 640]) {
        win.setSize(width, 900);
        await win.webContents.executeJavaScript(`document.documentElement.classList.toggle('dark', ${mode === 'dark'}); new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`);
        const layout = await win.webContents.executeJavaScript(`(() => {
          const buttons=[...document.querySelectorAll('button')].filter(b=>b.getBoundingClientRect().width);
          return { overflow:document.documentElement.scrollWidth>innerWidth, buttons:buttons.map(b=>({height:b.getBoundingClientRect().height,text:b.textContent})) };
        })()`);
        assert.equal(layout.overflow, false, `${mode} ${width}: horizontal overflow`);
        assert(layout.buttons.every(b => b.height >= 32));
        fs.writeFileSync(path.join(output, `${mode}-${width}.png`), (await win.webContents.capturePage()).toPNG());
        await win.webContents.executeJavaScript('document.querySelector(".ai-panel-summary").click()');
        fs.writeFileSync(path.join(output, `${mode}-${width}-collapsed.png`), (await win.webContents.capturePage()).toPNG());
        await win.webContents.executeJavaScript('document.querySelector(".ai-panel-summary").click()');
      }
    }
    assert.deepEqual(runtimeErrors, [], 'no renderer errors');
    console.log('AI Music settings: 默认折叠、展开/收起状态保留、权限开关、密钥更换、熔断恢复及浅深色/窄窗布局检查通过；截图 output/ai-music-qa');
    win.destroy(); app.exit(0);
  } catch (error) { console.error(error); win.destroy(); app.exit(1); }
});
