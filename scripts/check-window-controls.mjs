import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { mock } from 'node:test';
import { installPlayerWindow } from '../src/electron/playerWindow.js';

const appVue = readFileSync(new URL('../src/App.vue', import.meta.url), 'utf8');
const homeVue = readFileSync(new URL('../src/views/Home.vue', import.meta.url), 'utf8');
const windowControlVue = readFileSync(new URL('../src/components/WindowControl.vue', import.meta.url), 'utf8');

// 1. 验证 dragBar 与 window-control 层级高于常规页面内容（1000）
const dragBarMatch = appVue.match(/\.dragBar\s*\{[\s\S]*?z-index:\s*(\d+);[\s\S]*?\.window-control\s*\{[\s\S]*?z-index:\s*(\d+);/);
assert.ok(dragBarMatch, 'App.vue 中必须包含 dragBar 与 window-control 的 z-index 规则');
const dragBarZIndex = Number(dragBarMatch[1]);
const windowControlZIndex = Number(dragBarMatch[2]);
assert.ok(dragBarZIndex > 1000, `dragBar 的 z-index (${dragBarZIndex}) 必须大于 1000，以防被内容遮挡`);
assert.ok(windowControlZIndex > 1000, `window-control 的 z-index (${windowControlZIndex}) 必须大于 1000，以防被内容遮挡`);

// 2. 验证 home-header 透明区域不阻挡点击，内部路由区接收点击
assert.match(
  homeVue,
  /\.home-header\s*\{[\s\S]*?pointer-events:\s*none;[\s\S]*?\.header-router\s*\{[\s\S]*?pointer-events:\s*auto;/,
  'home-header 必须 pointer-events: none，header-router 必须 pointer-events: auto，防止透明空白区遮挡窗口控件',
);

// 3. 验证 WindowControl 防止拖拽拦截与双击击穿
assert.match(windowControlVue, /@dblclick\.stop/, 'WindowControl 根节点必须阻断双击冒泡');
assert.match(windowControlVue, /-webkit-app-region:\s*no-drag;/, 'WindowControl 必须显式声明 no-drag');
assert.match(windowControlVue, /svg\s*\{[\s\S]*?pointer-events:\s*none;/, 'WindowControl 中的 svg 必须 pointer-events: none 确保按钮容器稳定接收点击');

// 副屏在主屏左侧，工作区还要扣除顶部任务栏。用虚拟时间覆盖原生 move 同步重入。
const area = { x: -1600, y: 40, width: 1600, height: 900 };
const desktop = { x: -1350, y: 110, width: 1100, height: 700 };
let bounds = desktop, pointer = { x: 10, y: 10 }, pinned = false, hidden = false;
let slide, shape, reduced = false;
let skipTaskbar = false;
const systemPreferences = { getAnimationSettings: () => ({ prefersReducedMotion: reduced }) };
const screen = Object.assign(new EventEmitter(), {
  getDisplayMatching: () => ({ workArea: area }), getCursorScreenPoint: () => pointer,
});
const webContents = Object.assign(new EventEmitter(), {
  ipc: new EventEmitter(), mainFrame: {}, executeJavaScript: async () => bounds.width + 12,
  send(channel, x, y, duration) {
    assert.equal(channel, 'player-edge-slide');
    slide = { x, y, duration };
  },
});
const win = Object.assign(new EventEmitter(), {
  webContents, isVisible: () => true, isDestroyed: () => false, isMinimized: () => false,
  isMaximized: () => false, isFullScreen: () => false, getBounds: () => bounds, getNormalBounds: () => bounds,
  getContentSize: () => [bounds.width - 1, bounds.height],
  setBounds(next) { bounds = next; this.emit('resize'); },
  setPosition(x, y) { bounds = { ...bounds, x, y }; this.emit('move'); },
  setAlwaysOnTop(value) { pinned = value; },
  setSkipTaskbar(value) { skipTaskbar = value; },
  setShape(rects) { shape = rects[0]; hidden = !!shape; },
  setWindowButtonVisibility() {}, setIgnoreMouseEvents(value) { hidden = value; }, setOpacity() {},
});
mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'] });
try {
  installPlayerWindow(win, { screen, systemPreferences });
  win.emit('show');
  mock.timers.tick(200);
  const toggle = mini => webContents.ipc.emit('set-mini-player', { senderFrame: webContents.mainFrame }, mini);
  toggle(true);
  assert.deepEqual([bounds.width, bounds.height], [460, 84]);
  mock.timers.tick(200);
  assert.equal(skipTaskbar, process.platform === 'win32');
  for (const [x, y, targetX, targetY] of [
    [-960, 47, -960, 40], [-960, 850, -960, 856], [-1595, 450, -1600, 450], [-465, 450, -460, 450],
  ]) {
    win.setPosition(x, y);
    mock.timers.tick(200);
    mock.timers.tick(200);
    await Promise.resolve();
    assert.deepEqual([bounds.x, bounds.y], [targetX, targetY]);
    assert.ok(pinned && !hidden);
    mock.timers.tick(1400);
    assert.ok(slide.duration > 0);
    mock.timers.tick(110);
    if (process.platform !== 'darwin') {
      const span = slide.x ? shape.width : shape.height;
      assert.ok(span > 5 && span < (slide.x ? bounds.width : bounds.height), 'fold includes intermediate frames');
    }
    mock.timers.tick(170);
    assert.ok(hidden);
    pointer = { x: targetX + (x === -465 ? 458 : 2), y: targetY + (y === 850 ? 82 : 2) };
    mock.timers.tick(75);
    assert.ok(slide.x === 0 && slide.y === 0 && slide.duration > 0);
    mock.timers.tick(215);
    assert.ok(!hidden, 'hover reveals without a click');
    pointer = { x: 10, y: 10 };
    mock.timers.tick(700);
    mock.timers.tick(110);
    assert.ok(hidden);
    win.setPosition(-1100, 420);
    mock.timers.tick(1800);
    assert.ok(!pinned && !hidden, 'drag away cancels every pending fold');
  }
  reduced = true;
  win.setPosition(area.x, 255);
  mock.timers.tick(200);
  mock.timers.tick(1500);
  assert.ok(hidden && !slide.duration, 'reduced motion skips the slide');
  toggle(false);
  assert.ok(!hidden && !pinned && !slide.duration, 'expand cancels the edge clip immediately');
  assert.deepEqual(bounds, desktop);
  mock.timers.tick(200);
  assert.equal(skipTaskbar, false);
  const resized = { ...desktop, width: 920, height: 590 };
  win.setBounds(resized);
  toggle(true);
  toggle(false);
  assert.deepEqual(bounds, resized, 'immediate mini toggle restores the latest size');
  win.setBounds({ ...resized, width: 700 });
  mock.timers.tick(200);
  toggle(true);
  toggle(false);
  assert.deepEqual(bounds, resized, 'a 699px content area is still compact');
  win.setPosition(area.x, area.y);
  mock.timers.tick(2000);
  assert.ok(!pinned && !hidden, 'ordinary windows do not auto-hide');
  win.emit('closed');
  assert.equal(screen.listenerCount('display-removed'), 0);
} finally {
  mock.timers.reset();
}
console.log('Window control hitbox, layering, mini player restore and edge auto-hide checks passed.');
