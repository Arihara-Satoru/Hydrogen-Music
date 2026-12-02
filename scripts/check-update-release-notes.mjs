import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/components/UpdateReleaseNotes.vue', import.meta.url), 'utf8');

// 1. 验证 autofocus 已移除，改由受控 focus 传入 preventScroll: true
assert.doesNotMatch(source, /<button[^>]+autofocus/i, '原生 autofocus 会导致浏览器不受控滚动，必须移除');
assert.match(source, /primaryAction\.value\?\.focus\(\{\s*preventScroll:\s*true\s*\}\)/, '必须使用 preventScroll: true 聚焦以避免容器滚动');
assert.match(source, /panelRef\.value\.scrollTop\s*=\s*0/, '挂载后必须确保 panel scrollTop 重置到顶部');

// 2. 验证容器垂直 flex 布局与高度约束
assert.match(source, /\.update-panel\s*\{[\s\S]*?display:\s*flex;[\s\S]*?flex-direction:\s*column;[\s\S]*?overflow:\s*hidden;/, 'update-panel 必须为 flex column 且 overflow: hidden');
assert.match(source, /\.update-header\s*\{[\s\S]*?flex-shrink:\s*0;/, 'update-header 必须 flex-shrink: 0');
assert.match(source, /\.update-layout\s*\{[\s\S]*?flex:\s*1;[\s\S]*?min-height:\s*0;[\s\S]*?overflow:\s*hidden;/, 'update-layout 必须 flex: 1 且 min-height: 0');

// 3. 验证信息展示区与更新日志滚动区约束
assert.match(source, /\.update-information\s*\{[\s\S]*?min-height:\s*0;[\s\S]*?height:\s*100%;[\s\S]*?overflow:\s*hidden;/, 'update-information 必须设置 min-height: 0, height: 100% 和 overflow: hidden');
assert.match(source, /\.release-notes\s*\{[\s\S]*?min-height:\s*0;[\s\S]*?height:\s*100%;[\s\S]*?overflow:\s*hidden;/, 'release-notes 必须设置 min-height: 0, height: 100% 和 overflow: hidden');
assert.match(source, /\.notes-scroll\s*\{[\s\S]*?min-height:\s*0;[\s\S]*?height:\s*100%;[\s\S]*?overflow-y:\s*auto;/, 'notes-scroll 必须在受控高度内纵向滚动');

// 4. 验证材质、动效与微交互关键实现
assert.match(source, /\.update-page\s*\{[\s\S]*?backdrop-filter:\s*blur\(12px\);/, '底层遮罩必须包含 blur(12px) 背景虚化');
assert.match(source, /\.update-panel\s*\{[\s\S]*?inset 0 1px 0/, '弹窗容器必须包含顶部 1px 微弱内高光边框');
assert.match(source, /@keyframes stage-glow-sweep/, '点阵背景必须包含缓慢微弱光晕扫过动效');
assert.match(source, /@keyframes uplink-enter[\s\S]*?@keyframes uplink-launch/, '圆圈内向上箭头必须包含入场与悬停冲出重置联动动效');
assert.match(source, /@keyframes uplink-radar-pulse[\s\S]*?@keyframes signal-bar-idle[\s\S]*?@keyframes transfer-rail-scan/, '静止态必须包含克制的环境微动效（雷达脉冲、信号条、传输导轨）');
assert.match(source, /SCRAMBLE_DURATION_MS\s*=\s*400/, 'HUD 字符自检解码时长应为约 400ms');
assert.match(source, /\.commit-tag\s*\{/, '更新日志末尾 commit hash 必须渲染为低对比度等宽标签');
assert.match(source, /transform:\s*scale\(0\.97\)/, '按钮点击必须具备 0.97 缩放反馈');

console.log('UpdateReleaseNotes layout, visual polish, and micro-interaction checks passed.');
