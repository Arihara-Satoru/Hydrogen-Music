const {
  ipcMain,
  shell,
  dialog,
  globalShortcut,
  Menu,
  clipboard,
  session,
} = require("electron");
const axios = require("axios");
const fs = require("fs");
const path = require("path");
const { parseFile } = require("./musicMetadata");
const { loadCloudMusicMetadata } = require("./cloudMetadata");
const { loadRemoteAudioMetadata } = require("./remoteAudioMetadata");
const { spawn } = require("child_process");
const { loadLocalLyricPayload } = require("./localLyrics");
const { listSystemFonts } = require("./systemFonts");
const ffmpegPath = require("electron").app.isPackaged
  ? path.join(process.resourcesPath, "ffmpeg", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg")
  : require("ffmpeg-static");
const sharp = require("sharp");
// const jsmediatags = require("jsmediatags");
const registerShortcuts = require("./shortcuts");
const { getElectronStore } = require("./store");
const { replaceOtherAudioMonitor } = require("./otherAudioMonitor");
const CancelToken = axios.CancelToken;
const { shouldOpenExternally } = require("./externalLinks");
let activeVideoDownloadCancel = null;

function normalizeDirectoryPath(value) {
  if (typeof value !== "string") return null;
  const trimmedPath = value.trim();
  if (!trimmedPath) return null;

  try {
    const stats = fs.statSync(trimmedPath);
    if (stats.isDirectory()) return trimmedPath;
    if (stats.isFile()) return path.dirname(trimmedPath);
  } catch (_) {}

  return trimmedPath.replace(/[\\/]+$/, "");
}

function normalizeDirectoryList(list) {
  return Array.from(
    new Set((Array.isArray(list) ? list : []).map(normalizeDirectoryPath).filter(Boolean)),
  );
}

const localMusicVideoExtensions = new Set([".mp4", ".m4v", ".webm", ".mov"]);

function normalizeLocalMusicVideoPath(value) {
  const rawPath =
    typeof value === "string"
      ? value
      : typeof value?.path === "string"
        ? value.path
        : "";
  if (!rawPath.trim()) return null;

  const filePath = path.resolve(rawPath.trim());
  return localMusicVideoExtensions.has(path.extname(filePath).toLowerCase())
    ? filePath
    : null;
}

function getLocalMusicVideoPathKey(filePath) {
  const normalized = path.normalize(filePath);
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

function normalizeLocalMusicVideoPool(list) {
  const videos = [];
  const seen = new Set();

  for (const value of Array.isArray(list) ? list : []) {
    const filePath = normalizeLocalMusicVideoPath(value);
    if (!filePath) continue;
    const key = getLocalMusicVideoPathKey(filePath);
    if (seen.has(key)) continue;
    seen.add(key);
    videos.push(filePath);
  }

  return videos;
}

function describeLocalMusicVideo(filePath) {
  let available = false;
  try {
    available = fs.statSync(filePath).isFile();
  } catch (_) {}

  return {
    path: filePath,
    name: path.basename(filePath),
    available,
  };
}

function normalizeSearchAssistLimit(value) {
  const num = Number.parseInt(value, 10);
  if (!Number.isFinite(num)) return 8;
  return Math.max(1, num);
}

const defaultMusicLevel = "flac";
const availableMusicLevel = new Set([
  "standard",
  "higher",
  "exhigh",
  "lossless",
  "flac",
  "hires",
  "jyeffect",
  "sky",
  "dolby",
  "jymaster",
]);

function normalizeMusicLevel(level) {
  return availableMusicLevel.has(level) ? level : defaultMusicLevel;
}

function normalizeMusicSettings(music = {}) {
  const normalized = { ...music };
  normalized.searchAssistLimit = normalizeSearchAssistLimit(
    normalized.searchAssistLimit,
  );
  normalized.level = normalizeMusicLevel(normalized.level);
  normalized.showSongTranslation = normalized.showSongTranslation !== false;
  normalized.audioVisualizer = normalized.audioVisualizer === true;
  normalized.autoPlayOnStartup = normalized.autoPlayOnStartup === true;
  normalized.pauseOnOtherAudio = normalized.pauseOnOtherAudio === true;
  // 旧响度均衡和动态压缩合并为本地实时均衡，任一开启时保留用户的音量保护意图。
  normalized.loudnessNormalization = normalized.loudnessNormalization === true
    || [true, 1, 2, 3, 4].includes(normalized.dynamicCompression);
  delete normalized.dynamicCompression;
  // 兼容历史版本：读取后清理旧迁移标记字段。
  delete normalized.levelMigratedToLosslessV1;
  delete normalized.gaplessPlayback;
  return normalized;
}

function normalizeStoredSettings(settings = {}, appVersion = "") {
  const normalized = { ...settings };
  // ponytail: migrate exact old defaults once; users can still choose Alt combinations later.
  if (normalized.other?.shortcutDefaultsShiftV1 !== true && Array.isArray(normalized.shortcuts)) {
    const oldDefaults = {
      play: "P", last: "Left", next: "Right", volumeUp: "Up",
      volumeDown: "Down", processForward: "]", processBack: "[",
    };
    normalized.shortcuts = normalized.shortcuts.map((shortcut) => {
      const oldDefault = `CommandOrControl+Alt+${oldDefaults[shortcut.id]}`;
      return shortcut.globalShortcut === oldDefault
        ? { ...shortcut, globalShortcut: oldDefault.replace("+Alt+", "+Shift+") }
        : shortcut;
    });
  }
  normalized.music = normalizeMusicSettings(normalized.music || {});
  normalized.local = {
    ...(normalized.local || {}),
    videoFolder: normalizeDirectoryPath(normalized.local?.videoFolder),
    downloadFolder: normalizeDirectoryPath(normalized.local?.downloadFolder),
    localFolder: normalizeDirectoryList(normalized.local?.localFolder),
  };
  const rawStartupAnim = normalized.other?.startupAnimation;
  const isStartupAnimV2 = normalized.other?.startupAnimationMigrationV2 === true;
  normalized.other = {
    globalShortcuts: normalized.other?.globalShortcuts !== false,
    shortcutDefaultsShiftV1: true,
    enableUpdate: normalized.other?.enableUpdate !== false,
    startupAnimation: [
      "dynamic",
      "exa",
      "corporate",
      "popucom",
      "endfield",
      "ark",
    ].includes(rawStartupAnim)
      ? (rawStartupAnim === "corporate" && !isStartupAnimV2 ? "dynamic" : rawStartupAnim)
      : "dynamic",
    startupAnimationMigrationV2: isStartupAnimV2,
    quitApp: normalized.other?.quitApp === "quit" ? "quit" : "minimize",
    customFont: typeof normalized.other?.customFont === "string" ? normalized.other.customFont.trim() : "",
    customFontLabel: typeof normalized.other?.customFontLabel === "string" ? normalized.other.customFontLabel.trim() : "",
  };
  normalized._appVersion = appVersion || normalized._appVersion;
  return normalized;
}

const THEME_SATURATION_SCALE = 72;

function getPerceptualHueDamping(hue) {
  const distFromRed = Math.min(Math.abs(hue - 0), Math.abs(hue - 360));
  if (distFromRed < 50) {
    return 0.65 + (distFromRed / 50) * 0.25;
  }
  return 1.0;
}

function getThemePaletteFromRgb(red, green, blue, coverageFactor = 1) {
  const r = red / 255;
  const g = green / 255;
  const b = blue / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const chroma = max - min;
  const lightness = (max + min) / 2;
  if (chroma === 0) return { hue: 210, saturation: 0 };

  let hue;
  if (max === r) hue = ((g - b) / chroma) % 6;
  else if (max === g) hue = (b - r) / chroma + 2;
  else hue = (r - g) / chroma + 4;

  const saturation = chroma / (1 - Math.abs(2 * lightness - 1));
  if (saturation < 0.06) return { hue: 210, saturation: 0 };
  const normalizedHue = Math.round((hue * 60 + 360) % 360);
  const damping = getPerceptualHueDamping(normalizedHue);
  const boostedSat = Math.pow(saturation, 0.6) * THEME_SATURATION_SCALE * coverageFactor * damping;
  return {
    hue: normalizedHue,
    saturation: Math.round(Math.min(Math.max(boostedSat, 24), 82)),
  };
}

function getCoverThemePalette(data, width, height) {
  const colorBuckets = new Map();
  let pixelCount = 0;
  let chromaticCoverage = 0;
  for (let index = 0; index < data.length; index += 16) {
    if (data[index + 3] < 192) continue;
    pixelCount += 1;

    const r = data[index] / 255;
    const g = data[index + 1] / 255;
    const b = data[index + 2] / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const chroma = max - min;
    if (chroma === 0) continue;
    const lightness = (max + min) / 2;
    const saturation = chroma / (1 - Math.abs(2 * lightness - 1));
    // Reject near-black/white compression noise while keeping subtle atmospheric color grades
    if (saturation < 0.06 || chroma < 0.035) continue;
    let hue;
    if (max === r) hue = ((g - b) / chroma) % 6;
    else if (max === g) hue = (b - r) / chroma + 2;
    else hue = (r - g) / chroma + 4;
    hue = (hue * 60 + 360) % 360;

    const exposure = Math.min(lightness, 1 - lightness) * 2;
    const weight = 0.2 + saturation * 0.45 + exposure * 0.35;
    chromaticCoverage += 1;

    const key = `${Math.floor(hue / 24)}:${Math.floor(lightness * 4)}`;
    const bucket = colorBuckets.get(key) || { red: 0, green: 0, blue: 0, x: 0, y: 0, weight: 0 };
    const pixelIndex = index / 4;
    const x = (pixelIndex % width) / Math.max(width - 1, 1);
    const y = Math.floor(pixelIndex / width) / Math.max(height - 1, 1);
    bucket.red += data[index] * weight;
    bucket.green += data[index + 1] * weight;
    bucket.blue += data[index + 2] * weight;
    bucket.x += x * weight;
    bucket.y += y * weight;
    bucket.weight += weight;
    colorBuckets.set(key, bucket);
  }

  const coverageRatio = pixelCount > 0 ? chromaticCoverage / pixelCount : 0;
  if (!colorBuckets.size || coverageRatio < 0.06) {
    return {
      hue: 210,
      saturation: 0,
      secondaryHue: 210,
      secondarySaturation: 0,
      secondaryStrength: 0,
      tertiaryHue: 210,
      tertiarySaturation: 0,
      tertiaryStrength: 0,
      primaryX: 12,
      primaryY: 8,
      secondaryX: 92,
      secondaryY: 96,
      tertiaryX: 52,
      tertiaryY: 54,
      gradientAngle: 160,
    };
  }

  const coverageFactor = Math.min(Math.max(0.4 + (coverageRatio - 0.06) * 1.5, 0.4), 1.0);

  const colors = Array.from(colorBuckets.values())
    .map((bucket) => ({
      ...getThemePaletteFromRgb(
        bucket.red / bucket.weight,
        bucket.green / bucket.weight,
        bucket.blue / bucket.weight,
        coverageFactor,
      ),
      x: bucket.x / bucket.weight,
      y: bucket.y / bucket.weight,
      weight: bucket.weight,
    }))
    .sort((first, second) => second.weight - first.weight);
  if (!colors.length) {
    return {
      hue: 210,
      saturation: 0,
      secondaryHue: 210,
      secondarySaturation: 0,
      secondaryStrength: 0,
      tertiaryHue: 210,
      tertiarySaturation: 0,
      tertiaryStrength: 0,
      primaryX: 12,
      primaryY: 8,
      secondaryX: 92,
      secondaryY: 96,
      tertiaryX: 52,
      tertiaryY: 54,
      gradientAngle: 160,
    };
  }
  const primary = colors[0];
  const distance = (first, second) => Math.min(Math.abs(first - second), 360 - Math.abs(first - second));
  const secondary = colors
    .slice(1)
    .filter((color) => (
      distance(primary.hue, color.hue) >= 35
      && color.weight >= primary.weight * 0.12
    ))
    .sort((first, second) => {
      const firstScore = first.weight * (0.85 + distance(primary.hue, first.hue) / 720);
      const secondScore = second.weight * (0.85 + distance(primary.hue, second.hue) / 720);
      return secondScore - firstScore;
    })[0];
  const tertiary = colors
    .filter((color) => (
      color !== primary
      && color !== secondary
      && color.weight >= primary.weight * 0.08
      && distance(primary.hue, color.hue) >= 30
      && (!secondary || distance(secondary.hue, color.hue) >= 30)
    ))
    .sort((first, second) => {
      const firstScore = first.weight * (0.8 + distance(primary.hue, first.hue) / 900);
      const secondScore = second.weight * (0.8 + distance(primary.hue, second.hue) / 900);
      return secondScore - firstScore;
    })[0];

  const toBackgroundPosition = (value) => Math.min(Math.max(Math.round(8 + value * 84), 8), 92);
  const primaryX = toBackgroundPosition(primary.x);
  const primaryY = toBackgroundPosition(primary.y);
  const secondaryX = secondary ? toBackgroundPosition(secondary.x) : 100 - primaryX;
  const secondaryY = secondary ? toBackgroundPosition(secondary.y) : 100 - primaryY;
  const tertiaryX = tertiary ? toBackgroundPosition(tertiary.x) : 50;
  const tertiaryY = tertiary ? toBackgroundPosition(tertiary.y) : 50;
  const deltaX = secondaryX - primaryX;
  const deltaY = secondaryY - primaryY;
  const gradientAngle = Math.abs(deltaX) < 4 && Math.abs(deltaY) < 4
    ? 160
    : Math.round((Math.atan2(deltaX, -deltaY) * 180) / Math.PI + 360) % 360;

  return {
    ...primary,
    secondaryHue: secondary?.hue ?? primary.hue,
    secondarySaturation: secondary?.saturation ?? primary.saturation,
    secondaryStrength: secondary ? Math.min(secondary.weight / primary.weight, 1) : 0,
    tertiaryHue: tertiary?.hue ?? secondary?.hue ?? primary.hue,
    tertiarySaturation: tertiary?.saturation ?? secondary?.saturation ?? primary.saturation,
    tertiaryStrength: tertiary ? Math.min(tertiary.weight / primary.weight, 1) : 0,
    primaryX,
    primaryY,
    secondaryX,
    secondaryY,
    tertiaryX,
    tertiaryY,
    gradientAngle,
  };
}

module.exports = async function IpcMainEvent(win, app, lyricFunctions = {}) {
  const autoLaunch = require('./autoLaunch.cjs').createAutoLaunchController(app);
  for (const [channel, handler] of [
    ['get-auto-launch-state', () => autoLaunch.getState()],
    ['set-auto-launch-enabled', (enabled) => autoLaunch.setEnabled(enabled)],
  ]) {
    ipcMain.removeHandler(channel);
    ipcMain.handle(channel, (event, ...args) => {
      if (event.sender !== win.webContents) throw new Error('不允许访问自启设置');
      return handler(...args);
    });
  }
  let manualUpdateCheckRunning = false;
  const setManualUpdateCheckInProgress =
    typeof lyricFunctions.setManualUpdateCheckInProgress === "function"
      ? lyricFunctions.setManualUpdateCheckInProgress
      : () => {};
  const Store = await getElectronStore();
  const settingsStore = new Store({ name: "settings" });
  const lastPlaylistStore = new Store({ name: "lastPlaylist" });
  const lastPlaybackProgressStore = new Store({ name: "lastPlaybackProgress" });
  const updateController = require("./appUpdater").getAppUpdater(win, app);
  ipcMain.removeHandler("get-app-update-state");
  ipcMain.handle("get-app-update-state", () => updateController.getState());
  ipcMain.removeHandler("save-playback-for-update");
  ipcMain.handle("save-playback-for-update", (event, requestId, playlist) => {
    if (event.sender !== win.webContents || !updateController.isSaveRequest(requestId)) return false;
    if (!saveStoredPlaylistPayload(playlist)) return false;
    updateController.playbackSaved(requestId);
    return true;
  });
  const musicVideoStore = new Store({ name: "musicVideo" });
  const localMusicStore = new Store({ name: "localMusic" });
  const otherAudioMonitor = replaceOtherAudioMonitor({
    onStateChange: (active) => {
      if (win.isDestroyed() || win.webContents.isDestroyed()) return;
      win.webContents.send("other-audio-state-changed", {
        supported: process.platform === "win32",
        active,
      });
    },
  });
  const disposeOtherAudioMonitor = () => otherAudioMonitor.destroy();
  win.once("closed", disposeOtherAudioMonitor);
  app.once("will-quit", disposeOtherAudioMonitor);
  ipcMain.removeHandler("get-other-audio-monitor-state");
  ipcMain.handle("get-other-audio-monitor-state", () =>
    otherAudioMonitor.getState(),
  );
  ipcMain.removeHandler("performance:process-snapshot");
  ipcMain.removeHandler("performance:save-animation-report");
  for (const action of ['start', 'stop']) ipcMain.removeHandler(`performance:animation-cpu-${action}`);
  if (require('./animationDiagnosticGate.cjs').animationDiagnosticsAllowed(app)) {
  const animationCpuProfiler = require('./animationCpuProfiler.cjs').createAnimationCpuProfiler(win.webContents);
  for (const action of ['start', 'stop']) {
    const channel = `performance:animation-cpu-${action}`;
    ipcMain.removeHandler(channel);
    ipcMain.handle(channel, (event) => {
      if (event.sender !== win.webContents) throw new Error('不允许的诊断来源');
      return animationCpuProfiler[action]();
    });
  }
  ipcMain.handle("performance:save-animation-report", async (event, json) => {
    try {
      return await require('./animationReport.cjs').saveAnimationReport({ event, win, dialog, app, json });
    } catch (error) {
      return { error: String(error?.message || error) };
    }
  });
  }
  ipcMain.handle("performance:process-snapshot", async () => ({
    main: await process.getProcessMemoryInfo(),
    rendererPid: win.webContents.getOSProcessId(),
    ipcListeners: Object.fromEntries(
      ipcMain.eventNames().map((channel) => [
        String(channel),
        ipcMain.listenerCount(channel),
      ]),
    ),
    processes: app.getAppMetrics().map(({ pid, type, memory }) => ({
      pid,
      type,
      memory,
    })),
  }));
  const initialSettings = await settingsStore.get("settings");
  otherAudioMonitor.setEnabled(
    initialSettings?.music?.pauseOnOtherAudio === true,
  );

  // 全局存储桌面歌词窗口引用
  let globalLyricWindow = null;
  // win.on('restore', () => {
  // win.webContents.send('lyric-control')
  // })
  ipcMain.on("window-min", () => {
    win.minimize();
  });
  const sendWindowMaximizedState = () => {
    if (win.isDestroyed() || win.webContents.isDestroyed()) return;
    win.webContents.send("window-maximized-changed", win.isMaximized());
  };

  ipcMain.removeHandler("window-is-maximized");
  ipcMain.handle("window-is-maximized", () => win.isMaximized());

  ipcMain.on("window-max", () => {
    if (win.isMaximized()) {
      win.unmaximize();
    } else {
      win.maximize();
    }
  });

  win.on("maximize", () => {
    sendWindowMaximizedState();
  });

  win.on("unmaximize", () => {
    sendWindowMaximizedState();
  });

  win.on("restore", () => {
    sendWindowMaximizedState();
  });
  ipcMain.on("window-close", async () => {
    const settings = await settingsStore.get("settings");
    const quitAppPreference = settings?.other?.quitApp === "quit" ? "quit" : "minimize";
    if (quitAppPreference == "minimize") {
      win.hide();
    } else if (quitAppPreference == "quit") {
      win.close();
    }
  });
  ipcMain.on("to-register", (e, url) => {
    if (shouldOpenExternally(url)) void shell.openExternal(url);
  });
  ipcMain.on("download-start", () => {
    win.webContents.send("download-next");
  });
  ipcMain.handle("get-image-base64", async (e, filePath) => {
    try {
      // 显式禁用跳过封面，避免新版库默认不读取封面
      const data = await parseFile(filePath, { skipCovers: false }).catch(
        () => null,
      );
      const picArr =
        data && data.common && Array.isArray(data.common.picture)
          ? data.common.picture
          : null;
      const pic = picArr && picArr.length > 0 ? picArr[0] : null;
      if (pic && pic.data) {
        let mime =
          pic.format && String(pic.format).startsWith("image/")
            ? pic.format
            : null;
        if (!mime) {
          // 简单的文件头嗅探，兜底 MIME
          const buf = Buffer.from(pic.data);
          if (
            buf.length > 12 &&
            buf[0] === 0x89 &&
            buf[1] === 0x50 &&
            buf[2] === 0x4e &&
            buf[3] === 0x47
          )
            mime = "image/png";
          else if (
            buf.length > 3 &&
            buf[0] === 0xff &&
            buf[1] === 0xd8 &&
            buf[2] === 0xff
          )
            mime = "image/jpeg";
          else mime = "image/jpeg";
        }
        return `data:${mime};base64,${Buffer.from(pic.data).toString("base64")}`;
      }

      // 若无内嵌封面，尝试同名图片或常见封面文件
      const parsed = path.parse(filePath);
      const candidates = [
        path.join(parsed.dir, parsed.name + ".jpg"),
        path.join(parsed.dir, parsed.name + ".jpeg"),
        path.join(parsed.dir, parsed.name + ".png"),
        path.join(parsed.dir, parsed.name + ".webp"),
        path.join(parsed.dir, "cover.jpg"),
        path.join(parsed.dir, "folder.jpg"),
        path.join(parsed.dir, "cover.png"),
        path.join(parsed.dir, "folder.png"),
      ];
      const mapMime = (p) => {
        const ext = (p.split(".").pop() || "").toLowerCase();
        if (ext === "png") return "image/png";
        if (ext === "webp") return "image/webp";
        return "image/jpeg";
      };
      for (const p of candidates) {
        try {
          if (fs.existsSync(p)) {
            const b64 = fs.readFileSync(p).toString("base64");
            return `data:${mapMime(p)};base64,${b64}`;
          }
        } catch (_) {
          /* ignore */
        }
      }
    } catch (e) {
      // ignore
    }
    return null;
  });
  ipcMain.handle("cloud-music:metadata", (_event, options) =>
    loadCloudMusicMetadata(options),
  );
  ipcMain.handle("remote-audio:metadata", (_event, options) =>
    loadRemoteAudioMetadata(options),
  );
  ipcMain.handle("cover-palette", async (_event, imageUrl) => {
    if (typeof imageUrl !== "string" || !/^https?:\/\//i.test(imageUrl)) return null;

    try {
      const response = await axios.get(imageUrl, {
        responseType: "arraybuffer",
        timeout: 8000,
        maxContentLength: 5 * 1024 * 1024,
        headers: { Referer: "https://www.kugou.com/" },
      });
      const { data, info } = await sharp(response.data)
        .resize(64, 64, { fit: "cover" })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      return getCoverThemePalette(data, info.width, info.height);
    } catch (_) {
      return null;
    }
  });
  const normalizeStoredProgress = (progressState) => {
    if (!progressState || typeof progressState !== "object") return null;

    const progress = Number(progressState.progress);
    const currentIndex = Number(progressState.currentIndex);
    return {
      progress: Number.isFinite(progress) && progress >= 0 ? progress : 0,
      songId: progressState.songId ?? null,
      currentIndex:
        Number.isFinite(currentIndex) && currentIndex >= 0
          ? Math.floor(currentIndex)
          : 0,
      updatedAt: Date.now(),
    };
  };
  const getProgressFromStoredPlaylist = (playlist) => {
    if (!playlist || typeof playlist !== "object") return null;
    return normalizeStoredProgress({
      progress: playlist.progress,
      songId: playlist.songId,
      currentIndex: playlist.currentIndex,
    });
  };
  const saveStoredPlaylistPayload = (playlist) => {
    try {
      const parsedPlaylist = JSON.parse(playlist);
      if (!parsedPlaylist || typeof parsedPlaylist !== "object") return false;

      lastPlaylistStore.set("playlist", parsedPlaylist);
      const progressState = getProgressFromStoredPlaylist(parsedPlaylist);
      if (progressState) lastPlaybackProgressStore.set("progress", progressState);
      return true;
    } catch (error) {
      console.error("保存上次播放列表失败:", error);
      return false;
    }
  };
  const mergeStoredPlaybackProgress = (playlist) => {
    if (!playlist || typeof playlist !== "object") return null;

    const progressState = lastPlaybackProgressStore.get("progress");
    if (!progressState || typeof progressState !== "object") return playlist;

    return {
      ...playlist,
      progress: progressState.progress,
      songId: progressState.songId,
      currentIndex: progressState.currentIndex,
      updatedAt: progressState.updatedAt,
    };
  };

  const themeStore = new Store({ name: "theme" });
  ipcMain.handle("theme:save-snapshot", async (_event, snapshot) => {
    try {
      await themeStore.set("themeSnapshot", snapshot);
      return true;
    } catch (err) {
      console.warn("Save theme snapshot failed:", err);
      return false;
    }
  });
  ipcMain.handle("theme:get-snapshot", async () => {
    try {
      return await themeStore.get("themeSnapshot");
    } catch (_) {
      return null;
    }
  });

  ipcMain.on("set-settings", (e, settings) => {
    const parsedSettings = normalizeStoredSettings(JSON.parse(settings), app.getVersion());
    settingsStore.set("settings", parsedSettings);
    otherAudioMonitor.setEnabled(
      parsedSettings.music.pauseOnOtherAudio === true,
    );
    registerShortcuts(win);
  });
  ipcMain.handle("get-settings", async () => {
    const settings = await settingsStore.get("settings");
    if (settings) {
      const normalizedSettings = normalizeStoredSettings(settings, app.getVersion());
      settingsStore.set("settings", normalizedSettings);
      if (settings.other?.shortcutDefaultsShiftV1 !== true) registerShortcuts(win, app);
      return normalizedSettings;
    } else {
      let initSettings = {
        _appVersion: app.getVersion(),
        music: {
          level: defaultMusicLevel,
          lyricSize: "20",
          tlyricSize: "14",
          rlyricSize: "12",
          lyricInterlude: 13,
          searchAssistLimit: 8,
          showSongTranslation: true,
          audioVisualizer: false,
          autoPlayOnStartup: false,
          pauseOnOtherAudio: false,
          loudnessNormalization: false,
          coverSize: 400,
        },
        local: {
          videoFolder: null,
          downloadFolder: null,
          downloadCreateSongFolder: false,
          downloadSaveLyricFile: false,
          localFolder: [],
        },
        shortcuts: [
          {
            id: "play",
            name: "播放/暂停",
            shortcut: "CommandOrControl+P",
            globalShortcut: "CommandOrControl+Shift+P",
          },
          {
            id: "last",
            name: "上一首",
            shortcut: "CommandOrControl+Left",
            globalShortcut: "CommandOrControl+Shift+Left",
          },
          {
            id: "next",
            name: "下一首",
            shortcut: "CommandOrControl+Right",
            globalShortcut: "CommandOrControl+Shift+Right",
          },
          {
            id: "volumeUp",
            name: "增加音量",
            shortcut: "CommandOrControl+Up",
            globalShortcut: "CommandOrControl+Shift+Up",
          },
          {
            id: "volumeDown",
            name: "减少音量",
            shortcut: "CommandOrControl+Down",
            globalShortcut: "CommandOrControl+Shift+Down",
          },
          {
            id: "processForward",
            name: "快进(3s)",
            shortcut: "CommandOrControl+]",
            globalShortcut: "CommandOrControl+Shift+]",
          },
          {
            id: "processBack",
            name: "后退(3s)",
            shortcut: "CommandOrControl+[",
            globalShortcut: "CommandOrControl+Shift+[",
          },
        ],
        other: {
          globalShortcuts: true,
          enableUpdate: true,
          startupAnimation: "dynamic",
          startupAnimationMigrationV2: true,
          quitApp: "minimize",
          customFont: "",
          customFontLabel: "",
        },
      };
      initSettings = normalizeStoredSettings(initSettings, app.getVersion());
      settingsStore.set("settings", initSettings);
      registerShortcuts(win);
      return initSettings;
    }
  });
  const openDirectoryDialog = async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      properties: ["openDirectory"],
    });
    if (canceled) {
      return null;
    } else {
      return normalizeDirectoryPath(filePaths[0]);
    }
  };
  ipcMain.handle("system-fonts:list", () => listSystemFonts());
  ipcMain.handle("dialog:openDirectory", openDirectoryDialog);
  ipcMain.handle("dialog:openFile", openDirectoryDialog);

  const readLocalMusicVideoPool = async () =>
    normalizeLocalMusicVideoPool(
      await musicVideoStore.get("localMusicVideoPool"),
    );
  const writeLocalMusicVideoPool = async (videos) => {
    const normalized = normalizeLocalMusicVideoPool(videos);
    await musicVideoStore.set("localMusicVideoPool", normalized);
    return normalized;
  };
  const getLocalMusicVideoPoolPayload = async () => ({
    videos: (await readLocalMusicVideoPool()).map(describeLocalMusicVideo),
  });

  ipcMain.handle("music-video-pool:get", getLocalMusicVideoPoolPayload);
  ipcMain.handle("music-video-pool:add", async () => {
    const currentVideos = await readLocalMusicVideoPool();
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: "选择本地音乐视频",
      properties: ["openFile", "multiSelections"],
      filters: [
        {
          name: "视频文件",
          extensions: ["mp4", "m4v", "webm", "mov"],
        },
      ],
    });

    if (canceled) {
      return {
        canceled: true,
        addedCount: 0,
        ...(await getLocalMusicVideoPoolPayload()),
      };
    }

    // ponytail: keep user videos as external references; add managed imports/transcoding only if codec support becomes a real need.
    const selectedVideos = normalizeLocalMusicVideoPool(filePaths).filter(
      (filePath) => describeLocalMusicVideo(filePath).available,
    );
    const nextVideos = await writeLocalMusicVideoPool([
      ...currentVideos,
      ...selectedVideos,
    ]);

    return {
      canceled: false,
      addedCount: nextVideos.length - currentVideos.length,
      videos: nextVideos.map(describeLocalMusicVideo),
    };
  });
  ipcMain.handle("music-video-pool:remove", async (_event, filePath) => {
    const normalizedPath = normalizeLocalMusicVideoPath(filePath);
    if (!normalizedPath) return getLocalMusicVideoPoolPayload();

    const targetKey = getLocalMusicVideoPathKey(normalizedPath);
    const nextVideos = (await readLocalMusicVideoPool()).filter(
      (videoPath) => getLocalMusicVideoPathKey(videoPath) !== targetKey,
    );
    await writeLocalMusicVideoPool(nextVideos);
    return { videos: nextVideos.map(describeLocalMusicVideo) };
  });
  ipcMain.handle("music-video-pool:clear", async () => {
    await writeLocalMusicVideoPool([]);
    return { videos: [] };
  });
  ipcMain.on("register-shortcuts", () => {
    registerShortcuts(win, app);
  });
  ipcMain.on("unregister-shortcuts", (_event, includeGlobal = false) => {
    Menu.setApplicationMenu(null);
    if (includeGlobal) globalShortcut.unregisterAll();
  });
  ipcMain.on("save-last-playlist", (e, playlist) => {
    saveStoredPlaylistPayload(playlist);
  });
  ipcMain.on("save-last-playback-progress", (e, progressState) => {
    const normalizedProgress = normalizeStoredProgress(progressState);
    if (!normalizedProgress) return;
    lastPlaybackProgressStore.set("progress", normalizedProgress);
  });
  ipcMain.on("exit-app", (e, playlist) => {
    saveStoredPlaylistPayload(playlist);
    app.exit();
  });
  ipcMain.handle("get-last-playlist", async () => {
    const lastPlaylist = await lastPlaylistStore.get("playlist");
    if (lastPlaylist) return mergeStoredPlaybackProgress(lastPlaylist);
    else return null;
  });

  const deleteMusicVideoCacheFiles = async () => {
    const settings = await settingsStore.get("settings");
    const folderPath = normalizeDirectoryPath(settings?.local?.videoFolder);
    if (!folderPath) return 0;

    const rootPath = path.resolve(folderPath);
    const musicVideo = await musicVideoStore.get("musicVideo");
    if (!Array.isArray(musicVideo)) return 0;
    const externalPoolPaths = new Set(
      (await readLocalMusicVideoPool()).map(getLocalMusicVideoPathKey),
    );

    let deleted = 0;
    for (const item of musicVideo) {
      const itemPath = typeof item?.path === "string" ? item.path : "";
      if (!itemPath) continue;

      const filePath = path.resolve(itemPath);
      if (externalPoolPaths.has(getLocalMusicVideoPathKey(filePath))) continue;
      if (filePath !== rootPath && !filePath.startsWith(rootPath + path.sep)) {
        continue;
      }

      try {
        const stats = fs.statSync(filePath);
        if (!stats.isFile()) continue;
        fs.unlinkSync(filePath);
        deleted += 1;
      } catch (_) {}
    }

    return deleted;
  };

  const clearCacheStores = async ({ deleteVideoFiles = false } = {}) => {
    const deletedMusicVideoFiles = deleteVideoFiles
      ? await deleteMusicVideoCacheFiles()
      : 0;

    await Promise.all([
      lastPlaylistStore.clear(),
      lastPlaybackProgressStore.clear(),
      musicVideoStore.clear(),
      localMusicStore.clear(),
    ]);

    return { deletedMusicVideoFiles };
  };

  ipcMain.handle("clear-all-cache-data", async () => {
    try {
      const result = await clearCacheStores({ deleteVideoFiles: true });

      if (session.defaultSession) {
        await session.defaultSession.clearCache();
        await session.defaultSession.clearStorageData({
          storages: [
            "filesystem",
            "indexdb",
            "shadercache",
            "websql",
            "serviceworkers",
            "cachestorage",
          ],
        });
      }

      console.log("[cache] 已清除所有可重建缓存数据");
      return { success: true, ...result };
    } catch (err) {
      console.error("[cache] 清除缓存失败:", err);
      return { success: false, error: err.message };
    }
  });

  // 重置所有持久化数据（用于修复旧版本数据残留问题）
  ipcMain.handle("reset-all-data", async () => {
    try {
      await settingsStore.clear();
      await clearCacheStores();
      console.log("[reset] 已清除所有 electron-store 持久化数据");
      // 通知渲染进程也清理 localStorage
      if (win && !win.isDestroyed()) {
        win.webContents.send("reset-local-storage");
      }
      return { success: true };
    } catch (err) {
      console.error("[reset] 清除数据失败:", err);
      return { success: false, error: err.message };
    }
  });
  ipcMain.on("open-local-folder", (e, path) => {
    try {
      const targetPath = normalizeDirectoryPath(path);
      if (!targetPath) return;

      const stats = fs.statSync(targetPath);
      if (stats.isDirectory()) {
        shell.openPath(targetPath);
        return;
      }
    } catch (_) {}

    shell.showItemInFolder(path);
  });
  ipcMain.handle("get-request-data", async (e, request) => {
    const result = await axios.get(request.url, request.option);
    return result.data;
  });
  ipcMain.handle("get-bili-qr-login-cookies", async (e, loginUrl) => {
    let currentUrl;
    try {
      currentUrl = new URL(loginUrl);
    } catch (_) {
      throw new Error("哔哩哔哩登录回调地址无效");
    }

    const isBiliLoginUrl = (url) =>
      url.protocol === "https:" &&
      (url.hostname.endsWith(".bilibili.com") || url.hostname.endsWith(".biligame.com"));
    if (!isBiliLoginUrl(currentUrl)) {
      throw new Error("哔哩哔哩登录回调地址不受信任");
    }

    const cookies = [];
    for (let redirects = 0; redirects < 5; redirects += 1) {
      const response = await axios.get(currentUrl.toString(), {
        headers: {
          Referer: "https://www.bilibili.com/",
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        },
        maxRedirects: 0,
        validateStatus: (status) => status >= 200 && status < 400,
      });
      cookies.push(...(response.headers["set-cookie"] || []));
      if (cookies.some((cookie) => cookie.startsWith("SESSDATA="))) break;

      const location = response.headers.location;
      if (!location) break;
      currentUrl = new URL(location, currentUrl);
      if (!isBiliLoginUrl(currentUrl)) {
        throw new Error("哔哩哔哩登录跳转地址不受信任");
      }
    }

    return cookies;
  });
  async function searchMusicVideo(id) {
    if (musicVideoStore.has("musicVideo")) {
      const result = await musicVideoStore.get("musicVideo");
      const index = (result || []).findIndex((music) => music.id == id);
      if (index != -1) {
        return { data: result[index], index: index };
      } else return false;
    } else return false;
  }
  async function saveMusicVideo(data) {
    if (musicVideoStore.has("musicVideo")) {
      const musicVideo = await musicVideoStore.get("musicVideo");
      searchMusicVideo(data.id).then((result) => {
        if (result) musicVideo.splice(result.index, 1);
        musicVideo.push(data);
        musicVideoStore.set("musicVideo", musicVideo);
      });
    } else {
      musicVideoStore.set("musicVideo", [data]);
    }
  }
  function fileIsExists(path) {
    return new Promise((resolve, reject) => {
      fs.access(path, fs.constants.F_OK, (err) => {
        if (!err) resolve(true);
        else return resolve(false);
      });
    });
  }
  ipcMain.handle("get-bili-video", async (e, request) => {
    const settings = await settingsStore.get("settings");
    if (!settings.local.videoFolder) return "noSavePath";
    const videoPath = path.join(
      settings.local.videoFolder,
      request.option.params.cid +
        "_" +
        request.option.params.quality.substring(3) +
        ".mp4",
    );
    let returnCode = "success";
    let transcodeProc = null;
    let transcodeOutputPath = null;
    let requestCancel = null;
    if (await fileIsExists(videoPath)) {
      request.option.params.timing = JSON.parse(request.option.params.timing);
      request.option.params.path = videoPath;
      saveMusicVideo(request.option.params);
      return returnCode;
    } else {
      activeVideoDownloadCancel?.();
      let result;
      try {
        result = await axios({
          url: request.url,
          method: "get",
          headers: request.option.headers,
          responseType: "stream",
          onDownloadProgress: (progressEvent) => {
            let progress = Math.round(
              (progressEvent.loaded / progressEvent.total) * 100,
            );
            win.webContents.send("download-video-progress", progress);
            if (returnCode == "cancel") win.setProgressBar(-1);
            else win.setProgressBar(progress / 100);
          },
          cancelToken: new CancelToken(function executor(c) {
            requestCancel = c;
            activeVideoDownloadCancel = c;
          }),
        });
      } catch (error) {
        if (activeVideoDownloadCancel === requestCancel) {
          activeVideoDownloadCancel = null;
        }
        throw error;
      }
      const writer = fs.createWriteStream(videoPath);
      await result.data.pipe(writer);
      let settleDownload = null;
      const cancelListener = () => {
        if (returnCode === "cancel") return;
        returnCode = "cancel";
        if (transcodeProc) {
          try {
            transcodeProc.kill("SIGKILL");
          } catch (_) {}
          try {
            if (transcodeOutputPath) fs.unlinkSync(transcodeOutputPath);
          } catch (_) {}
          try {
            fs.unlinkSync(videoPath);
          } catch (_) {}
          win.setProgressBar(-1);
          settleDownload?.("cancel");
          return;
        }
        requestCancel?.();
        writer.once("close", () => {
          win.setProgressBar(-1);
          try {
            fs.unlinkSync(videoPath);
          } catch (_) {}
          settleDownload?.("cancel");
        });
        writer.close();
      };
      ipcMain.on("cancel-download-music-video", cancelListener);
      return new Promise((resolve, reject) => {
        settleDownload = resolve;
        writer.on("finish", async () => {
          if (returnCode == "cancel") {
            win.setProgressBar(-1);
            resolve(returnCode);
            return;
          }

          // 下载完成后，如编码为 HEVC，尝试自动转码为 H.264 提高兼容性
          const codec =
            request &&
            request.option &&
            request.option.params &&
            request.option.params.codec
              ? String(request.option.params.codec).toLowerCase()
              : "";
          const isHevc = /hev1|hvc1|hevc/.test(codec);

          const finalizeSave = () => {
            try {
              win.setProgressBar(-1);
            } catch (_) {}
            try {
              request.option.params.timing = JSON.parse(
                request.option.params.timing,
              );
            } catch (_) {}
            request.option.params.path = videoPath;
            saveMusicVideo(request.option.params);
            resolve("success");
          };

          if (isHevc && ffmpegPath) {
            try {
              const tmpOut = videoPath.replace(/\.mp4$/i, "_avc.mp4");
              transcodeOutputPath = tmpOut;
              // 开始转码，视频转 H.264，移除音频(-an)（B站 dash 为纯视频流）
              const args = [
                "-y",
                "-i",
                videoPath,
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "23",
                "-pix_fmt",
                "yuv420p",
                "-movflags",
                "faststart",
                "-an",
                tmpOut,
              ];
              transcodeProc = spawn(ffmpegPath, args, { windowsHide: true });

              transcodeProc.on("error", (err) => {
                if (returnCode === "cancel") return;
                console.warn(
                  "Transcode process failed to start, keeping original file:",
                  err && err.message ? err.message : err,
                );
                finalizeSave();
              });
              transcodeProc.on("exit", (code) => {
                if (returnCode === "cancel") return;
                if (code === 0) {
                  try {
                    fs.unlinkSync(videoPath);
                  } catch (_) {}
                  try {
                    fs.renameSync(tmpOut, videoPath);
                  } catch (e) {
                    console.warn(
                      "替换转码结果失败，使用转码文件路径:",
                      e && e.message ? e.message : e,
                    );
                    request.option.params.path = tmpOut;
                  }
                } else {
                  // 转码失败，保留原始文件
                  try {
                    fs.existsSync(tmpOut) && fs.unlinkSync(tmpOut);
                  } catch (_) {}
                  console.warn("转码失败，保留原始 HEVC 文件，可能无法播放");
                }
                finalizeSave();
              });
            } catch (err) {
              console.warn(
                "执行转码异常，保留原始文件:",
                err && err.message ? err.message : err,
              );
              finalizeSave();
            }
          } else {
            // 非 HEVC 或无 ffmpeg，直接保存
            finalizeSave();
          }
        });
        writer.on("error", () => {
          try {
            win.setProgressBar(-1);
          } catch (_) {}
          reject("failed");
        });
      }).finally(() => {
        ipcMain.removeListener("cancel-download-music-video", cancelListener);
        if (activeVideoDownloadCancel === requestCancel) {
          activeVideoDownloadCancel = null;
        }
      });
    }
  });
  ipcMain.handle("music-video-isexists", async (e, obj) => {
    console.log("检查视频是否存在 - 歌曲ID:", obj.id, "方法:", obj.method);
    const result = await searchMusicVideo(obj.id);
    console.log("searchMusicVideo 结果:", result);

    if (result) {
      if (obj.method == "get") return result;
      const file = await fileIsExists(result.data.path);
      console.log("文件是否存在:", file, "路径:", result.data.path);
      if (!file) return "404";
      else return result;
    } else {
      console.log("没有找到该歌曲的视频数据");
      return false;
    }
  });
  ipcMain.handle("clear-unused-video", async (e) => {
    const settings = await settingsStore.get("settings");
    const folderPath = settings.local.videoFolder;
    if (!folderPath) return "noSavePath";
    const musicVideo = await musicVideoStore.get("musicVideo");
    const localMusicVideoPool = await readLocalMusicVideoPool();
    const referencedVideoPaths = new Set(
      [
        ...(Array.isArray(musicVideo) ? musicVideo : []).map(
          (video) => video?.path,
        ),
        ...localMusicVideoPool,
      ]
        .map(normalizeLocalMusicVideoPath)
        .filter(Boolean)
        .map(getLocalMusicVideoPathKey),
    );
    const files = fs.readdirSync(folderPath);
    files.forEach((filename) => {
      const filePath = path.join(folderPath, filename);
      if (!referencedVideoPaths.has(getLocalMusicVideoPathKey(filePath))) {
        fs.unlinkSync(filePath);
      }
    });
    return true;
  });
  ipcMain.handle("delete-music-video", async (e, id) => {
    const musicVideo = await musicVideoStore.get("musicVideo");
    return new Promise((resolve, reject) => {
      searchMusicVideo(id).then((result) => {
        if (result) {
          musicVideo.splice(result.index, 1);
          musicVideoStore.set("musicVideo", musicVideo);
          resolve(true);
        } else resolve(false);
      });
    });
  });
  //获取本地歌词
  ipcMain.handle("get-local-music-lyric", async (e, filePath) => {
    return loadLocalLyricPayload(filePath);
  });
  ipcMain.on("copy-txt", (e, txt) => {
    clipboard.writeText(txt);
  });
  ipcMain.on("set-window-title", (e, title) => {
    win.setTitle(title);
  });

  // 处理更新 Dock 菜单的事件（仅限 macOS，有效负载保护）
  ipcMain.on("update-dock-menu", (e, songInfo) => {
    // 非 macOS 直接忽略，防止误调用引发标题回退等副作用
    if (process.platform !== "darwin") return;

    // 基本负载校验：需要包含 name 与 artist 字段
    if (!songInfo || typeof songInfo !== "object" || !songInfo.name) return;

    // 通知主进程窗口处理 Dock 菜单与菜单栏
    win.emit("update-dock-menu", songInfo);
  });

  // 桌面歌词相关 IPC 处理
  const {
    createLyricWindow,
    closeLyricWindow,
    setLyricWindowMovable,
    getLyricWindow,
  } = lyricFunctions;

  ipcMain.handle("create-lyric-window", async () => {
    try {
      if (createLyricWindow) {
        const lyricWin = createLyricWindow();
        if (lyricWin) {
          globalLyricWindow = lyricWin;

          // 监听窗口关闭事件
          lyricWin.on("closed", () => {
            globalLyricWindow = null;
          });

          return { success: true, message: "桌面歌词窗口已创建" };
        } else {
          return { success: false, message: "创建窗口失败" };
        }
      }
      return { success: false, message: "桌面歌词功能不可用" };
    } catch (error) {
      return { success: false, message: "创建失败" };
    }
  });

  ipcMain.handle("close-lyric-window", async () => {
    try {
      if (closeLyricWindow) {
        closeLyricWindow();
        return { success: true, message: "桌面歌词窗口已关闭" };
      }
      return { success: false, message: "桌面歌词功能不可用" };
    } catch (error) {
      return { success: false, message: "关闭失败" };
    }
  });

  ipcMain.handle("set-lyric-window-movable", async (event, movable) => {
    try {
      if (setLyricWindowMovable) {
        setLyricWindowMovable(movable);
        return { success: true, message: "窗口移动状态已更新" };
      }
      return { success: false, message: "桌面歌词功能不可用" };
    } catch (error) {
      return { success: false, message: "设置失败" };
    }
  });

  ipcMain.on("lyric-window-ready", () => {});

  ipcMain.on("update-lyric-data", (event, data) => {
    let lyricWindow = globalLyricWindow;
    if (!lyricWindow && getLyricWindow) {
      lyricWindow = getLyricWindow();
    }

    if (lyricWindow && !lyricWindow.isDestroyed()) {
      lyricWindow.webContents.send("lyric-update", data);
    }
  });

  ipcMain.on("request-lyric-data", (event) => {
    win.webContents.send("get-current-lyric-data");
  });

  ipcMain.handle("seek-desktop-lyric", (event, position) => {
    const lyricWindow = getLyricWindow && getLyricWindow();
    if (
      !lyricWindow ||
      lyricWindow.isDestroyed() ||
      event.sender !== lyricWindow.webContents ||
      typeof position !== "number" ||
      !Number.isFinite(position) ||
      position < 0
    ) {
      return { success: false, error: "播放位置无效" };
    }
    if (!win || win.isDestroyed()) {
      return { success: false, error: "播放器窗口不存在" };
    }

    win.webContents.send("setPosition", position);
    return { success: true };
  });

  ipcMain.handle("control-desktop-lyric-playback", (event, action) => {
    const lyricWindow = getLyricWindow && getLyricWindow();
    if (
      !lyricWindow ||
      lyricWindow.isDestroyed() ||
      event.sender !== lyricWindow.webContents ||
      !["previous", "playpause", "next"].includes(action)
    ) {
      return { success: false, error: "播放操作无效" };
    }
    if (!win || win.isDestroyed()) {
      return { success: false, error: "播放器窗口不存在" };
    }

    win.webContents.send(action);
    return { success: true };
  });

  ipcMain.on("current-lyric-data", (event, data) => {
    const lyricWindow = getLyricWindow && getLyricWindow();
    if (lyricWindow && !lyricWindow.isDestroyed()) {
      lyricWindow.webContents.send("lyric-update", data);
    }
  });

  ipcMain.handle("is-lyric-window-visible", () => {
    const lyricWindow = getLyricWindow && getLyricWindow();
    return lyricWindow && !lyricWindow.isDestroyed() && lyricWindow.isVisible();
  });

  // 调整桌面歌词窗口大小
  ipcMain.handle("resize-lyric-window", (event, { width, height }) => {
    const lyricWindow = getLyricWindow && getLyricWindow();
    if (lyricWindow && !lyricWindow.isDestroyed()) {
      try {
        lyricWindow.setSize(width, height);
        return { success: true };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }
    return { success: false, error: "窗口不存在" };
  });

  // 获取桌面歌词窗口位置与尺寸
  ipcMain.handle("get-lyric-window-bounds", () => {
    const lyricWindow = getLyricWindow && getLyricWindow();
    if (lyricWindow && !lyricWindow.isDestroyed()) {
      try {
        return lyricWindow.getBounds();
      } catch (error) {
        return null;
      }
    }
    return null;
  });

  // 移动桌面歌词窗口到指定坐标（基于屏幕坐标）
  ipcMain.on("move-lyric-window", (event, { x, y }) => {
    const lyricWindow = getLyricWindow && getLyricWindow();
    if (
      lyricWindow &&
      !lyricWindow.isDestroyed() &&
      typeof x === "number" &&
      typeof y === "number"
    ) {
      try {
        lyricWindow.setPosition(Math.round(x), Math.round(y));
      } catch (error) {
        // 忽略移动错误
      }
    }
  });

  // 按增量移动桌面歌词窗口（无需预先获取窗口位置）
  ipcMain.on("move-lyric-window-by", (event, { dx, dy }) => {
    if (process.platform === "darwin") return; // macOS 保持原生
    const lyricWindow = getLyricWindow && getLyricWindow();
    if (
      lyricWindow &&
      !lyricWindow.isDestroyed() &&
      typeof dx === "number" &&
      typeof dy === "number"
    ) {
      try {
        const { x, y } = lyricWindow.getBounds();
        lyricWindow.setPosition(Math.round(x + dx), Math.round(y + dy));
      } catch (error) {
        // 忽略移动错误
      }
    }
  });

  // 将窗口移动到指定位置，并强制保持给定宽高
  ipcMain.on("move-lyric-window-to", (event, { x, y, width, height }) => {
    if (process.platform === "darwin") return; // macOS 保持原生
    const lyricWindow = getLyricWindow && getLyricWindow();
    if (
      lyricWindow &&
      !lyricWindow.isDestroyed() &&
      typeof x === "number" &&
      typeof y === "number" &&
      typeof width === "number" &&
      typeof height === "number"
    ) {
      try {
        lyricWindow.setBounds({
          x: Math.round(x),
          y: Math.round(y),
          width: Math.round(width),
          height: Math.round(height),
        });
      } catch (error) {
        // 忽略移动错误
      }
    }
  });

  // 读取窗口最小/最大尺寸
  ipcMain.handle("get-lyric-window-min-max", () => {
    const lyricWindow = getLyricWindow && getLyricWindow();
    if (lyricWindow && !lyricWindow.isDestroyed()) {
      try {
        const [minWidth, minHeight] = lyricWindow.getMinimumSize();
        const [maxWidth, maxHeight] = lyricWindow.getMaximumSize();
        return { minWidth, minHeight, maxWidth, maxHeight };
      } catch (error) {
        return null;
      }
    }
    return null;
  });

  // 设置窗口最小/最大尺寸；精简模式会在缩放前等待该约束生效
  ipcMain.handle(
    "set-lyric-window-min-max",
    (_event, { minWidth, minHeight, maxWidth, maxHeight } = {}) => {
      const lyricWindow = getLyricWindow && getLyricWindow();
      if (lyricWindow && !lyricWindow.isDestroyed()) {
        try {
          if (![minWidth, minHeight, maxWidth, maxHeight].every(Number.isFinite)) {
            return { success: false, error: "窗口尺寸无效" };
          }

          const safeMinWidth = Math.max(0, Math.round(minWidth));
          const safeMinHeight = Math.max(0, Math.round(minHeight));
          const safeMaxWidth = Math.max(safeMinWidth, Math.round(maxWidth));
          const safeMaxHeight = Math.max(safeMinHeight, Math.round(maxHeight));
          lyricWindow.setMaximumSize(safeMaxWidth, safeMaxHeight);
          lyricWindow.setMinimumSize(safeMinWidth, safeMinHeight);
          return { success: true };
        } catch (error) {
          return { success: false, error: error.message };
        }
      }
      return { success: false, error: "窗口不存在" };
    },
  );

  // 设置窗口宽高比（Windows专用）
  ipcMain.on("set-lyric-window-aspect-ratio", (event, { aspectRatio }) => {
    if (process.platform === "darwin") return;
    const lyricWindow = getLyricWindow && getLyricWindow();
    if (lyricWindow && !lyricWindow.isDestroyed()) {
      try {
        const ratio = typeof aspectRatio === "number" ? aspectRatio : 0;
        lyricWindow.setAspectRatio(ratio > 0 ? ratio : 0);
      } catch (error) {
        // 忽略错误
      }
    }
  });

  // 读取内容区域的bounds（Windows专用）
  ipcMain.handle("get-lyric-window-content-bounds", () => {
    if (process.platform === "darwin") return null;
    const lyricWindow = getLyricWindow && getLyricWindow();
    if (lyricWindow && !lyricWindow.isDestroyed()) {
      try {
        return lyricWindow.getContentBounds();
      } catch (error) {
        return null;
      }
    }
    return null;
  });

  // 设置内容区域的bounds（Windows专用）
  ipcMain.on(
    "move-lyric-window-content-to",
    (event, { x, y, width, height }) => {
      if (process.platform === "darwin") return;
      const lyricWindow = getLyricWindow && getLyricWindow();
      if (
        lyricWindow &&
        !lyricWindow.isDestroyed() &&
        typeof x === "number" &&
        typeof y === "number" &&
        typeof width === "number" &&
        typeof height === "number"
      ) {
        try {
          lyricWindow.setContentBounds({
            x: Math.round(x),
            y: Math.round(y),
            width: Math.round(width),
            height: Math.round(height),
          });
        } catch (error) {
          // 忽略错误
        }
      }
    },
  );

  // 设置桌面歌词窗口的可调整大小状态（用于拖拽期间临时禁用）
  ipcMain.on("set-lyric-window-resizable", (event, { resizable }) => {
    if (process.platform !== "win32") return; // 仅Windows需要
    const lyricWindow = getLyricWindow && getLyricWindow();
    if (lyricWindow && !lyricWindow.isDestroyed()) {
      try {
        lyricWindow.setResizable(!!resizable);
      } catch (error) {
        // 忽略错误
      }
    }
  });

  ipcMain.on(
    "set-lyric-window-ignore-mouse-events",
    (event, { ignore } = {}) => {
      const lyricWindow = getLyricWindow && getLyricWindow();
      if (
        !lyricWindow ||
        lyricWindow.isDestroyed() ||
        event.sender !== lyricWindow.webContents
      ) {
        return;
      }

      try {
        lyricWindow.setIgnoreMouseEvents(Boolean(ignore), {
          forward: Boolean(ignore),
        });
      } catch (_) {
        // Ignore unsupported window-manager behavior.
      }
    },
  );

  // 处理桌面歌词窗口关闭通知
  ipcMain.on("lyric-window-closed", () => {
    // 通知主窗口桌面歌词已关闭
    win.webContents.send("desktop-lyric-closed");
  });

  // 处理应用更新相关的 IPC 事件
  ipcMain.on("check-for-update", async () => {
    if (manualUpdateCheckRunning || updateController.busy() || updateController.getState().status === 'ready') return;
    manualUpdateCheckRunning = true;
    setManualUpdateCheckInProgress(true);
    updateController.checking();

    let settings;
    try {
      settings = await settingsStore.get("settings");
    } catch (error) {
      manualUpdateCheckRunning = false;
      setManualUpdateCheckInProgress(false);
      win.webContents.send("update-error", error?.message || "读取更新设置失败");
      updateController.fail(error);
      return;
    }
    // 设置页关闭更新后，统一拦截所有手动检查入口，避免出现“开关关闭但仍然请求更新”的状态。
    if (settings?.other?.enableUpdate === false) {
      manualUpdateCheckRunning = false;
      setManualUpdateCheckInProgress(false);
      win.webContents.send("update-error", "应用更新已关闭，请先在设置中开启");
      updateController.fail(new Error("应用更新已关闭，请先在设置中开启"));
      return;
    }

    // 在 macOS 上，改为使用 GitHub API 手动检查
    if (process.platform === "darwin") {
      try {
        const current = app.getVersion();
        const api =
          "https://api.github.com/repos/Arihara-Satoru/Hydrogen-Music/releases/latest";
        const { data } = await axios.get(api, {
          headers: { "User-Agent": "HydrogenMusic-Updater" },
        });
        let latest = data.tag_name || data.name || "";
        if (typeof latest === "string" && latest.startsWith("v"))
          latest = latest.slice(1);

        const isNewer = (a, b) => {
          const pa = String(a)
            .split(".")
            .map((n) => parseInt(n, 10) || 0);
          const pb = String(b)
            .split(".")
            .map((n) => parseInt(n, 10) || 0);
          for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
            const da = pa[i] || 0,
              db = pb[i] || 0;
            if (da > db) return true;
            if (da < db) return false;
          }
          return false;
        };

        if (latest && isNewer(latest, current)) {
          const pageUrl =
            data.html_url ||
            `https://github.com/Arihara-Satoru/Hydrogen-Music/releases/tag/v${latest}`;
          console.log(
            "手动检查更新完成（macOS），发现新版本:",
            latest,
            pageUrl,
          );
          const updateInfo = {
            version: latest,
            releaseNotes: data.body || "",
            releaseDate: data.published_at || "",
          };
          updateController.available(updateInfo);
          win.webContents.send("manual-update-available", latest, pageUrl, updateInfo);
        } else {
          console.log("手动检查更新完成（macOS），当前已是最新版本");
          win.webContents.send("update-not-available");
          updateController.latest();
        }
      } catch (error) {
        console.error("手动检查更新失败（macOS）:", error);
        win.webContents.send("update-error", error.message || "检查更新失败");
        updateController.fail(error);
      } finally {
        manualUpdateCheckRunning = false;
        setManualUpdateCheckInProgress(false);
      }
      return;
    }

    // 其他平台走 electron-updater
    const { autoUpdater } = require("electron-updater");
    const cleanupManualUpdateListeners = () => {
      autoUpdater.removeListener("update-available", handleUpdateAvailable);
      autoUpdater.removeListener(
        "update-not-available",
        handleUpdateNotAvailable,
      );
      autoUpdater.removeListener("error", handleUpdateError);
      manualUpdateCheckRunning = false;
      setManualUpdateCheckInProgress(false);
    };
    // 为手动检查设置一次性事件监听器
    const handleUpdateAvailable = (info) => {
      if (!manualUpdateCheckRunning) return;
      console.log("手动检查更新完成，发现新版本:", info.version);
      win.webContents.send("manual-update-available", info.version, undefined, {
        version: info.version,
        releaseNotes: info.releaseNotes || "",
        releaseDate: info.releaseDate || "",
      });
      cleanupManualUpdateListeners();
    };
    const handleUpdateNotAvailable = () => {
      if (!manualUpdateCheckRunning) return;
      console.log("手动检查更新完成，当前已是最新版本");
      win.webContents.send("update-not-available");
      cleanupManualUpdateListeners();
    };
    const handleUpdateError = (error) => {
      if (!manualUpdateCheckRunning) return;
      console.error("手动检查更新失败:", error);
      win.webContents.send("update-error", error.message);
      cleanupManualUpdateListeners();
    };
    autoUpdater.once("update-available", handleUpdateAvailable);
    autoUpdater.once("update-not-available", handleUpdateNotAvailable);
    autoUpdater.once("error", handleUpdateError);
    try {
      const result = await autoUpdater.checkForUpdates();
      if (!result) {
        const error = new Error("开发环境无法检查安装包更新，请使用打包后的应用");
        updateController.fail(error);
        handleUpdateError(error);
      }
    } catch (error) {
      updateController.fail(error);
      handleUpdateError(error);
    }
  });

  ipcMain.on("download-update", (event) => {
    if (event.sender !== win.webContents) return;
    void updateController.download();
  });

  ipcMain.on("install-update", (event) => {
    if (event.sender !== win.webContents) return;
    void updateController.install();
  });

  ipcMain.on("cancel-update", (event) => {
    if (event.sender !== win.webContents) return;
    updateController.cancel();
  });
};
