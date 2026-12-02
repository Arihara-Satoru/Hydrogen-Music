<p align="center">
  <img src="img/icon.png" width="96" alt="Hydrogen Music 图标" />
</p>

<h1 align="center">Hydrogen Music · 酷狗概念版</h1>

<p align="center">
  一款基于 Electron 与 Vue 构建的跨平台音乐播放器<br />
  接入酷狗概念版曲库，融合动态封面取色与战术工业风界面
</p>

<p align="center">
  <a href="#-功能特性">功能特性</a> ·
  <a href="#近期更新">近期更新</a> ·
  <a href="#-界面展示">界面展示</a> ·
  <a href="#%EF%B8%8F-下载安装">下载安装</a> ·
  <a href="#-本地开发">本地开发</a>
</p>

![Hydrogen Music 首页](img/首页展示.png)

## 项目说明

本项目基于 [Hydrogen-Music](https://github.com/ldx123000/Hydrogen-Music) 修改而来。感谢原作者的创意与付出。

本项目将主要后端能力切换至 [**酷狗概念版**](https://github.com/MakcRe/KuGouMusicApi)，并在原有设计基础上继续完善播放、漫游、桌面歌词、音乐视频等功能。

这不是原版功能的完整迁移：部分能力已经完成适配，部分能力受现有接口限制只能提供有限支持。如原作者认为本项目存在不妥之处，请联系仓库维护者处理。

## 近期更新

当前版本 **0.7.8**，完整版本记录见 [CHANGELOG.md](CHANGELOG.md)。近期重点包括：

- **本地实时响度均衡**：统一使用 AudioWorklet 分析正在播放的音频，自动补偿音量、收敛强弱差异并保护峰值，无需额外下载或扫描整首歌曲。
- **渐进式听歌识曲**：识别电脑正在播放的音乐，约 3 / 6 / 10 秒分阶段尝试，命中候选后提前结束；支持播放、收藏、搜索与本地历史管理。
- **播放列表与收藏体验**：播放列表采用战术工业风排版，展开时定位当前歌曲；底部播放栏可快捷喜欢，歌单写入后即时更新并提示重复添加。
- **动态背景与性能**：改进封面取色、中性灰回退和氛围光；播放页模糊背景使用小画布预渲染与双缓冲交叉淡化，减少切歌闪白与渲染开销。
- **日常交互打磨**：优化大歌单读取与喜欢状态同步、偏好及黑名单设置排版，修复双击播放误选文字、导航误拖拽和音质信息对齐等问题。

## 🌟 功能特性

- **账号与曲库**：支持酷狗账号登录，推荐使用酷狗 APP 扫码登录；支持歌曲、歌单、专辑、歌手与 MV 等内容
- **播放与歌词**：支持歌曲播放、歌词展示、歌曲下载及歌词/评论面板切换；支持 0.5×–2.0× 倍速与副歌区间高亮（有对应数据时）
- **响度均衡**：可选的本地实时音量补偿与峰值保护，默认关闭；不依赖上游响度元数据
- **歌单与喜欢**：支持播放栏快捷喜欢、收藏状态同步与歌单添加查重，优化大歌单分页读取和搜索缓存
- **AI 连接（MCP）**：可选开启本机服务，让外部 AI 读取歌单、搜索歌曲，并在独立授权后新建歌单、去重添加与核验；默认关闭，不修改原歌单，详见 [连接与安全说明](docs/ai-music-mcp.md)
- **听歌识曲**：顶部搜索旁可识别电脑声音，支持结果播放、收藏、搜索与本地识别记录；系统内录能力依操作系统而定
- **云盘音乐**：支持读取、上传、删除、播放和下载云盘歌曲
- **私人漫游**：接入酷狗私人 FM，支持推荐模式切换、喜欢、不喜欢与上一首/下一首操作
- **听歌偏好**：支持推荐偏好调整，以及歌曲、歌手黑名单管理
- **一起听**：支持众乐房与自习室的房间发现、创建、房间号加入、同步收听、成员和聊天；众乐房支持点歌与房主管理
- **塞壬唱片**：内置 Monster Siren 音乐专区，支持专辑浏览、搜索、播放与深浅色模式
- **音乐视频**：支持音乐视频背景及沉浸式播放界面
- **桌面歌词**：支持拖动、锁定、尺寸调整、当前/下一句显示和歌词来源切换，并提供完整与精简两种界面
- **电台与频道**：支持收听已收藏的电台节目
- **外观设置**：支持浅色/深色主题、封面动态取色与氛围光；私人漫游可切换歌词水面与经典界面
- **快捷键**：支持自定义应用内快捷键与全局快捷键
- **启动与更新**：提供五种可选启动动画与实时预览，支持应用更新检查、更新日志及适用安装包的下载安装流程
- **跨平台安装**：提供 Windows、macOS（Apple Silicon/Intel）和 Linux x64 安装包

## ⚠️ 当前限制

- **云盘**：酷狗概念版后端暂未提供云盘详情接口
- **评论**：目前以浏览为主，暂不支持发送、回复、点赞等互动操作
- **收藏**：专辑收藏、收藏专辑列表等部分能力暂未开放
- **歌单**：部分旧版歌单编辑与操作能力尚未适配
- **音频后端**：HiFi 输出与 MPV 后端暂未移植
- **旧后端**：旧版网易云相关能力不再作为主要后端维护

歌曲播放、下载及可用音质仍取决于版权、账号权限与上游接口状态；接入相关功能不代表可以绕过平台限制。

## 功能使用说明

### 蓝牙歌词

在 Windows 中连接蓝牙设备并将其设为音频输出。确认设备能显示电脑播放的歌名后，打开 Hydrogen Music 的 **设置 → 音乐 → 蓝牙歌词**，播放一首有时间轴歌词的歌曲。

开启后，设备的歌名栏会尝试逐句显示原文歌词，Windows 媒体面板也会使用同一标题。关闭、暂停或没有同步歌词时会恢复歌名。功能默认关闭，开关会记住，播放器内的歌名不变。

是否显示、刷新速度和可显示的字数取决于 Windows 的蓝牙传输及设备。若 Windows 媒体面板在换句、设备却不更新，说明系统到设备的链路未能显示这些标题更新。

### 响度均衡

在设置中开启 **响度均衡** 后，播放器会在本地实时分析音频，尽量减小不同歌曲及强弱段落之间的音量差异。生效时，歌词面板音质信息附近会显示提示角标。

- 默认关闭；开启后，正常播放与无缝播放使用同一套处理算法，音量滑块仍独立控制最终输出。
- 起音先使用保守音量，再根据有效声音快速校准；稳定测试音约 1.2 秒内完成校准，实际歌曲受前奏、静音和动态变化影响，不保证固定时间收敛。
- 不额外下载歌曲，不调用 FFmpeg 扫描全曲，也不依赖酷狗返回的响度字段。实时分析不可用时退回保守音量保护，并不显示均衡生效角标。
- 这是实时响度估算与采样峰值保护，不是离线全曲标准化或真峰值限制器，不能保证每首歌、每次跳转的第一瞬间完全同响。

算法、旧设置迁移及验证方式见 [响度均衡实现说明](docs/loudness-normalization.md)。

### 一起听使用说明

登录酷狗概念版账号后，点击顶部 **一起听**，选择众乐房或自习室。可以浏览推荐房间、输入房间号加入，或从当前酷狗播放队列选择歌曲创建房间。公开众乐房需要关联频道；可搜索频道后点击“在此创建”。

- 加入后切换页面仍会同步收听，点击“一起听”可返回房间。房主通过底部播放器控制众乐房，听众可单独暂停自己的收听。
- 离开后恢复个人队列并保持暂停；网络异常时可重试离开，或使用“断开本地连接”。
- 房间状态通过 HTTP 定期同步，存在数秒延迟。歌曲仍受当前账号播放权限限制；房间返回加密 KGS 地址时，使用已有账号授权音源接口解析同一首歌曲。
- 自习室按当前后端能力提供配置、歌单、成员、聊天和跟随播放，暂不提供后端尚未实现的自习室点歌操作。

相关检查：`pnpm run check:listen-together`。

### 听歌识曲使用说明

点击顶部搜索旁的 **识曲**，再点击 **开始识别**，识别浏览器、视频或其他应用正在播放的电脑声音。当前暂不提供麦克风 / 音频输入模式。采用渐进式识曲：约 3 秒开始尝试，无匹配时继续聆听，在约 6 秒、最多约 10 秒时使用更长片段识别；找到候选后提前停止，不必每次等满 10 秒。这不是服务端流式识别，也不保证 3 秒出结果。

打开面板不会自动录音；取消或关闭会停止后续采集及请求。期间可能多次上传累计音频片段至酷狗，累计上传量可能超过单次 10 秒音频；已发送的音频无法撤回。应用不将原始录音写入本地文件，也不保存或上传屏幕画面；最近识别记录仅保存歌曲信息，可手动清空。

- **Windows**：电脑声音使用系统回环采集，不申请麦克风访问权限。
- **macOS**：首次使用需允许屏幕 / 系统音频录制。macOS 14.2 及以上使用系统音频权限；旧版本的内录能力受限。开发模式下权限可能属于启动 Electron 的终端或 IDE。
- **Linux**：系统内录取决于桌面、PipeWire / PulseAudio 和设备配置；无法获取音频时请检查系统内录支持情况，当前不提供其他输入模式。
- 请让待识别音乐单独播放，避免播放器自身或其他音频干扰。识别不支持离线，也不保证哼唱、翻唱或变速片段的匹配；结果播放仍受账号权限限制。
- 三平台共用界面与采样流程，**系统内录尚需不同平台实机反馈验证**。报告问题时请附应用版本、系统版本、音频来源、设备及错误提示，不要公开录音或账号凭据。

<details>
  <summary>识别策略与验证范围</summary>

一次连续采集最多约 10 秒，同时最多一个请求、总计最多三次；慢请求会跳过过期阶段，整次渐进识别（采集开始后）最多等待约 30 秒。网络错误或限流会明确报错，不会被当成无匹配连续重试。连续采样能力不可用时，会明确提示改用完整片段识别，不改变音频来源。

相关检查：`pnpm run check:audio-recognition`。

渐进策略曾使用官方公开音源的 `Renegade`（0 秒、30 秒起点）和 `Radiant`（30 秒起点）分别测试 3 / 6 / 10 秒 PCM，首个候选均返回对应歌曲；构建后的 Windows Electron 连续采样链路也曾用 `Radiant` 的 3 秒片段完成真实接口识别。这是少量清晰音源验证，**不代表麦克风环境、噪声场景的识别率，也不代表 macOS/Linux 已完成实机验证**。

</details>

## 🖼️ 界面展示

以下为部分界面截图，具体布局和动效以当前版本为准。

### 播放与评论

<table>
  <tr>
    <td width="50%" align="center"><img src="img/播放界面.png" alt="播放界面" /><br /><sub>播放与歌词界面</sub></td>
    <td width="50%" align="center"><img src="img/查看评论界面.png" alt="查看评论界面" /><br /><sub>歌曲评论浏览</sub></td>
  </tr>
</table>

### 私人漫游

<table>
  <tr>
    <td width="50%" align="center"><img src="img/私人漫游浅色模式.png" alt="私人漫游浅色模式" /><br /><sub>浅色模式</sub></td>
    <td width="50%" align="center"><img src="img/私人漫游深色模式.png" alt="私人漫游深色模式" /><br /><sub>深色模式</sub></td>
  </tr>
</table>

### 塞壬唱片

<table>
  <tr>
    <td width="50%" align="center"><img src="img/塞壬唱片浅色模式.png" alt="塞壬唱片浅色模式" /><br /><sub>专辑列表 · 浅色模式</sub></td>
    <td width="50%" align="center"><img src="img/塞壬唱片深色模式.png" alt="塞壬唱片深色模式" /><br /><sub>专辑列表 · 深色模式</sub></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="img/塞壬唱片专辑界面.png" alt="塞壬唱片专辑界面" /><br /><sub>专辑详情与曲目列表</sub></td>
  </tr>
</table>

### 音乐视频

<table>
  <tr>
    <td width="50%" align="center"><img src="img/音乐视频模式1.png" alt="音乐视频模式一" /><br /><sub>沉浸模式</sub></td>
    <td width="50%" align="center"><img src="img/音乐视频模式2.png" alt="音乐视频模式二" /><br /><sub>歌词模式</sub></td>
  </tr>
</table>

### 桌面歌词

<table>
  <tr>
    <td width="60%" align="center"><img src="img/桌面歌词.png" alt="桌面歌词" /><br /><sub>完整模式</sub></td>
    <td width="40%" align="center"><img src="img/桌面歌词精简模式.png" alt="桌面歌词精简模式" /><br /><sub>精简模式</sub></td>
  </tr>
</table>

<details>
  <summary><strong>查看更多：主题、快捷键、启动动画与更新提示</strong></summary>
  <br />
  <p align="center"><img src="img/深色界面展示.png" alt="深色界面展示" /><br /><sub>深色主题</sub></p>
  <p align="center"><img src="img/可自定义全局快捷键.png" alt="可自定义全局快捷键" /><br /><sub>应用内与全局快捷键</sub></p>
  <p align="center"><img src="img/5种启动动画.png" alt="五种启动动画选项" /><br /><sub>五种启动动画可选</sub></p>
  <p align="center"><img src="img/启动动画其一.png" alt="启动动画示例" /><br /><sub>启动动画示例</sub></p>
  <p align="center"><img src="img/更新提示.png" alt="应用更新提示" /><br /><sub>应用更新提示</sub></p>
</details>

## 📦️ 下载安装

前往 [Releases](https://github.com/Arihara-Satoru/Hydrogen-Music/releases) 下载对应平台的安装包：

- **Windows**：`.exe` 安装包、便携版或 `.zip`
- **macOS**：Apple Silicon（arm64）或 Intel（x64）的 `.dmg`
- **Linux x64**：`.AppImage`、`.deb` 或 `.rpm`

> macOS 安装包目前未使用 Apple Developer 证书签名，首次启动时可能需要在“系统设置 → 隐私与安全性”中确认打开。

## 🧑‍💻 本地开发

项目使用 **pnpm 10.26.0**。桌面端还需要本地 [KuGouMusicApi](https://github.com/MakcRe/KuGouMusicApi) 源码及其依赖；开发模式从项目同级目录查找后端，建议按以下结构准备：

```text
工作目录/
├─ Hydrogen-Music/
└─ KuGouMusicApi/
```

先按后端项目说明安装 `KuGouMusicApi` 的依赖，再在本项目目录执行：

```shell
# 安装依赖
pnpm install

# 启动 Vue 开发服务
pnpm run dev

# 启动 Electron 客户端（请另开一个终端）
pnpm start
```

`pnpm run dev` 仅启动前端开发服务；系统声音采集、桌面歌词、全局快捷键等桌面能力需要通过 Electron 客户端使用。

### 常用回归检查

```shell
# 日常默认：检查入口自测 + Node 逻辑及源码约束
pnpm test

# 查看所有检查及运行条件（不执行）
pnpm check:list

# 完整自动检查：媒体、生产产物及真实 Electron；按需自动构建一次
pnpm check:all

# 只运行指定检查，遇到失败继续执行并在最后汇总
pnpm check --only listen-together,media-session

# 听歌识曲与渐进识别
pnpm run check:audio-recognition

# 本地实时响度均衡
pnpm run check:loudness-normalization

# 歌单兼容、喜欢同步与添加查重
pnpm run check:kugou-compatibility
pnpm run check:favorite-playlist
pnpm run check:playlist-addition

# 一起听
pnpm run check:listen-together

# 前端生产构建
pnpm run build
```

分组命令、前置条件、手动检查与新增检查规则见 [检查脚本指南](scripts/README.md)。原有单项命令继续保留；直接运行 `pnpm run check:loudness-audio` 仍需先执行 `pnpm run build`，新的 `pnpm check:electron` 则会按需自动构建。歌单优化的验证边界与模拟基准见 [歌单性能与回归验证](docs/playlist-performance.md)；自动检查不能替代不同操作系统上的实机验证。

## 👷 打包客户端

打包命令会先构建本地 KuGouMusicApi，再构建前端与桌面安装包，请确保后端源码及依赖已准备完毕。

首次本地打包或更新 FFmpeg 构建配置后，先在目标系统和架构运行 `bash scripts/ffmpeg/build.sh`。它会校验源码并生成 `resources/ffmpeg/` 下的视频转码程序和许可证。Linux 需要 `build-essential nasm pkg-config`，macOS 需要 Xcode 命令行工具及 `nasm pkg-config`；Windows 请使用 MSYS2 MINGW64，所需软件包见 `.github/workflows/release.yml`。发布工作流会自动完成此步骤。日常开发和媒体测试仍使用 `ffmpeg-static`。

```shell
# 在当前系统打包对应平台
pnpm run dist

# 也可以显式指定目标；macOS 包仍需在 macOS 上生成
pnpm run dist -- --win
pnpm run dist -- --mac
pnpm run dist -- --linux
```

## 📜 开源许可

本项目仅供个人学习与研究使用，禁止用于商业及非法用途。

项目基于 [MIT License](https://opensource.org/licenses/MIT) 开源。使用本项目时，请同时遵守相关平台的服务条款及所在地法律法规。

## 致谢

- [Kaidesuyo/Hydrogen-Music](https://github.com/Kaidesuyo/Hydrogen-Music)和[ldx123000/Hydrogen-Music](https://github.com/ldx123000/Hydrogen-Music) — 原始项目
- [MakcRe/KuGouMusicApi](https://github.com/MakcRe/KuGouMusicApi) — 感谢该仓库提供的后端项目
- [OpenAI Codex](https://openai.com/codex/) — 感谢 Codex 在项目开发与完善过程中提供的协助
- [Brandon030722/ark-ui-skill](https://github.com/Brandon030722/ark-ui-skill) — 感谢该 Skill 仓库提供的界面设计灵感与工作流参考
- README 中的音乐视频示例取自哔哩哔哩视频 [BV1rTs3zyEPF](https://www.bilibili.com/video/BV1rTs3zyEPF)
- 感谢所有参与维护、测试和反馈的贡献者
