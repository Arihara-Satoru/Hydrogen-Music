import assert from 'node:assert/strict';
import { normalizeReleaseNotes, splitReleaseNoteCommit } from '../src/utils/releaseNotes.mjs';

assert.deepEqual(
  normalizeReleaseNotes('## 更新日志\n- 新增本地音乐搜索\n- 修复 [`abc1234`](https://example.com) 崩溃'),
  [{ version: '', notes: ['新增本地音乐搜索', '修复 abc1234 崩溃'] }],
);

assert.deepEqual(
  splitReleaseNoteCommit('chore(发布): 更新版本至 0.7.9 并记录变更 (92080d0)'),
  { text: 'chore(发布): 更新版本至 0.7.9 并记录变更', commitHash: '92080d0' },
);

assert.deepEqual(
  splitReleaseNoteCommit('优化界面动效与交互反馈'),
  { text: '优化界面动效与交互反馈', commitHash: '' },
);

assert.deepEqual(
  splitReleaseNoteCommit('修复播放异常 (Windows)'),
  { text: '修复播放异常 (Windows)', commitHash: '' },
);

assert.deepEqual(
  normalizeReleaseNotes('<h2>更新日志</h2><ul><li>优化启动速度</li><li>修复播放异常 &amp; 卡顿</li></ul>'),
  [{ version: '', notes: ['优化启动速度', '修复播放异常 & 卡顿'] }],
);

assert.deepEqual(
  normalizeReleaseNotes('## 更新日志\r\n- 优化启动速度\r\n\r\n## 下载指南\r\n### Windows\r\n- 安装包'),
  [{ version: '', notes: ['优化启动速度'] }],
);

assert.deepEqual(
  normalizeReleaseNotes('<h2>更新日志</h2><li>优化启动速度</li><h2>下载指南</h2><h3>Windows</h3><li>安装包</li>'),
  [{ version: '', notes: ['优化启动速度'] }],
);

assert.deepEqual(
  normalizeReleaseNotes([{ version: '0.7.0', note: '- 新增功能' }, { version: '0.6.9', note: '' }]),
  [{ version: '0.7.0', notes: ['新增功能'] }],
);

assert.deepEqual(normalizeReleaseNotes(null), []);
assert.deepEqual(
  normalizeReleaseNotes('<script>ignored()</script><li>保留内容 &#99999999;</li>'),
  [{ version: '', notes: ['保留内容 �'] }],
);
console.log('release notes normalization checks passed');
