const { contextBridge, ipcRenderer } = require("electron");
const { pathToFileURL } = require("url");

ipcRenderer.on("player-edge-slide", (_event, x, y, duration) => {
  const style = document.documentElement.style;
  style.setProperty("--player-slide", x || y ? `${x}px ${y}px` : "none");
  style.setProperty("--player-slide-duration", `${duration}ms`);
});

function windowMin() {
  ipcRenderer.send("window-min");
}
function windowMax() {
  ipcRenderer.send("window-max");
}
function windowClose() {
  ipcRenderer.send("window-close");
}
function getWindowMaximizedState() {
  return ipcRenderer.invoke("window-is-maximized");
}
function onWindowMaximizedChange(callback) {
  const listener = (_event, isMaximized) => callback?.(Boolean(isMaximized));
  ipcRenderer.on("window-maximized-changed", listener);
  return () => {
    ipcRenderer.removeListener("window-maximized-changed", listener);
  };
}
function toRegister(url) {
  ipcRenderer.send("to-register", url);
}
function beforeQuit(callback) {
  ipcRenderer.on("player-save", callback);
}
function exitApp(playlist) {
  ipcRenderer.send("exit-app", playlist);
}
function startDownload() {
  ipcRenderer.send("download-start");
}
function download(url) {
  ipcRenderer.send("download", url);
}
function downloadNext(callback) {
  ipcRenderer.on("download-next", callback);
}
function downloadProgress(callback) {
  ipcRenderer.on("download-progress", callback);
  return () => ipcRenderer.removeListener("download-progress", callback);
}
function downloadPause(close) {
  ipcRenderer.send("download-pause", close);
}
function downloadResume() {
  ipcRenderer.send("download-resume");
}
function downloadCancel() {
  ipcRenderer.send("download-cancel");
}
function lyricControl(callback) {
  ipcRenderer.on("lyric-control", callback);
}
function scanLocalMusic(type) {
  ipcRenderer.send("scan-local-music", type);
}
function localMusicFiles(callback) {
  ipcRenderer.on("local-music-files", callback);
  callback = null;
}
function localMusicCount(callback) {
  ipcRenderer.on("local-music-count", callback);
}
function playOrPauseMusic(callback) {
  ipcRenderer.on("music-playing-control", callback);
}
function playOrPauseMusicCheck(playing) {
  ipcRenderer.send("music-playing-check", playing);
}
function lastOrNextMusic(callback) {
  ipcRenderer.on("music-song-control", callback);
}
function changeMusicPlaymode(callback) {
  ipcRenderer.on("music-playmode-control", callback);
}
function changeTrayMusicPlaymode(mode) {
  ipcRenderer.send("music-playmode-tray-change", mode);
}
function volumeUp(callback) {
  ipcRenderer.on("music-volume-up", callback);
}
function volumeDown(callback) {
  ipcRenderer.on("music-volume-down", callback);
}
function musicProcessControl(callback) {
  ipcRenderer.on("music-process-control", callback);
}
function hidePlayer(callback) {
  ipcRenderer.on("hide-player", callback);
}
function setSettings(settings) {
  ipcRenderer.send("set-settings", settings);
}
function getOtherAudioMonitorState() {
  return ipcRenderer.invoke("get-other-audio-monitor-state");
}
function onOtherAudioStateChanged(callback) {
  const listener = (_event, state) => callback?.(state);
  ipcRenderer.on("other-audio-state-changed", listener);
  return () => {
    ipcRenderer.removeListener("other-audio-state-changed", listener);
  };
}
function clearLocalMusicData(type) {
  ipcRenderer.send("clear-local-music-data", type);
}
function registerShortcuts() {
  ipcRenderer.send("register-shortcuts");
}
function unregisterShortcuts(includeGlobal = false) {
  ipcRenderer.send("unregister-shortcuts", includeGlobal);
}
function onShortcutRegistrationFailures(callback) {
  const listener = (_event, failures) => callback(failures);
  ipcRenderer.on("shortcut-registration-failures", listener);
  return () => ipcRenderer.removeListener("shortcut-registration-failures", listener);
}
function openLocalFolder(path) {
  ipcRenderer.send("open-local-folder", path);
}
function saveLastPlaylist(playlist) {
  ipcRenderer.send("save-last-playlist", playlist);
}
function saveLastPlaybackProgress(progressState) {
  ipcRenderer.send("save-last-playback-progress", progressState);
}
function downloadVideoProgress(callback) {
  ipcRenderer.on("download-video-progress", callback);
  return () => ipcRenderer.removeListener("download-video-progress", callback);
}
function cancelDownloadMusicVideo() {
  ipcRenderer.send("cancel-download-music-video");
}
function copyTxt(txt) {
  ipcRenderer.send("copy-txt", txt);
}
function checkUpdate(callback) {
  const listener = (_event, updateInfo) => callback?.(updateInfo);
  ipcRenderer.on("check-update", listener);
  return () => ipcRenderer.removeListener("check-update", listener);
}
function manualUpdateAvailable(callback) {
  const listener = (_event, version, url, updateInfo) => callback?.(version, url, updateInfo);
  ipcRenderer.on("manual-update-available", listener);
  return () => ipcRenderer.removeListener("manual-update-available", listener);
}
function updateNotAvailable(callback) {
  const listener = (_event, infoOrVersion) => callback?.(infoOrVersion);
  ipcRenderer.on("update-not-available", listener);
  return () => ipcRenderer.removeListener("update-not-available", listener);
}
function updateDownloadProgress(callback) {
  const listener = (_event, percent) => callback?.(percent);
  ipcRenderer.on("update-download-progress", listener);
  return () => ipcRenderer.removeListener("update-download-progress", listener);
}
function updateDownloaded(callback) {
  const listener = (_event, version) => callback?.(version);
  ipcRenderer.on("update-downloaded", listener);
  return () => ipcRenderer.removeListener("update-downloaded", listener);
}
function updateError(callback) {
  const listener = (_event, message) => callback?.(message);
  ipcRenderer.on("update-error", listener);
  return () => ipcRenderer.removeListener("update-error", listener);
}
function checkForUpdate() {
  ipcRenderer.send("check-for-update");
}
function downloadUpdate() {
  ipcRenderer.send("download-update");
}
function installUpdate() {
  ipcRenderer.send("install-update");
}
function cancelUpdate() {
  ipcRenderer.send("cancel-update");
}
function setWindowTile(title) {
  ipcRenderer.send("set-window-title", title);
}
function updatePlaylistStatus(status) {
  ipcRenderer.send("music-playlist-status", status);
}
function updateDockMenu(songInfo) {
  try {
    // 仅在 macOS 下转发，其他平台直接忽略，避免误触发
    if (process.platform !== "darwin") return;
    ipcRenderer.send("update-dock-menu", songInfo);
  } catch (e) {
    // ignore
  }
}
function onKugouApiError(callback) {
  ipcRenderer.on("kugou-api-error", (_event, info) => callback?.(info));
}

function waitForKugouApiReady() {
  return ipcRenderer.invoke("wait-for-kugou-api-ready");
}

function sendMetaData(metadata) {
  ipcRenderer.send("metadata", metadata);
}

function sendPlayerCurrentTrackTime(t) {
  ipcRenderer.send("playerCurrentTrackTime", t);
}

function toFileUrl(filePathOrUrl) {
  if (!filePathOrUrl || typeof filePathOrUrl !== "string") return "";
  const value = filePathOrUrl.trim();
  if (!value) return "";
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(value)) return value;
  try {
    return pathToFileURL(value).toString();
  } catch (_) {}

  const normalized = value.replace(/\\/g, "/");
  // If it already looks like a URL (http/https/etc.), return as-is
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(normalized)) return normalized;

  // Windows drive letter paths need a leading slash in file URLs: /C:/...
  const withLeadingSlash = /^[a-zA-Z]:\//.test(normalized)
    ? `/${normalized}`
    : normalized;

  // encodeURI won't encode '#' and '?', which break URLs (fragment/query), so patch them manually
  const encoded = encodeURI(withLeadingSlash)
    .replace(/#/g, "%23")
    .replace(/\?/g, "%3F");
  return encoded.startsWith("/") ? `file://${encoded}` : `file:///${encoded}`;
}

async function getPerformanceSnapshot() {
  const [rendererMemory, processSnapshot] = await Promise.all([
    process.getProcessMemoryInfo(),
    ipcRenderer.invoke("performance:process-snapshot"),
  ]);
  const ipcListeners = Object.fromEntries(
    ipcRenderer.eventNames().map((channel) => [
      String(channel),
      ipcRenderer.listenerCount(channel),
    ]),
  );

  return {
    renderer: { pid: process.pid, memory: rendererMemory, ipcListeners },
    ...processSnapshot,
  };
}

contextBridge.exposeInMainWorld("windowApi", {
  notifyStartupReady: () => ipcRenderer.send("startup-ready"),
  windowMin,
  windowMax,
  windowClose,
  setMiniPlayer: (mini) => ipcRenderer.send("set-mini-player", mini),
  getWindowMaximizedState,
  onWindowMaximizedChange,
  toRegister,
  beforeQuit,
  exitApp,
  startDownload,
  download,
  downloadNext,
  downloadProgress,
  downloadPause,
  downloadResume,
  downloadCancel,
  lyricControl,
  scanLocalMusic,
  localMusicFiles,
  localMusicCount,
  getLocalMusicFileHash: (filePath) =>
    ipcRenderer.invoke("local-music:file-hash", filePath),
  rememberLocalMusicHashTrack: (hash, song) =>
    ipcRenderer.invoke("local-music:remember-hash-track", { hash, song }),
  getLocalMusicHashTracks: () =>
    ipcRenderer.invoke("local-music:get-hash-tracks"),
  getLocalMusicImage: (filePath) =>
    ipcRenderer.invoke("get-image-base64", filePath),
  getCloudMusicMetadata: (options) =>
    ipcRenderer.invoke("cloud-music:metadata", options),
  getRemoteAudioMetadata: (options) =>
    ipcRenderer.invoke("remote-audio:metadata", options),
  getCoverPalette: (imageUrl) => ipcRenderer.invoke("cover-palette", imageUrl),
  toFileUrl,
  playOrPauseMusic,
  playOrPauseMusicCheck,
  lastOrNextMusic,
  changeMusicPlaymode,
  changeTrayMusicPlaymode,
  volumeUp,
  volumeDown,
  musicProcessControl,
  hidePlayer,
  setSettings,
  getAiMusicState: () => ipcRenderer.invoke('ai-music:get-state'),
  configureAiMusic: (options) => ipcRenderer.invoke('ai-music:configure', options),
  rotateAiMusicToken: () => ipcRenderer.invoke('ai-music:rotate-token'),
  resumeAiMusicRequests: () => ipcRenderer.invoke('ai-music:resume'),
  getAiMusicConnection: () => ipcRenderer.invoke('ai-music:get-connection'),
  onAiMusicAuthRequest: (callback) => {
    const listener = (_event, request) => callback?.(request);
    ipcRenderer.on('ai-music:auth-request', listener);
    return () => ipcRenderer.removeListener('ai-music:auth-request', listener);
  },
  respondAiMusicAuth: (response) => ipcRenderer.send('ai-music:auth-response', response),
  getAutoLaunchState: () => ipcRenderer.invoke('get-auto-launch-state'),
  setAutoLaunchEnabled: (enabled) => ipcRenderer.invoke('set-auto-launch-enabled', enabled),
  getSettings: () => ipcRenderer.invoke("get-settings"),
  saveThemeSnapshot: (snapshot) => ipcRenderer.invoke("theme:save-snapshot", snapshot),
  getThemeSnapshot: () => ipcRenderer.invoke("theme:get-snapshot"),
  getOtherAudioMonitorState,
  onOtherAudioStateChanged,
  getSystemFonts: () => ipcRenderer.invoke("system-fonts:list"),
  prepareAudioRecognition: (source, requestId) => ipcRenderer.invoke('audio-recognition:prepare', source, requestId),
  cancelAudioRecognition: (requestId) => ipcRenderer.invoke('audio-recognition:cancel', requestId),
  openDirectory: () => ipcRenderer.invoke("dialog:openDirectory"),
  openFile: () => ipcRenderer.invoke("dialog:openFile"),
  clearLocalMusicData,
  registerShortcuts,
  unregisterShortcuts,
  onShortcutRegistrationFailures,
  getLastPlaylist: () => ipcRenderer.invoke("get-last-playlist"),
  openLocalFolder,
  saveLastPlaylist,
  saveLastPlaybackProgress,
  getRequestData: (request) => ipcRenderer.invoke("get-request-data", request),
  getBiliQrLoginCookies: (loginUrl) =>
    ipcRenderer.invoke("get-bili-qr-login-cookies", loginUrl),
  getBiliVideo: (request) => ipcRenderer.invoke("get-bili-video", request),
  downloadVideoProgress,
  cancelDownloadMusicVideo,
  musicVideoIsExists: (obj) => ipcRenderer.invoke("music-video-isexists", obj),
  getMusicVideoPool: () => ipcRenderer.invoke("music-video-pool:get"),
  addMusicVideoPoolFiles: () => ipcRenderer.invoke("music-video-pool:add"),
  removeMusicVideoPoolFile: (filePath) =>
    ipcRenderer.invoke("music-video-pool:remove", filePath),
  clearMusicVideoPool: () => ipcRenderer.invoke("music-video-pool:clear"),
  clearUnusedVideo: (state) => ipcRenderer.invoke("clear-unused-video", state),
  deleteMusicVideo: (id) => ipcRenderer.invoke("delete-music-video", id),
  getLocalMusicLyric: (filePath, options) =>
    ipcRenderer.invoke("get-local-music-lyric", filePath, options),
  copyTxt,
  checkUpdate,
  getAppUpdateState: () => ipcRenderer.invoke("get-app-update-state"),
  onAppUpdateState: (callback) => {
    const listener = (_event, state) => callback?.(state);
    ipcRenderer.on("app-update-state", listener);
    return () => ipcRenderer.removeListener("app-update-state", listener);
  },
  savePlaybackForUpdate: (requestId, playlist) =>
    ipcRenderer.invoke("save-playback-for-update", requestId, playlist),
  manualUpdateAvailable,
  updateNotAvailable,
  updateDownloadProgress,
  updateDownloaded,
  updateError,
  onKugouApiError,
  waitForKugouApiReady,
  checkForUpdate,
  downloadUpdate,
  installUpdate,
  cancelUpdate,
  setWindowTile,
  updatePlaylistStatus,
  updateDockMenu,
  clearAllCacheData: () => ipcRenderer.invoke("clear-all-cache-data"),
  getPerformanceSnapshot,
  ...(process.argv.includes('--hydrogen-animation-diagnostics') ? {
    animationDiagnosticsEnabled: true,
    saveAnimationReport: (json) => ipcRenderer.invoke("performance:save-animation-report", json),
    startAnimationCpuProfile: () => ipcRenderer.invoke("performance:animation-cpu-start"),
    stopAnimationCpuProfile: () => ipcRenderer.invoke("performance:animation-cpu-stop"),
  } : {}),
  // 数据重置（修复旧版本数据残留问题）
  resetAllData: () => ipcRenderer.invoke("reset-all-data"),
  onResetLocalStorage: (callback) => {
    const listener = () => callback?.();
    ipcRenderer.on("reset-local-storage", listener);
    return () => ipcRenderer.removeListener("reset-local-storage", listener);
  },
});

// 新的API用于处理登录功能和桌面歌词
contextBridge.exposeInMainWorld("electronAPI", {
  // 桌面歌词相关API
  createLyricWindow: () => ipcRenderer.invoke("create-lyric-window"),
  closeLyricWindow: () => ipcRenderer.invoke("close-lyric-window"),
  setLyricWindowMovable: (movable) =>
    ipcRenderer.invoke("set-lyric-window-movable", movable),
  lyricWindowReady: () => ipcRenderer.send("lyric-window-ready"),
  onLyricUpdate: (callback) => {
    const listener = (event, data) => callback?.(event, data);
    ipcRenderer.on("lyric-update", listener);
    return () => ipcRenderer.removeListener("lyric-update", listener);
  },
  requestLyricData: () => ipcRenderer.send("request-lyric-data"),
  updateLyricData: (data) => ipcRenderer.send("update-lyric-data", data),
  seekDesktopLyric: (position) =>
    ipcRenderer.invoke("seek-desktop-lyric", position),
  controlDesktopLyricPlayback: (action) =>
    ipcRenderer.invoke("control-desktop-lyric-playback", action),
  getCurrentLyricData: (callback) => {
    ipcRenderer.on("get-current-lyric-data", callback);
    return () => ipcRenderer.removeListener("get-current-lyric-data", callback);
  },
  sendCurrentLyricData: (data) => ipcRenderer.send("current-lyric-data", data),
  isLyricWindowVisible: () => ipcRenderer.invoke("is-lyric-window-visible"),
  resizeWindow: (width, height) =>
    ipcRenderer.invoke("resize-lyric-window", { width, height }),
  notifyLyricWindowClosed: () => ipcRenderer.send("lyric-window-closed"),
  onDesktopLyricClosed: (callback) => {
    ipcRenderer.on("desktop-lyric-closed", callback);
    return () => ipcRenderer.removeListener("desktop-lyric-closed", callback);
  },
  // 拖拽相关：获取与移动桌面歌词窗口
  getLyricWindowBounds: () => ipcRenderer.invoke("get-lyric-window-bounds"),
  moveLyricWindow: (x, y) => ipcRenderer.send("move-lyric-window", { x, y }),
  moveLyricWindowBy: (dx, dy) =>
    ipcRenderer.send("move-lyric-window-by", { dx, dy }),
  setLyricWindowResizable: (resizable) =>
    ipcRenderer.send("set-lyric-window-resizable", { resizable }),
  setLyricWindowIgnoreMouseEvents: (ignore) =>
    ipcRenderer.send("set-lyric-window-ignore-mouse-events", { ignore }),
  moveLyricWindowTo: (x, y, width, height) =>
    ipcRenderer.send("move-lyric-window-to", { x, y, width, height }),
  getLyricWindowMinMax: () => ipcRenderer.invoke("get-lyric-window-min-max"),
  setLyricWindowMinMax: (minWidth, minHeight, maxWidth, maxHeight) =>
    ipcRenderer.invoke("set-lyric-window-min-max", {
      minWidth,
      minHeight,
      maxWidth,
      maxHeight,
    }),
  setLyricWindowAspectRatio: (aspectRatio) =>
    ipcRenderer.send("set-lyric-window-aspect-ratio", { aspectRatio }),
  getLyricWindowContentBounds: () =>
    ipcRenderer.invoke("get-lyric-window-content-bounds"),
  moveLyricWindowContentTo: (x, y, width, height) =>
    ipcRenderer.send("move-lyric-window-content-to", { x, y, width, height }),
});

contextBridge.exposeInMainWorld("playerApi", {
  // 切换循环模式
  switchRepeatMode: (mode) => ipcRenderer.send("switchRepeatMode", mode), // mode: 'off' | 'one' | 'on'

  // 切换随机播放
  switchShuffle: (shuffle) => ipcRenderer.send("switchShuffle", shuffle), // shuffle: true/false
  sendMetaData,
  sendPlayerCurrentTrackTime,
  onSetPosition: (callback) => {
    ipcRenderer.on("setPosition", (_, positionUs) => {
      callback(positionUs);
    });
  },
  onNext: (callback) => ipcRenderer.on("next", callback),
  onPrevious: (callback) => ipcRenderer.on("previous", callback),
  onPlayM: (callback) => ipcRenderer.on("play", callback),
  onPlayPause: (callback) => ipcRenderer.on("playpause", callback),
  onPauseM: (callback) => ipcRenderer.on("pause", callback),
  onRepeat: (callback) => ipcRenderer.on("repeat", callback),
  onShuffle: (callback) => ipcRenderer.on("shuffle", callback),
  setVolume: (volume) => ipcRenderer.send("setVolume", volume),
  onVolumeChanged: (callback) =>
    ipcRenderer.on("volume_changed", (_, volume) => {
      callback(volume);
    }),
});

// 这里安全地暴露必要的接口
contextBridge.exposeInMainWorld("process", {
  platform: process.platform,
});
