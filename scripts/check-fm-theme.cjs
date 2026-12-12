// Run: node scripts/check-fm-theme.cjs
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
app.disableHardwareAcceleration();
const { parse, compileScript, compileStyle } = require('@vue/compiler-sfc');
const root = path.resolve(__dirname, '..');
const { descriptor } = parse(fs.readFileSync(path.join(root, 'src/components/PersonalFM.vue'), 'utf8'));
const { descriptor: settings } = parse(fs.readFileSync(path.join(root, 'src/views/Settings.vue'), 'utf8'));
const layoutOption = settings.template.content.match(/<div class="option" v-if="userStore\.personalFMPage">\s*<div[^>]*id="personal-fm-layout-label"[\s\S]*?<Selector\s+id="personal-fm-layout"[\s\S]*?\/>\s*<\/div>\s*<\/div>/)?.[0];
const selector = parse(fs.readFileSync(path.join(root, 'src/components/Selector.vue'), 'utf8')).descriptor;
const selectorFactory = compileScript(selector, { id: 'fm-selector', inlineTemplate: true }).content
  .replace(/import \{([^}]+)\} from ['"]vue['"];?/g, (_, names) => `const {${names.replace(/ as /g, ': ')}} = Vue;`)
  .replace('export default', 'return');
assert.ok(layoutOption, 'Layout selector must be conditional on the FM page switch');
const layoutRender = require('@vue/compiler-dom').compile(layoutOption, { mode: 'function' }).code;
const storeSource = fs.readFileSync(path.join(root, 'src/store/userStore.js'), 'utf8');
const storeOptions = require('node:vm').runInNewContext(storeSource.replace(/^import .*;\s*/m, '').replace('export const useUserStore =', 'globalThis.options ='), { defineStore: (_id, options) => options, localStorage: {} });
assert.ok(storeOptions.persist.pick.includes('personalFMLayout'), 'Layout preference must be persisted');
const layoutLogic = descriptor.scriptSetup.content.match(/const isClassic = computed\([^\n]+/)[0];
const vue = fs.readFileSync(require.resolve('vue/dist/vue.global.prod.js'), 'utf8');
const render = require('@vue/compiler-dom').compile(descriptor.template.content, { mode: 'function' }).code;
const tiltLogic = descriptor.scriptSetup.content.slice(descriptor.scriptSetup.content.indexOf('const fmSceneRef ='), descriptor.scriptSetup.content.indexOf('// ponytail: this three-line view'));
const lyricLogic = descriptor.scriptSetup.content.slice(descriptor.scriptSetup.content.indexOf('const fmLyricLines ='), descriptor.scriptSetup.content.indexOf('const prevCandidateSong ='));
const modes = name => require('node:vm').runInNewContext(descriptor.scriptSetup.content.match(new RegExp(`const ${name} = Object\\.freeze\\((\\[[\\s\\S]*?\\])\\);`))[1]);
const cover = 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(root, 'src/assets/img/default-cover.svg')).toString('base64');
const css = ['reset', 'style', 'theme'].map(name =>
  fs.readFileSync(path.join(root, `src/assets/css/${name}.css`), 'utf8'));
for (const style of descriptor.styles) {
  const result = compileStyle({ source: style.content, filename: 'PersonalFM.vue', id: 'data-v-fm-check', scoped: style.scoped, preprocessLang: 'scss' });
  assert.deepEqual(result.errors, []);
  css.push(result.code);
}
// Sample settled colors, independently of the app's theme/button transitions.
css.push('*:not(.fm-lyric-line):not(.fm-lyric-line p) { transition: none !important; }');
css.push('.mainWindow { width: 100%; height: 100vh; } #preview { height: 100%; } #settings-preview { position: fixed; visibility: hidden; }');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1400, height: 900, webPreferences: { offscreen: true } });
  try {
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<style>${css.join('\n')}</style>
      <div class="mainWindow"><div id="preview"></div></div><div id="settings-preview"></div>`));
    await win.webContents.executeJavaScript(vue + '; void 0');
    await win.webContents.executeJavaScript(`
      const cover = ${JSON.stringify(cover)};
      const song = { id: 1, name: 'ワールドイズマイン (世界第一公主殿下)(Game Version)', ar: [{name: '初音ミク'}], al: {name: 'Project DIVA', picUrl: cover} };
      const noop = () => {};
      const userStore = Vue.reactive(${JSON.stringify(storeOptions.state())});
      const { computed } = Vue;
      ${layoutLogic}
      const state = Vue.reactive({
        isClassic,
        waterMotionEnabled: false, songId: 1, currentLyricIndex: 1, lyricsObjArr: [
          { time: 0, lyric: '沿着水光，慢慢靠近' },
          { time: 10, lyric: '让这一刻停留在耳边', tlyric: 'Let this moment linger' },
          { time: 20, lyric: '下一段旋律正在远处等你' },
          { time: 30, lyric: '把此刻交给音乐' },
        ],
        coverInterrupting: false, isPlaying: true, isPanelIntroActive: false, isPanelOutlineReady: true,
        loading: false, modeSwitching: false, modePanelOpen: true, selectedFmModeSummary: 'AI 推荐池',
        selectedFmMode: 'ai_pool', selectedFmSubmode: '0', currentSong: song, currentIndex: 0,
        currentSongArtists: song.ar, currentSongAlbum: song.al, playedSongs: [song], nextCandidateSong: song,
        isPrefetching: false, likeLoading: false, isCurrentSongLiked: false, showSongTranslation: true,
        coverTransitionName: 'fm-shift-neutral', FM_MODE_OPTIONS: ${JSON.stringify(modes('FM_MODE_OPTIONS'))},
        FM_SCENE_SUBMODE_OPTIONS: ${JSON.stringify(modes('FM_SCENE_SUBMODE_OPTIONS'))},
        coverTrackItems: [
          { key: 'left', role: 'left', song: null, isPlaceholder: true, placeholderText: 'NO PREV', clickable: false },
          { key: 'center', role: 'center', song, clickable: true },
          { key: 'right', role: 'right', song, clickable: true },
        ],
        getFmSongCover: () => cover, getSongDisplayName: song => song.name, getFmSongAlbumName: song => song.al.name,
        canOpenArtist: () => true, canOpenAlbum: () => true,
        toggleModePanel: noop, changeFmMode: noop, changeFmSubmode: noop, handleCoverSlotClick: noop, pinLeavingCover: noop,
        enterCover: (_item, done) => done(), leaveCover: (_item, done) => done(),
        openArtist: noop, openAlbum: noop, goPrev: noop, goNext: noop, trashSong: noop, likeSong: noop, refreshFM: noop,
      });
      const songId = Vue.toRef(state, 'songId'), currentSong = Vue.toRef(state, 'currentSong');
      const lyricsObjArr = Vue.toRef(state, 'lyricsObjArr'), currentLyricIndex = Vue.toRef(state, 'currentLyricIndex');
      ${lyricLogic}
      state.fmLyricLines = fmLyricLines;
      state.fmLyricStatus = fmLyricStatus;
      Vue.createApp({ __scopeId: 'data-v-fm-check', setup: () => {
        const {ref, onMounted, onActivated, onDeactivated, onUnmounted, watch} = Vue;
        const waterMotionEnabled = Vue.toRef(state, 'waterMotionEnabled');
        ${tiltLogic}
        state.fmSceneRef = fmSceneRef;
        state.stopFmTilt = stopFmTilt;
        return state;
      }, render: new Function('Vue', ${JSON.stringify(render)})(Vue) }).mount('#preview');
      const Selector = new Function('Vue', ${JSON.stringify(selectorFactory)})(Vue);
      Vue.createApp({components: {Selector}, setup: () => ({userStore}), render: new Function('Vue', ${JSON.stringify(layoutRender)})(Vue)}).mount('#settings-preview');
      void 0;
      `);
    assert.equal(await win.webContents.executeJavaScript('!!document.querySelector(".fm-mode-trigger")'), true, 'Actual FM template must render');
    win.webContents.debugger.attach('1.3');
    await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await win.webContents.debugger.sendCommand('DOM.enable');
    await win.webContents.debugger.sendCommand('CSS.enable');
    const { root: dom } = await win.webContents.debugger.sendCommand('DOM.getDocument');
    const { nodeId } = await win.webContents.debugger.sendCommand('DOM.querySelector', { nodeId: dom.nodeId, selector: '.fm-mode-trigger' });
    await win.webContents.debugger.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['focus', 'focus-visible'] });
    for (const dark of [false, true]) {
      for (const hue of [null, 0, 60, 240]) {
        const result = await win.webContents.executeJavaScript(`(() => {
          const root = document.documentElement;
          root.className = '${dark ? 'dark' : ''} ${hue === null ? '' : 'dynamic-theme'}';
          root.style.setProperty('--ambient-hue', '${hue ?? 210}');
          root.style.setProperty('--ambient-saturation', '70%');
          root.style.setProperty('--ambient-secondary-strength', '0.5');
          root.style.setProperty('--ambient-tertiary-strength', '0.25');
          root.style.setProperty('transition', 'none');
          const styles = selector => getComputedStyle(document.querySelector(selector));
          const rgba = value => value.match(/[\\d.]+/g).map(Number);
          const primary = [ '.fm-mode-btn.active', '.fm-submode-btn.active', '.fm-play-overlay'].map(selector => ({
            selector, bg: styles(selector).backgroundColor, text: styles(selector).color,
            child: styles(selector + ' :is(.mode-code, .mode-label, svg)').color,
          }));
          document.querySelector('.fm-mode-trigger').focus();
          return {
            primary,
            panelBg: styles('.fm-panel').backgroundColor, panelImage: styles('.fm-panel').backgroundImage,
            backdrop: styles('.mainWindow').backgroundImage,
            dossierAlpha: rgba(styles('.fm-dossier').backgroundColor)[3],
            reflection: styles('.fm-cover-reflection').pointerEvents,
            discMask: styles('.fm-cd').maskImage,
            discPlaying: document.querySelector('.personal-fm').classList.contains('fm-record-playing'),
            menuAlpha: rgba(styles('.fm-mode-dropdown').backgroundColor)[3],
            outline: styles('.fm-mode-trigger').outlineStyle,
            titleFont: styles('.fm-header h1').fontFamily,
            buttonRadius: styles('.fm-mode-trigger').borderRadius,
            dossierBorder: styles('.fm-dossier').borderTopStyle,
            statusMask: styles('.fm-status-strip').maskImage,
            mutedText: styles('.fm-status-strip small').color,
            normalText: styles('.fm-status-strip strong').color,
            decorations: ['.fm-panel', '.fm-cover-carousel'].filter(s => document.querySelector(s)).map(s => getComputedStyle(document.querySelector(s), '::before').content),
          };
        })()`);
        assert.equal(result.panelBg, 'rgba(0, 0, 0, 0)');
        assert.equal(result.panelImage, 'none');
        assert.equal(result.dossierAlpha, 0);
        assert.equal(result.reflection, 'none');
        assert.ok(result.discMask.includes('radial-gradient'));
        assert.ok(result.discPlaying);
        assert.ok(result.menuAlpha >= 0.9);
        assert.equal(result.outline, 'solid');
        assert.ok(result.titleFont.includes('SourceHanSansCN-Heavy'));
        assert.equal(result.buttonRadius, '0px');
        assert.equal(result.dossierBorder, 'solid');
        assert.equal(result.statusMask, 'none');
        assert.notEqual(result.mutedText, result.normalText);
        for (const button of result.primary) {
          assert.notEqual(button.bg, button.text, `${dark}/${hue}: ${button.selector} contrast`);
          assert.equal(button.text, button.child, `${dark}/${hue}: ${button.selector} child color`);
          assert.equal(button.bg, dark ? 'rgb(241, 243, 245)' : 'rgb(17, 18, 19)');
        }
        if (hue !== null) assert.ok(result.backdrop.includes('gradient'));
        assert.ok(result.decorations.every(content => content === 'none'));
        await win.webContents.debugger.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] });
        const hover = await win.webContents.executeJavaScript(`(() => {
          const el = document.querySelector('.fm-mode-trigger');
          return { bg: getComputedStyle(el).backgroundColor, text: getComputedStyle(el).color, child: getComputedStyle(el.querySelector('.mode-trigger-value')).color };
        })()`);
        assert.notEqual(hover.bg, hover.text);
        await win.webContents.debugger.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['focus', 'focus-visible'] });
        if (process.env.FM_THEME_PREVIEW_DIR && (hue === null || hue === 240)) {
          await win.webContents.debugger.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
          await win.webContents.executeJavaScript('state.modePanelOpen = false; Vue.nextTick().then(() => undefined)');
          await new Promise(resolve => setTimeout(resolve, 200));
          const image = await new Promise((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error('Preview did not paint')), 3000);
            win.webContents.once('paint', (_event, _rect, image) => { clearTimeout(timeout); resolve(image); });
            win.webContents.invalidate();
          });
          fs.mkdirSync(process.env.FM_THEME_PREVIEW_DIR, { recursive: true });
          assert.ok(!image.isEmpty(), 'Preview bitmap must be valid');
          fs.writeFileSync(path.join(process.env.FM_THEME_PREVIEW_DIR, `${dark ? 'dark' : 'light'}-${hue ?? 'default'}.png`), image.toPNG());
          await win.webContents.executeJavaScript('state.modePanelOpen = true; Vue.nextTick().then(() => undefined)');
          await win.webContents.debugger.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['focus', 'focus-visible'] });
        }
      }
    }
    const lyrics = await win.webContents.executeJavaScript(`(async () => {
      const original = state.lyricsObjArr;
      const read = () => ({ texts: fmLyricLines.value.map(row => row.lyric), active: fmLyricLines.value.filter(row => row.active).map(row => row.index), status: fmLyricStatus.value });
      const initial = read();
      state.currentLyricIndex = 2;
      await Vue.nextTick();
      const advanced = document.querySelector('[aria-current="true"]').textContent;
      state.currentLyricIndex = -1;
      const prelude = read();
      state.lyricsObjArr = [{lyric: 'first'}, {lyric: ''}, {lyric: 'third', tlyric: 'translation'}];
      state.currentLyricIndex = 1;
      const blank = read();
      state.songId = 2;
      const mismatch = read();
      state.songId = 1; state.lyricsObjArr = null;
      const pending = read();
      state.lyricsObjArr = [];
      const empty = read();
      state.lyricsObjArr = original; state.currentLyricIndex = 1;
      await Vue.nextTick();
      return {initial, advanced, prelude, blank, mismatch, pending, empty,
        actions: document.querySelectorAll('.action-btn').length,
        translation: !!document.querySelector('.fm-lyric-translation'),
        ripple: getComputedStyle(document.querySelector('.fm-water-surface'), '::before').animationName,
        reflection: getComputedStyle(document.querySelector('.fm-cover-reflection')).animationName};
    })()`);
    assert.deepEqual(lyrics.initial.active, [1]);
    assert.ok(lyrics.advanced.includes('下一段'));
    assert.deepEqual(lyrics.prelude.active, []);
    assert.deepEqual(lyrics.blank.active, [0]);
    assert.equal(lyrics.blank.texts.length, 2);
    assert.equal(lyrics.mismatch.texts.length, 0);
    assert.equal(lyrics.mismatch.status, '播放后显示歌词');
    assert.equal(lyrics.pending.status, '正在加载歌词…');
    assert.equal(lyrics.empty.status, '暂无歌词，静静听一会儿');
    assert.equal(lyrics.actions, 0);
    assert.ok(lyrics.translation);
    assert.equal(lyrics.ripple, 'none');
    assert.equal(lyrics.reflection, 'none');
    assert.equal(await win.webContents.executeJavaScript('getComputedStyle(document.querySelector(".fm-cover-reflection")).filter'), 'none');
    assert.equal(await win.webContents.executeJavaScript('getComputedStyle(document.querySelector(".fm-lyric-line")).transitionDuration'), '0s');
    assert.equal(await win.webContents.executeJavaScript('getComputedStyle(document.querySelector(".fm-cd")).animationName'), 'none');
    await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    const spin = await win.webContents.executeJavaScript('({name: getComputedStyle(document.querySelector(".fm-cd")).animationName, state: getComputedStyle(document.querySelector(".fm-cd")).animationPlayState})');
    assert.equal(await win.webContents.executeJavaScript('getComputedStyle(document.querySelector(".fm-water-surface")).backgroundImage.includes("repeating")'), false);
    assert.equal(await win.webContents.executeJavaScript('getComputedStyle(document.querySelector(".fm-cover-reflection")).animationName'), 'none');
    await win.webContents.executeJavaScript('state.waterMotionEnabled = true; Vue.nextTick().then(() => undefined)');
    const motion = await win.webContents.executeJavaScript(`(async () => {
      const before = document.querySelector('feOffset').dy.animVal;
      await new Promise(resolve => setTimeout(resolve, 180));
      const after = document.querySelector('feOffset').dy.animVal;
      state.currentLyricIndex = 3;
      await Vue.nextTick();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return {before, after, entering: !!document.querySelector('.fm-lyric-enter-active'),
        filter: getComputedStyle(document.querySelector('.fm-cover-reflection')).filter,
        duration: getComputedStyle(document.querySelector('.fm-lyric-line')).transitionDuration,
        highlightDuration: getComputedStyle(document.querySelector('.fm-lyric-line p')).transitionDuration};
    })()`);
    assert.ok(motion.after > motion.before, 'Water field must flow forward without reversing');
    const seam = await win.webContents.executeJavaScript(`(() => {
      const svg = document.querySelector('.fm-water-filter');
      svg.pauseAnimations();
      const sample = t => {
        svg.setCurrentTime(t);
        return [...document.querySelectorAll('feOffset')].map(node => node.dy.animVal);
      };
      const first = sample(0), middle = sample(4), last = sample(7.999), wrapped = sample(8.001);
      const mask = getComputedStyle(document.querySelector('.fm-cover-reflection')).maskImage;
      svg.unpauseAnimations();
      return {first, middle, last, wrapped, mask, stitched: document.querySelector('feTurbulence').getAttribute('stitchTiles')};
    })()`);
    assert.equal(seam.stitched, 'stitch');
    assert.ok(!seam.mask.includes('repeating'));
    for (const pair of [seam.first, seam.middle, seam.last, seam.wrapped]) assert.ok(Math.abs(pair[0] - pair[1] - 128) < .001);
    assert.ok(Math.abs(seam.last[0] - seam.wrapped[0] - 128) < .05, 'End/start must meet modulo one stitched tile');
    // Verify rendered pixels across the seam, rather than only checking animation attributes.
    await win.webContents.executeJavaScript('state.isPlaying = false; document.querySelector(".fm-water-filter").pauseAnimations(); Vue.nextTick().then(() => undefined)');
    await new Promise(resolve => setTimeout(resolve, 600));
    const frameAt = async time => {
      await win.webContents.executeJavaScript(`document.querySelector(".fm-water-filter").setCurrentTime(${time})`);
      await new Promise(resolve => setTimeout(resolve, 120));
      const bitmap = await new Promise(resolve => {
        win.webContents.once('paint', (_event, _rect, image) => resolve(image));
        win.webContents.invalidate();
      });
      return bitmap.toBitmap();
    };
    const delta = (a, b) => {
      assert.equal(a.length, b.length);
      let total = 0;
      for (let i = 0; i < a.length; i++) total += Math.abs(a[i] - b[i]);
      return total / a.length;
    };
    const startPixels = await frameAt(0), midPixels = await frameAt(4);
    const endPixels = await frameAt(7.999), nextPixels = await frameAt(8.001);
    const motionDelta = delta(startPixels, midPixels), seamDelta = delta(endPixels, nextPixels);
    assert.ok(motionDelta > .001, 'Reflection pixels must move');
    assert.ok(seamDelta < motionDelta * .2 + .001, `Loop seam must be visually continuous: seam ${seamDelta}, motion ${motionDelta}`);
    await win.webContents.executeJavaScript('document.querySelector(".fm-water-filter").unpauseAnimations()');
    assert.ok(motion.entering, 'Lyric window must animate incoming lines');
    assert.ok(motion.filter.includes('fm-water-distortion'));
    assert.ok(motion.duration.includes('0.48s'));
    assert.ok(motion.highlightDuration.includes('0.4s'));
    assert.equal(spin.name, 'fm-disc-spin');
    assert.equal(spin.state, 'running');
    const tilt = await win.webContents.executeJavaScript(`(async () => {
      const root = document.querySelector('.personal-fm');
      const read = () => ({yaw: root.style.getPropertyValue('--fm-pointer-yaw'), pitch: root.style.getPropertyValue('--fm-pointer-pitch'), left: getComputedStyle(document.querySelector('.fm-cover-carousel')).transform, right: getComputedStyle(document.querySelector('.fm-dossier')).transform});
      const move = async (x, y) => {
        window.dispatchEvent(new PointerEvent('pointermove', {clientX: x, clientY: y, pointerType: 'mouse'}));
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return read();
      };
      const center = await move(innerWidth / 2, innerHeight / 2);
      const edge = await move(innerWidth * 2, -innerHeight);
      window.dispatchEvent(new Event('blur'));
      const reset = read();
      state.waterMotionEnabled = false;
      await Vue.nextTick();
      const reduced = await move(0, 0);
      state.waterMotionEnabled = true;
      await Vue.nextTick();
      return {center, edge, reset, reduced, metadata: !!document.querySelector('.fm-info'), perspective: getComputedStyle(document.querySelector('.fm-main')).perspective};
    })()`);
    assert.equal(tilt.metadata, false);
    assert.equal(tilt.perspective, '1200px');
    assert.notEqual(tilt.center.left, tilt.center.right, 'Both planes must incline in opposite directions');
    assert.notEqual(tilt.center.left, tilt.edge.left, 'Pointer movement must affect 3D transform');
    assert.equal(tilt.edge.yaw, '4deg');
    assert.equal(tilt.edge.pitch, '3deg');
    assert.equal(tilt.reset.yaw, '0deg');
    assert.equal(tilt.reduced.yaw, '0deg');
    await win.webContents.executeJavaScript('state.isPlaying = false; Vue.nextTick().then(() => undefined)');
    assert.equal(await win.webContents.executeJavaScript('getComputedStyle(document.querySelector(".fm-cd")).animationPlayState'), 'paused');
    for (const width of [800, 390]) {
      win.setContentSize(width, 1000);
      await new Promise(resolve => setTimeout(resolve, 200));
      const layout = await win.webContents.executeJavaScript(`(() => {
        const main = document.querySelector('.fm-main');
        const disc = document.querySelector('.slot-center .fm-cd');
        return { tilt: getComputedStyle(document.querySelector('.fm-dossier')).transform, columns: getComputedStyle(main).gridTemplateColumns.split(' ').length, width: document.documentElement.scrollWidth, viewport: innerWidth, discRight: disc.getBoundingClientRect().right };
      })()`);
      assert.equal(layout.viewport, width);
      assert.equal(layout.columns, 1);
      assert.equal(layout.tilt, 'none');
      assert.ok(layout.width <= layout.viewport);
      assert.ok(layout.discRight <= layout.viewport);
    }
    if (process.env.FM_THEME_PREVIEW_DIR) {
      win.setContentSize(1400, 900);
      await new Promise(resolve => setTimeout(resolve, 300));
      await win.webContents.executeJavaScript('state.modePanelOpen = false; state.currentLyricIndex = 1; Vue.nextTick().then(() => undefined)');
      await win.webContents.debugger.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
      await new Promise(resolve => setTimeout(resolve, 1100));
      assert.equal(await win.webContents.executeJavaScript('document.querySelectorAll(".fm-lyric-leave-active").length'), 0, 'Departed lyric rows must be removed after their transition');
      const bitmap = await new Promise(resolve => {
        win.webContents.once('paint', (_event, _rect, image) => resolve(image));
        win.webContents.invalidate();
      });
      fs.writeFileSync(path.join(process.env.FM_THEME_PREVIEW_DIR, 'water-motion.png'), bitmap.toPNG());
    }
    win.setContentSize(1400, 900);
    const selection = await win.webContents.executeJavaScript(`(async () => {
      const originalSong = state.currentSong, originalHistory = state.playedSongs;
      const originalIndex = state.currentIndex;
      const selector = document.querySelector('#personal-fm-layout');
      const initial = {layout: selector.textContent.trim(), classic: state.isClassic};
      selector.click();
      await Vue.nextTick();
      const menu = document.getElementById(selector.getAttribute('aria-controls'));
      Array.from(menu.children).find(item => item.textContent.trim() === '经典界面').click();
      await Vue.nextTick();
      const classic = {
        selected: userStore.personalFMLayout,
        root: document.querySelector('.personal-fm').classList.contains('fm-layout-classic'),
        title: document.querySelector('.song-name').textContent,
        actions: document.querySelectorAll('.action-btn').length,
        lyrics: !!document.querySelector('.fm-lyrics'),
        water: !!document.querySelector('.fm-water-filter'),
        reflection: !!document.querySelector('.fm-cover-reflection'),
        song: state.currentSong === originalSong,
        history: state.playedSongs === originalHistory,
        index: state.currentIndex === originalIndex,
        tilt: document.querySelector('.personal-fm').style.getPropertyValue('--fm-pointer-yaw'),
      };
      userStore.personalFMPage = false;
      await Vue.nextTick();
      const hidden = !document.querySelector('#personal-fm-layout');
      userStore.personalFMPage = true;
      await Vue.nextTick();
      const restored = document.querySelector('#personal-fm-layout').textContent.trim();
      userStore.personalFMLayout = 'invalid';
      await Vue.nextTick();
      const fallback = !!document.querySelector('.fm-layout-modern .fm-lyrics');
      userStore.personalFMLayout = 'modern';
      await Vue.nextTick();
      const modern = {lyrics: !!document.querySelector('.fm-lyrics'), actions: document.querySelectorAll('.action-btn').length, song: state.currentSong === originalSong};
      userStore.personalFMLayout = 'classic';
      await Vue.nextTick();
      return {initial, classic, hidden, restored, fallback, modern};
    })()`);
    assert.equal(selection.initial.layout, '歌词水面（新版）');
    assert.equal(selection.initial.classic, false);
    assert.equal(selection.classic.selected, 'classic');
    assert.ok(selection.classic.root);
    assert.ok(selection.classic.title.includes('ワールドイズマイン'));
    assert.equal(selection.classic.actions, 4);
    for (const key of ['lyrics', 'water', 'reflection']) assert.equal(selection.classic[key], false);
    for (const key of ['song', 'history', 'index']) assert.ok(selection.classic[key], `Layout change must preserve ${key}`);
    assert.equal(selection.classic.tilt, '0deg');
    assert.ok(selection.hidden);
    assert.equal(selection.restored, '经典界面');
    assert.ok(selection.fallback);
    assert.ok(selection.modern.lyrics && selection.modern.song);
    assert.equal(selection.modern.actions, 0);
    for (const dark of [false, true]) {
      await win.webContents.executeJavaScript(`document.documentElement.className = '${dark ? 'dark' : ''}'; state.modePanelOpen = true; Vue.nextTick().then(() => undefined)`);
      const classic = await win.webContents.executeJavaScript(`(() => {
        const styles = selector => getComputedStyle(document.querySelector(selector));
        return {bg: styles('.fm-panel').backgroundImage, selected: styles('.fm-mode-btn.active').backgroundColor, title: styles('.song-name').color, mainColumns: styles('.fm-main').gridTemplateColumns.split(' ').length};
      })()`);
      assert.ok(classic.bg.includes('gradient'), 'Classic panel must retain its original backdrop');
      assert.equal(classic.selected, dark ? 'rgb(255, 255, 255)' : 'rgb(255, 250, 0)');
      assert.equal(classic.mainColumns, 2);
      if (process.env.FM_THEME_PREVIEW_DIR) {
        await win.webContents.executeJavaScript('state.modePanelOpen = false; Vue.nextTick().then(() => undefined)');
        await new Promise(resolve => setTimeout(resolve, 200));
        fs.writeFileSync(path.join(process.env.FM_THEME_PREVIEW_DIR, `classic-${dark ? 'dark' : 'light'}.png`), (await win.webContents.capturePage()).toPNG());
      }
    }
    for (const width of [800, 390]) {
      win.setContentSize(width, 1000);
      await new Promise(resolve => setTimeout(resolve, 200));
      const layout = await win.webContents.executeJavaScript(`({columns: getComputedStyle(document.querySelector('.fm-main')).gridTemplateColumns.split(' ').length, width: document.documentElement.scrollWidth, viewport: innerWidth})`);
      assert.equal(layout.columns, 1);
      assert.ok(layout.width <= layout.viewport, 'Classic layout must fit narrow windows');
    }
    console.log('FM theme check passed: modern/classic layouts, settings visibility and retained selection, shared song/history, light/dark and dynamic colors, lyrics, bounded tilt, seamless water, reduced motion, and 800/390px layouts.');
  } finally {
    win.destroy();
  }
}).then(() => app.quit()).catch(error => { console.error(error); app.exit(1); });
