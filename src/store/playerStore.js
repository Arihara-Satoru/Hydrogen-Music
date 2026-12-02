import { defineStore } from "pinia";
import { getTogetherPersonalSnapshot } from '../utils/togetherBridge';
import { FURIGANA_SIZE } from '../utils/lyricFurigana';

function normalizePersistedVolume(value) {
    const volume = Number(value)
    if (!Number.isFinite(volume)) return 0.3
    if (volume > 1 && volume <= 100) return volume / 100
    return Math.max(0, Math.min(1, volume))
}

export function normalizePlaybackRate(value) {
    const rate = Number(value)
    if (!Number.isFinite(rate)) return 1
    return Math.round(Math.max(0.5, Math.min(2, rate)) * 100) / 100
}

function normalizePlayerStorePayload(key, value) {
    if (key !== 'playerStore' || typeof value !== 'string' || !value) return value

    try {
        const parsed = JSON.parse(value)
        if (!parsed || typeof parsed !== 'object') return value

        const nextPayload = { ...parsed }
        let changed = false

        if (parsed.volume !== undefined) {
            const normalizedVolume = normalizePersistedVolume(parsed.volume)
            if (normalizedVolume !== parsed.volume) {
                nextPayload.volume = normalizedVolume
                changed = true
            }
        }
        if (parsed.playbackRate !== undefined) {
            const normalizedRate = normalizePlaybackRate(parsed.playbackRate)
            if (normalizedRate !== parsed.playbackRate) {
                nextPayload.playbackRate = normalizedRate
                changed = true
            }
        }

        return changed ? JSON.stringify(nextPayload) : value
    } catch (_) {
        return value
    }
}

const persistedPlayerStorage = {
    getItem(key) {
        return normalizePlayerStorePayload(key, localStorage.getItem(key))
    },
    setItem(key, value) {
        const personal = getTogetherPersonalSnapshot()
        if (key === 'playerStore' && personal) {
            const payload = JSON.parse(value)
            for (const field of ['progress', 'listInfo', 'songId', 'currentIndex', 'time', 'quality', 'shuffleIndex']) payload[field] = personal[field]
            value = JSON.stringify(payload)
        }
        localStorage.setItem(key, value)
    },
    removeItem(key) {
        localStorage.removeItem(key)
    },
}

export const usePlayerStore = defineStore('playerStore', {
    state: () => {
        return {
            widgetState: true,//是否开启widget
            currentMusic: null,//播放列表的索引
            playing: false,//是否正在播放
            progress: 0,//进度条
            volume: 0.3,//音量
            playbackRate: 1,//播放倍速（0.5x - 2.0x）
            loudnessNormalization: false, // 本地实时均衡：自动补偿音量、收敛强弱差异并保护峰值
            loudnessNormalizationActive: false, // 当前音频已成功应用响度增益
            // volumeBeforeMuted: 0,//静音前音量
            playMode: 0,//0为顺序播放，1为列表循环，2为单曲循环，3为随机播放
            listInfo: null,
            songList: null,//播放列表
            shuffledList: null,//随机播放列表
            shuffleIndex: 0,//随机播放列表的索引
            songId: null,
            currentIndex: 0,
            time: 0, //歌曲总时长
            quality: null,
            playlistWidgetShow: false,
            playerChangeSong: false, //player页面切换歌曲更换歌名动画,
            lyric: null,
            lyricsObjArr: null,
            currentLyricIndex: -1, // 当前歌词索引，用于桌面歌词同步
            lyricSize: null,
            tlyricSize: null,
            rlyricSize: null,
            furiganaSize: FURIGANA_SIZE.default,
            lyricType: ['original'],
            lyricInterludeTime: null, //歌词间奏等待时间
            searchAssistLimit: 8, //搜索下拉面板显示数量
            lyricShow: false, //歌词是否显示
            lyricEle: null,//歌词DOM
            isLyricDelay: true, //调整进度的时候禁止赋予delay属性
            localBase64Img: null, //如果是本地歌曲，获取封面
            forbidLastRouter: false, //在主动跳转router时禁用回到上次离开的路由的地址功能
            musicVideo: false,
            musicVideoMode: 'song', // song: 单曲绑定视频，pool: 本地随机视频池
            musicVideoPoolRevision: 0,
            addMusicVideo: false,
            currentMusicVideo: null,
            musicVideoDOM: null,
            videoIsPlaying: false,
            playerShow: true,
            lyricBlur: false,
            lyricFurigana: false,
            showSongTranslation: true, // 歌曲名是否显示翻译（原名 (翻译)）
            audioVisualizer: false, // 是否显示顶部音频可视化
            bluetoothLyricsEnabled: false, // 借用 Windows 媒体标题逐句显示歌词
            isDesktopLyricOpen: false, // 桌面歌词是否打开
            desktopLyricEnabled: false, // 记住用户开关选择，重启时恢复；与实际窗口状态分开
            coverBlur: false, // 播放页使用封面模糊背景
            dynamicTheme: false, // 使用当前封面为全局背景取色
            customThemeColor: '', // 自定义全局背景颜色
            coverSize: 400,
            chorusMode: false, // 是否开启只听副歌模式
            currentChorus: null, // 当前歌曲副歌信息 { startTime, endTime, duration, segments }
        }
    },
    actions: {
    },
    selectedPersist: {
        storage: persistedPlayerStorage,
        pick: ['progress','volume','playbackRate','playMode','shuffleIndex','listInfo','songId','currentIndex','time','quality','lyricType','musicVideo','musicVideoMode','lyricBlur','lyricFurigana','showSongTranslation','audioVisualizer','bluetoothLyricsEnabled','desktopLyricEnabled','coverBlur','dynamicTheme','customThemeColor','chorusMode']
    },
})
