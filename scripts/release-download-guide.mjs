import { readdirSync } from 'node:fs';

const [assetDirectory, repositoryUrl, tag] = process.argv.slice(2);
const assets = readdirSync(assetDirectory, { withFileTypes: true })
  .filter((entry) => entry.isFile() && !/\.blockmap$|^latest(?:-[\w-]+)?\.ya?ml$/i.test(entry.name))
  .map((entry) => entry.name)
  .sort();

const platforms = [
  ['Windows（x64）', [
    [/\.Setup\..*\.exe$/i, '**安装版（推荐）**：通过安装向导安装，可选择安装目录。'],
    [/\.exe$/i, '**便携版**：单个 EXE，下载后可直接运行。'],
    [/\.zip$/i, '**ZIP 压缩包**：完整解压后运行文件夹内的 `Hydrogen Music.exe`。'],
  ]],
  ['macOS', [
    [/-arm64\.dmg$/i, '**Apple 芯片（M 系列）**：适用于 Apple Silicon Mac。'],
    [/-x64\.dmg$/i, '**Intel 芯片**：适用于 Intel Mac。'],
    [/\.dmg$/i, '**DMG 安装包**：请按文件名选择对应的芯片架构。'],
  ]],
  ['Linux（x64）', [
    [/\.AppImage$/i, '**AppImage**：适合直接运行，首次使用需赋予执行权限。'],
    [/\.deb$/i, '**DEB**：适用于 Debian、Ubuntu、Linux Mint 等。'],
    [/\.rpm$/i, '**RPM**：适用于 Fedora、RHEL、openSUSE 等。'],
  ]],
  ['Android', [
    [/\.apk$/i, '**APK 安装包**：适用于 Android。'],
  ]],
  ['其他下载', [
    [/./, '请按文件名选择所需附件。'],
  ]],
];

const remaining = new Set(assets);
const downloadUrl = `${repositoryUrl}/releases/download/${encodeURIComponent(tag)}`;
const lines = ['', '## 下载指南', '', '按系统和芯片选择一个包即可。'];

for (const [platform, formats] of platforms) {
  const downloads = [];
  for (const [pattern, description] of formats) {
    for (const name of remaining) {
      if (!pattern.test(name)) continue;
      downloads.push(`- ${description} [\`${name}\`](${downloadUrl}/${encodeURIComponent(name)})`);
      remaining.delete(name);
    }
  }
  if (downloads.length) lines.push('', `### ${platform}`, '', ...downloads);
}

if (assets.length) {
  lines.push('', '> `latest*.yml` 和 `*.blockmap` 供自动更新使用。GitHub 生成的 `Source code` 压缩包是源码。手动安装无需下载这些文件。');
  console.log(lines.join('\n'));
}
