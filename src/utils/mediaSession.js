import pinia from '../store/pinia'
import { computed, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { usePlayerStore } from '../store/playerStore'
import { startMusic, pauseMusic, playNext, playLast, changeProgress } from './player'
import { getSongDisplayName } from './songName'
import { resolveImageUrl } from './imageUtils'
import { hasTimedLyrics } from './lyricCore'
import { currentTimedLyric } from '../composables/usePlayerRuntime'

function getCurrentTrack(storeRefs) {
  const { songList, currentIndex } = storeRefs
  const list = songList.value || []
  const idx = typeof currentIndex.value === 'number' ? currentIndex.value : 0
  return list[idx] || null
}

function getArtworkForTrack(track, localBase64) {
  const arts = []
  if (localBase64) {
    arts.push({ src: localBase64 })
  }
  const cover = (track && (track.coverUrl || (track.al && track.al.picUrl) || track.blurPicUrl || track.img1v1Url)) || null
  if (cover) {
    // Use a single stable size to avoid artwork swaps in OS UI
    const sizes = [256]
    sizes.forEach(sz => arts.push({ src: resolveImageUrl(cover) }))
  }
  return arts
}

export function initMediaSession() {
  if (typeof navigator === 'undefined') return

  const platform = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || ''
  const isMac = /Mac/i.test(platform)
  if (!navigator.mediaSession) return

  const playerStore = usePlayerStore(pinia)
  const refs = storeToRefs(playerStore)
  const { playing, progress, time, playbackRate, localBase64Img, showSongTranslation } = refs
  const { bluetoothLyricsEnabled, lyric, songId } = refs
  const isWindowsDesktop = window.process?.platform === 'win32'
  const currentTrack = computed(() => getCurrentTrack(refs))
  const canSyncLyrics = computed(() => isWindowsDesktop && bluetoothLyricsEnabled.value === true && hasTimedLyrics(lyric.value))
  const bluetoothLyricTitle = computed(() => {
    if (!canSyncLyrics.value || !playing.value) return ''
    const line = currentTimedLyric.value
    if (!line || line.songId !== songId.value) return ''
    const track = currentTrack.value
    if (!track || songId.value == null || String(track.id) !== String(songId.value)) return ''
    const text = typeof line.row.lyric === 'string' ? line.row.lyric.trim() : ''
    return text === '纯音乐，请欣赏' ? '' : text
  })
  let trackTitle = ''

  // 平台与节流参数（封面仅换曲更新；进度略动态且限流）
  const POS_MIN_INTERVAL = 1000 // macOS 更保守，Windows/其他约 1s
  const POS_MIN_DELTA = 0.8 // 小于 ~0.8s 的微小变化不推送
  // 切歌后短时间内更积极同步（爆发窗口）
  const BURST_WINDOW_MS = 2000
  const POS_MIN_INTERVAL_BURST = 450
  const POS_MIN_DELTA_BURST = 0.2
  let lastPos = -1
  let lastDur = -1
  let lastTs = 0
  let burstUntil = 0
  const inBurst = () => Date.now() < burstUntil

  const updatePlaybackState = () => {
    try {
      navigator.mediaSession.playbackState = playing.value ? 'playing' : 'paused'
    } catch (_) {}
  }

  // 静态模式：允许在“重置”时将进度归零，即便时长未知
  const updatePosition = (opts = {}) => {
    const { forceZero = false, override } = opts || {}
    try {
      let duration = Number(time.value) || 0
      let position = Number(progress.value) || 0
      if (override && typeof override.duration === 'number') duration = override.duration
      if (override && typeof override.position === 'number') position = override.position
      if (forceZero) {
        duration = Number(override && typeof override.duration === 'number' ? override.duration : 0)
        position = 0
      }
      // Linux IPC 是可选桥接，不应阻断 Chromium/Windows 的媒体进度同步。
      try { window.playerApi?.sendPlayerCurrentTrackTime?.(position) } catch (_) {}
      lastDur = duration
      lastPos = position
      lastTs = Date.now()
      if (typeof navigator.mediaSession.setPositionState !== 'function') return
      // 允许 duration 为 0 用于“换曲瞬间归零”，随后真正时长会在加载完成时刷新
      const safeRate = Number.isFinite(Number(playbackRate?.value)) && Number(playbackRate.value) > 0 ? Number(playbackRate.value) : 1.0
      navigator.mediaSession.setPositionState({ duration, position, playbackRate: safeRate })
    } catch (_) {}
  }

  const updatePositionThrottled = (opts = {}) => {
    const { force = false } = opts || {}
    try {
      // macOS: 仅在爆发窗口或显式强制时做周期更新，避免封面闪烁
      if (isMac && !force && !inBurst()) return
      const dur = Number(time.value) || 0
      const pos = Number(progress.value) || 0
      const now = Date.now()
      const minInterval = inBurst() ? POS_MIN_INTERVAL_BURST : POS_MIN_INTERVAL
      const minDelta = inBurst() ? POS_MIN_DELTA_BURST : POS_MIN_DELTA
      const tooSoon = (now - lastTs) < minInterval
      const smallMove = Math.abs(pos - lastPos) < minDelta
      if (!force && (tooSoon || smallMove)) return
      updatePosition({ override: { duration: dur, position: pos } })
    } catch (_) {}
  }

  const updateMetadata = ({ resetPosition = true } = {}) => {
    const cur = currentTrack.value
    if (!cur) {
      trackTitle = ''
      try {
        if (isWindowsDesktop && navigator.mediaSession.metadata) navigator.mediaSession.metadata = null
      } catch (_) {}
      return
    }
    const title = getSongDisplayName(cur, 'Hydrogen Music', showSongTranslation.value)
    const artist = Array.isArray(cur.ar) ? cur.ar.map(a => a && a.name).filter(Boolean).join(', ') : (cur.artist || '')
    const album = (cur.al && cur.al.name) || cur.album || ''
    let artwork = getArtworkForTrack(cur, localBase64Img.value)
    if (isMac && artwork && artwork.length > 1) artwork = [artwork[0]]
    try {
      if (!artwork || artwork.length === 0) artwork = [{ src: '' }]
      const metadata = {
        title: title,
        artist: artist,
        album: album,
        artwork: artwork || [],
        length: Number(time.value) || 10,
        // 供 mpris 使用的附加字段
        trackId: (cur && (cur.id || cur.url || 'local')),
        url: (typeof cur.url === 'string') ? cur.url : ''
      }

      trackTitle = title
      navigator.mediaSession.metadata = new window.MediaMetadata({
        title: bluetoothLyricTitle.value || title, artist, album, artwork: metadata.artwork
      })
      // 发送给 mpris（Linux）桥接
      try { window.playerApi?.sendMetaData?.(metadata) } catch (_) {}
    } catch (_) {}
    if (!resetPosition) return
    updatePlaybackState()
    // 换曲瞬间：强制把位置归零，避免系统控件保留上一首进度
    updatePosition({ forceZero: true })
    // 开启爆发窗口：接下来几秒内更积极同步进度
    burstUntil = Date.now() + BURST_WINDOW_MS
  }

  // 使用明确的 play/pause 而不是切换，避免重复的佩戴指令反转播放状态。
  const actionHandlers = {
    play: () => { startMusic({ userInitiated: true }); updatePlaybackState(); updatePositionThrottled({ force: true }) },
    pause: () => { pauseMusic(); updatePlaybackState(); updatePositionThrottled({ force: true }) },
    previoustrack: () => playLast({ userInitiated: true }),
    nexttrack: () => playNext({ userInitiated: true }),
    stop: () => { pauseMusic(); updatePlaybackState(); updatePositionThrottled({ force: true }) },
    seekto: (details) => {
      if (details && typeof details.seekTime === 'number') {
        changeProgress(Math.max(0, Math.min(details.seekTime, Number(time.value) || 0)))
        updatePositionThrottled({ force: true })
      }
    },
    seekforward: (details) => {
      const offset = (details && details.seekOffset) || 5
      const pos = (Number(progress.value) || 0) + offset
      changeProgress(Math.max(0, Math.min(pos, Number(time.value) || 0)))
      updatePositionThrottled({ force: true })
    },
    seekbackward: (details) => {
      const offset = (details && details.seekOffset) || 5
      const pos = (Number(progress.value) || 0) - offset
      changeProgress(Math.max(0, Math.min(pos, Number(time.value) || 0)))
      updatePositionThrottled({ force: true })
    },
  }
  // 单个动作不受平台支持时，仍继续注册其他动作。
  for (const [action, handler] of Object.entries(actionHandlers)) {
    try {
      navigator.mediaSession.setActionHandler(action, handler)
    } catch (error) {
      console.warn(`系统媒体动作注册失败: ${action}`, error)
    }
  }

  // Static strategy
  // 1) 仅在曲目切换时设置元数据并进度归零
  watch(currentTrack, () => updateMetadata(), { immediate: true })
  watch(showSongTranslation, () => updateMetadata({ resetPosition: false }))
  if (isWindowsDesktop) {
    watch(bluetoothLyricTitle, (line) => {
      // 原地更新标题，避免逐句重发封面、重置进度或触发 Linux 元数据桥接。
      try {
        const metadata = navigator.mediaSession.metadata
        const title = line || trackTitle
        if (metadata && metadata.title !== title) metadata.title = title
      } catch (_) {}
    }, { flush: 'post' })
  }
  // 2) 仅在播放状态或倍速切换时刷新一次位置（不走每秒更新）
  watch([playing, playbackRate], () => { updatePlaybackState(); updatePositionThrottled({ force: true }) }, { immediate: true })

  // 2.5) 轻量动态：进度限流更新
  // macOS：仅在爆发窗口内生效；Windows/其他：常规节流
  watch([progress, time], () => updatePositionThrottled(), { immediate: true })

  // 3) 监听渲染层的显式 seek/加载完成事件，以便精准刷新一次
  try {
    window.addEventListener('mediaSession:seeked', (e) => {
      const detail = (e && e.detail) || {}
      const duration = typeof detail.duration === 'number' ? detail.duration : Number(time.value) || 0
      const position = typeof detail.toTime === 'number' ? detail.toTime : Number(progress.value) || 0
      updatePosition({ override: { duration, position } })
    })
    // 本地音乐封面异步到达后，补一次 metadata（仅当当前曲目未切换）
    window.addEventListener('mediaSession:updateArtwork', () => {
      // 仅刷新 metadata，不动 position，避免产生闪烁；macOS 下只更新一次 artwork
      updateMetadata({ resetPosition: false })
    })
  } catch (_) {}
}
