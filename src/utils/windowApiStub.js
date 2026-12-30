/**
 * windowApi Stub - 在非 Electron 环境（如 vite preview / 浏览器）下提供 windowApi 降级实现
 * 避免因 windowApi 未定义导致 ReferenceError 崩溃（白屏）
 */
(function () {
  if (typeof windowApi !== "undefined") return;

  const noop = () => {};
  const noopPromise = () => Promise.resolve();
  const noopResolve = (val) => () => Promise.resolve(val);
  const checkUpdatePreview = (callback) => {
    // ponytail: one representative query fixture is enough until update states need separate visual regression coverage.
    if (new URLSearchParams(window.location.search).has("preview-update")) {
      queueMicrotask(() => callback?.({
        version: "0.7.0-preview",
        releaseDate: "2026-08-25T00:00:00.000Z",
        releaseNotes: [
          "新增应用内更新日志，版本变化现在可以直接查看。",
          "优化更新信息的层级、窄屏布局和键盘操作。",
          "修复部分情况下新版本号未显示的问题。",
        ].map((note) => `- ${note}`).join("\n"),
      }));
    }
  };

  window.windowApi = {
    // ── 窗口控制 ──
    windowMin: noop,
    windowMax: noop,
    windowClose: noop,
    getWindowMaximizedState: noopResolve(false),
    onWindowMaximizedChange: noop,

    // ── 播放控制（注册回调）──
    playOrPauseMusic: noop,
    playOrPauseMusicCheck: noop,
    lastOrNextMusic: noop,
    changeMusicPlaymode: noop,
    changeTrayMusicPlaymode: noop,
    volumeUp: noop,
    volumeDown: noop,
    musicProcessControl: noop,
    hidePlayer: noop,
    syncWindowsTaskbarPlaybackState: noop,

    // ── 设置 ──
    getSettings: noopResolve({
      music: {
        level: "high",
        lyricSize: 28,
        tlyricSize: 22,
        rlyricSize: 22,
        lyricInterlude: 4,
        searchAssistLimit: 8,
        showSongTranslation: true,
        audioVisualizer: false,
        autoPlayOnStartup: false,
        pauseOnOtherAudio: false,
        coverSize: 400,
      },
      local: {
        downloadFolder: "",
        localFolder: [],
      },
      other: {
        quitApp: "minimize",
        enableUpdate: false,
        startupAnimation: "dynamic",
      },
    }),
    setSettings: noop,
    getAutoLaunchState: noopResolve({ supported: false, enabled: false, reason: '请在桌面客户端中设置开机自启' }),
    setAutoLaunchEnabled: noopResolve({ supported: false, enabled: false }),
    saveThemeSnapshot: noopResolve(true),
    getThemeSnapshot: noopResolve(null),
    getOtherAudioMonitorState: noopResolve({
      supported: false,
      active: false,
    }),
    onOtherAudioStateChanged: () => noop,

    // ── 本地音乐 / 文件 ──
    scanLocalMusic: noop,
    localMusicFiles: noop,
    localMusicCount: noop,
    getLocalMusicFileHash: noopResolve(""),
    rememberLocalMusicHashTrack: noopResolve(false),
    getLocalMusicHashTracks: noopResolve({}),
    clearLocalMusicData: noop,
    openLocalFolder: noop,
    openDirectory: noopResolve(""),
    openFile: noopResolve(""),
    toFileUrl: (path) => path || "",
    getLocalMusicImage: noopResolve(""),
    getCloudMusicMetadata: noopResolve(null),
    getRemoteAudioMetadata: noopResolve(null),
    getCoverPalette: noopResolve(null),
    getLocalMusicLyric: noopResolve(""),
    getSystemFonts: noopResolve([]),

    // ── 歌单 ──
    getLastPlaylist: noopResolve(null),
    saveLastPlaylist: noop,

    // ── 更新 ──
    checkUpdate: checkUpdatePreview,
    getAppUpdateState: noopResolve({ status: 'idle', canAutoInstall: false, canDownload: false, revision: 0 }),
    onAppUpdateState: noop,
    savePlaybackForUpdate: noopResolve(false),
    manualUpdateAvailable: noop,
    updateNotAvailable: noop,
    updateDownloadProgress: noop,
    updateDownloaded: noop,
    updateError: noop,
    waitForKugouApiReady: noopResolve({ ready: true }),
    checkForUpdate: noop,
    downloadUpdate: noop,
    installUpdate: noop,
    cancelUpdate: noop,

    // ── 下载 ──
    startDownload: noop,
    download: noop,
    downloadNext: noop,
    downloadProgress: noop,
    downloadPause: noop,
    downloadResume: noop,
    downloadCancel: noop,

    // ── 菜单 / Dock ──
    setWindowTile: noop,
    updatePlaylistStatus: noop,
    updateDockMenu: noop,

    // ── 视频 ──
    musicVideoIsExists: noopResolve(false),
    getMusicVideoPool: noopResolve({ videos: [] }),
    addMusicVideoPoolFiles: noopResolve({
      canceled: true,
      addedCount: 0,
      videos: [],
    }),
    removeMusicVideoPoolFile: noopResolve({ videos: [] }),
    clearMusicVideoPool: noopResolve({ videos: [] }),
    clearUnusedVideo: noopResolve([]),
    deleteMusicVideo: noop,
    downloadVideoProgress: noop,
    cancelDownloadMusicVideo: noop,

    // ── 登录 / 外部链接 ──
    toRegister: noop,
    copyTxt: noop,

    // ── 快捷键 ──
    registerShortcuts: noop,
    unregisterShortcuts: noop,

    // ── MediaSession / MPRIS ──
    sendMetaData: noop,
    sendPlayerCurrentTrackTime: noop,
    beforeQuit: noop,
    exitApp: noop,

    // ── 杂项 ──
    lyricControl: noop,
    getRequestData: noopResolve(null),
    getBiliQrLoginCookies: noopResolve([]),
    getBiliVideo: noopResolve(null),

    // ── 数据重置 ──
    clearAllCacheData: noopResolve({ success: false, error: "Not in Electron" }),
    resetAllData: noopResolve({ success: false, error: "Not in Electron" }),
    onResetLocalStorage: noop,
  };

  // 浏览器预览同样会在 App 挂载时订阅桌面歌词事件。
  if (typeof window.electronAPI === "undefined") {
    window.electronAPI = { getCurrentLyricData: noop, onDesktopLyricClosed: noop };
  }
  if (typeof window.playerApi === "undefined") {
    window.playerApi = {
      onSetPosition: noop,
      onPlayPause: noop,
      onNext: noop,
      onPrevious: noop,
      onPlayM: noop,
      onPauseM: noop,
      onRepeat: noop,
      onShuffle: noop,
      sendMetaData: noop,
      sendPlayerCurrentTrackTime: noop,
      setVolume: noop,
      onVolumeChanged: noop,
    };
  }
  if (typeof window.process === "undefined") {
    window.process = { platform: "browser" };
  }
})();
