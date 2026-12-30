<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { songTime2 } from '../utils/player';
import VueSlider from 'vue-slider-component';
import PlayList from './PlayList.vue';
import OverflowMarquee from './base/OverflowMarquee.vue';
import SkeletonBox from './base/SkeletonBox.vue';
import { recordPlayerAnimationState } from '../utils/animationDiagnosticState';
import { startMusic, pauseMusic, playLast, playNext, changeProgress, changeProgressByDragStart, changeProgressByDragEnd, changePlayMode, toggleChorusMode, setPlaybackRate, loadSongChorus, likeSong, isSongLiked, syncFavoritePlaylistLikelist } from '../utils/player';
import { usePlayerStore } from '../store/playerStore';
import { useLocalStore } from '../store/localStore';
import { useOtherStore } from '../store/otherStore';
import { useUserStore } from '../store/userStore';
import { storeToRefs } from 'pinia';
import { toggleDesktopLyric } from '../utils/desktopLyric';
import { getSongDisplayName } from '../utils/songName';
import { vDelayedTooltip } from '../utils/delayedTooltip';
import { formatAudioInfo } from '../utils/quality';
import { resolveImageUrl, getDefaultCoverUrl } from '../utils/imageUtils';
import { useListenTogetherStore } from '../store/listenTogetherStore';
import { getFuriganaLines } from '../utils/lyricFurigana';

// 定义 props 和 emit
const props = defineProps({
    panelVisible: {
        type: Boolean,
        default: true,
    },
    rightPanelMode: {
        type: Number,
        default: 0,
    },
    commentCountBadge: {
        type: String,
        default: '',
    },
});

const emit = defineEmits(['update:rightPanelMode']);

// 切换右侧面板模式
const switchRightPanel = mode => {
    emit('update:rightPanelMode', mode);
};

const commentCountText = computed(() => props.commentCountBadge || '0');
const commentCountLen = computed(() => commentCountText.value.length);

const commentCountBadgeWidth = computed(() => {
    const len = commentCountLen.value;
    if (len <= 1) return 13.8;
    if (len === 2) return 14.9;
    if (len === 3) return 16.4;
    if (len === 4) return 18.4;
    if (len === 5) return 19.8;
    return 21.2;
});

const commentCountBadgeX = computed(() => 23.2 - commentCountBadgeWidth.value);
const commentCountBadgeCenterX = computed(() => commentCountBadgeX.value + commentCountBadgeWidth.value / 2);
const commentCountBadgeRx = computed(() => 4.6);

const commentCountFontSize = computed(() => {
    const len = commentCountLen.value;
    if (len <= 1) return 8.4;
    if (len === 2) return 8.0;
    if (len === 3) return 7.6;
    if (len === 4) return 7.1;
    if (len === 5) return 6.6;
    return 6.2;
});

const router = useRouter();
const localStore = useLocalStore();
const otherStore = useOtherStore();
const playerStore = usePlayerStore();
const userStore = useUserStore();
const { likelist } = storeToRefs(userStore);
const {
    playing,
    progress,
    volume,
    playbackRate,
    playMode,
    currentIndex,
    songList,
    songId,
    widgetState,
    lyricShow,
    lyricType,
    lyricFurigana,
    playlistWidgetShow,
    time,
    playerChangeSong,
    localBase64Img,
    musicVideo,
    addMusicVideo,
    videoIsPlaying,
    playerShow,
    listInfo,
    lyricsObjArr,
    currentLyricIndex, // 添加当前歌词索引
    isDesktopLyricOpen,
    coverBlur,
    showSongTranslation,
    chorusMode,
    currentChorus,
} = storeToRefs(playerStore);

// 检查是否在FM模式
const isInFMMode = computed(() => {
    return listInfo.value && listInfo.value.type === 'personalfm';
});

// 是否为电台(DJ)模式
const isDjMode = computed(() => listInfo.value && listInfo.value.type === 'dj');
const currentSong = computed(() => songList.value?.[currentIndex.value] || null);
// 视频交互取决于当前歌曲是否已加载视频，而不是音频此刻是否正在播放。
const videoCoverEnabled = computed(() => musicVideo.value && !!playerStore.currentMusicVideo?.path && playerStore.currentMusicVideo.id === songId.value);
const isCurrentSirenSong = computed(() => currentSong.value?.source === 'siren');
const isCurrentSongLiked = computed(() => isSongLiked(currentSong.value, likelist.value));

watch(
    () => [userStore.user?.userId, userStore.favoritePlaylistId],
    ([userId, favPlaylistId]) => {
        if (userId || favPlaylistId) {
            void syncFavoritePlaylistLikelist(favPlaylistId);
        }
    },
    { immediate: true }
);
const currentSongDisplayName = computed(() => getSongDisplayName(currentSong.value, '加载中...', showSongTranslation.value));
const canSelectLyrics = computed(() => !!currentSong.value && currentSong.value.type !== 'local' && !isCurrentSirenSong.value && !isDjMode.value);
const songInfoShow = ref(false);
const songInfoShowDelay = ref(false);
const songInfoLayer = ref(null);

const hasInfoValue = value => value !== undefined && value !== null && value !== '' && (!Array.isArray(value) || value.length > 0);
const firstInfoValue = (...values) => values.find(hasInfoValue);
const formatInfoList = value => (Array.isArray(value) ? value : [value])
    .map(item => (typeof item === 'object' ? item?.name || item?.author_name || item?.singername : item))
    .filter(hasInfoValue)
    .join(' / ');
const formatInfoDate = value => {
    if (!hasInfoValue(value)) return '';
    if (Number(value) === 0) return '';
    if (typeof value === 'number' || /^\d{10,13}$/.test(String(value))) {
        const timestamp = Number(value) < 1e12 ? Number(value) * 1000 : Number(value);
        const date = new Date(timestamp);
        if (!Number.isNaN(date.getTime())) return date.toISOString().slice(0, 10);
    }
    return String(value).slice(0, 10);
};
const formatInfoDuration = value => {
    const duration = Number(value);
    if (!Number.isFinite(duration) || duration <= 0) return '';
    return songTime2(duration);
};
const formatTempo = (bpmValue, typeValue) => {
    const bpm = Number(bpmValue);
    if (!Number.isFinite(bpm) || bpm <= 0) return '';
    const type = Number(typeValue);
    const description = { 1: '缓慢', 2: '舒缓', 3: '明快' }[type]
        || (bpm < 67 ? '缓慢' : bpm < 98 ? '舒缓' : '明快');
    return `${description}（每分钟 ${Math.round(bpm)} 拍）`;
};
const formatInfoFileSize = value => {
    const size = Number(value);
    if (!Number.isFinite(size) || size <= 0) return '';
    if (size < 1024) return `${size} B`;
    if (size < 1024 ** 2) return `${(size / 1024).toFixed(1)} KB`;
    return `${(size / 1024 ** 2).toFixed(1)} MB`;
};

const songInfoGroups = computed(() => {
    const song = currentSong.value;
    if (!song) return [];

    const actualLevel = String(song.actualLevel || song.quality || '').toLowerCase();
    const streamLevel = song.level || {};
    const album = song.al || song.album || song.albuminfo || song.album_info || {};
    const common = song.common || {};
    const format = song.format || {};
    const artists = firstInfoValue(song.ar, song.artists, song.authors, song.singerinfo, song.author_name, song.singername, common.artists);
    const rawDuration = Number(firstInfoValue(song.dt, song.duration, song.timelen));
    const duration = Number(time.value) || (song.type === 'local' ? Number(format.duration) : rawDuration > 1000 ? rawDuration / 1000 : rawDuration);
    const audioInfo = formatAudioInfo(song.type === 'local' ? format : streamLevel);
    const fileSize = firstInfoValue(
        streamLevel.size,
        actualLevel && song[`filesize_${actualLevel}`],
        song.filesize,
        song.size,
    );
    const addGroup = (title, items) => ({ title, items: items.filter(item => hasInfoValue(item.value)) });

    return [
        addGroup('基本信息', [
            { label: '歌曲', value: currentSongDisplayName.value },
            { label: '歌手', value: formatInfoList(artists) },
            { label: '专辑', value: firstInfoValue(album.name, album.album_name, song.album_name, common.album, song.belong) },
            { label: '发行日期', value: formatInfoDate(firstInfoValue(song.publish_date, song.publishTime, song.publish_time, common.date, common.year)) },
            { label: '语言', value: firstInfoValue(song.language, song.trans_param?.language) },
            { label: '流派', value: formatInfoList(firstInfoValue(song.genre, common.genre)) },
            { label: '别名', value: formatInfoList(firstInfoValue(song.alia, song.alias, song.ori_song_name, song.remark)) },
        ]),
        addGroup('音频信息', [
            { label: '时长', value: formatInfoDuration(duration) },
            { label: '节奏速度', value: formatTempo(song.bpm, song.bpm_type) },
            { label: '当前音质', value: (song.actualLevel || song.quality || '').toString().toUpperCase() },
            { label: '格式', value: audioInfo.format },
            { label: '码率', value: audioInfo.bitrate },
            { label: '采样率', value: audioInfo.sampleRate },
            { label: '位深', value: audioInfo.bitDepth },
            { label: '文件大小', value: formatInfoFileSize(fileSize) },
        ]),
        addGroup('平台信息', [
            { label: '歌曲 ID', value: song.id },
            { label: '音频 ID', value: song.audio_id },
            { label: '专辑音频 ID', value: firstInfoValue(song.album_audio_id, song.mixsongid, song.mixsong_id) },
            { label: '文件 ID', value: song.fileid },
            { label: '专辑 ID', value: firstInfoValue(album.id, album.album_id, song.album_id) },
            { label: '文件 Hash', value: firstInfoValue(song.hash, song.FileHash, song.file_hash) },
            { label: 'MV', value: firstInfoValue(song.mv, song.mvhash, song.video_id, song.mvdata?.id) },
            { label: '来源', value: song.source || song.type },
            { label: '可播放', value: typeof song.playable === 'boolean' ? (song.playable ? '是' : '否') : '' },
            { label: '发布状态', value: song.is_publish === 1 ? '已发布' : song.is_publish === 0 ? '未发布' : '' },
            { label: '付费类型代码', value: firstInfoValue(song.media_pay_type, song.pay_type) },
        ]),
    ].filter(group => group.items.length > 0);
});

const closeSongInfo = () => (songInfoShow.value = false);
const onSongInfoAfterEnter = () => (songInfoShowDelay.value = true);
const onSongInfoAfterLeave = () => (songInfoShowDelay.value = false);

const toggleCommentPanel = () => {
    switchRightPanel(props.rightPanelMode === 1 ? 0 : 1);
};

const toggleLyricSelectorPanel = () => {
    switchRightPanel(props.rightPanelMode === 2 ? 0 : 2);
};

const safeSliderRange = computed(() => {
    const currentTime = Number(time.value);
    const currentProgress = Number(progress.value);
    const normalizedTime = Number.isFinite(currentTime) && currentTime > 0 ? currentTime : 0;
    const normalizedProgress = Number.isFinite(currentProgress) && currentProgress > 0 ? currentProgress : 0;
    return Math.max(normalizedTime, normalizedProgress);
});

const safeSliderMax = ref(1);
const isProgressSeeking = ref(false);
const beginProgressSeek = () => {
    isProgressSeeking.value = true;
    changeProgressByDragStart();
};
const finishProgressSeek = async () => {
    if (!isProgressSeeking.value) return;
    changeProgressByDragEnd(sliderProgress.value);
    await nextTick();
    isProgressSeeking.value = false;
};

watch(
    () => [songId.value, safeSliderRange.value],
    ([, range], previousValue) => {
        const nextMax = Math.max(1, Math.ceil(Number(range) || 0));
        const songChanged = previousValue && previousValue[0] !== songId.value;
        safeSliderMax.value = songChanged ? nextMax : Math.max(safeSliderMax.value, nextMax);
    },
    { immediate: true },
);

watch(songId, closeSongInfo);
watch(songInfoShow, async visible => {
    if (!visible) return;
    await nextTick();
    songInfoLayer.value?.focus();
});

const sliderDuration = computed(() => {
    const currentTime = Number(time.value);
    return Number.isFinite(currentTime) && currentTime > 0 ? currentTime : safeSliderMax.value;
});

const sliderProgress = computed({
    get: () => {
        const currentProgress = Number(progress.value);
        if (!Number.isFinite(currentProgress) || currentProgress <= 0) return 0;
        return Math.min(currentProgress, safeSliderMax.value);
    },
    set: value => {
        const nextValue = Number(value);
        progress.value = Number.isFinite(nextValue) && nextValue > 0 ? Math.min(nextValue, safeSliderMax.value) : 0;
    },
});

// 确保当前歌曲副歌信息就绪
watch(
    () => [currentSong.value?.id, currentSong.value?.hash, currentSong.value?.FileHash],
    () => {
        const song = currentSong.value;
        if (!song) {
            currentChorus.value = null;
            return;
        }
        if (song.chorusSegment) {
            currentChorus.value = song.chorusSegment;
            return;
        }
        void loadSongChorus(song);
    },
    { immediate: true },
);

// 提取当前歌曲的所有副歌片段
const chorusSegments = computed(() => {
    if (!currentChorus.value) return [];
    if (Array.isArray(currentChorus.value.segments) && currentChorus.value.segments.length > 0) {
        return currentChorus.value.segments;
    }
    if (Number.isFinite(currentChorus.value.startTime) && Number.isFinite(currentChorus.value.endTime)) {
        return [currentChorus.value];
    }
    return [];
});

const hasChorus = computed(() => chorusSegments.value.length > 0 && sliderDuration.value > 0);

// 归一化为百分比坐标供进度条轨道渲染
const normalizedChorusSegments = computed(() => {
    const total = Number(sliderDuration.value);
    if (!total || total <= 0) return [];
    return chorusSegments.value.map((seg, idx) => {
        const startPercent = Math.max(0, Math.min(100, (seg.startTime / total) * 100));
        const endPercent = Math.max(0, Math.min(100, (seg.endTime / total) * 100));
        const widthPercent = Math.max(0.6, endPercent - startPercent);
        return {
            ...seg,
            index: idx,
            startPercent,
            endPercent,
            widthPercent,
        };
    });
});

// 当前正在播放或即将到来的副歌片段
const currentOrNextChorus = computed(() => {
    if (!chorusSegments.value.length) return null;
    const cur = Number(progress.value);
    const active = chorusSegments.value.find(
        seg => cur >= seg.startTime - 0.5 && cur <= seg.endTime + 0.5
    );
    if (active) return active;
    const next = chorusSegments.value.find(seg => cur < seg.startTime - 0.5);
    if (next) return next;
    return chorusSegments.value[0];
});

// 当前进度是否处在任意副歌区间内
const isCurrentlyInChorus = computed(() => {
    const cur = Number(progress.value);
    if (!Number.isFinite(cur) || cur <= 0) return false;
    return chorusSegments.value.some(
        seg => cur >= seg.startTime - 0.5 && cur <= seg.endTime + 0.5
    );
});

// 当前正在播放的副歌片段
const activeChorusSegment = computed(() => {
    if (!chorusSegments.value.length) return null;
    const cur = Number(progress.value);
    const active = chorusSegments.value.find(
        seg => cur >= seg.startTime - 0.5 && cur <= seg.endTime + 0.5
    );
    if (active) return active;
    return currentOrNextChorus.value;
});

// 计算副歌徽标在时间栏上的动态对齐位置（对齐于当前副歌区间正上方）
const chorusBadgeStyle = computed(() => {
    if (!activeChorusSegment.value || !sliderDuration.value) {
        return {
            left: '50%',
        };
    }
    const total = Number(sliderDuration.value);
    const seg = activeChorusSegment.value;
    const startPct = Math.max(0, Math.min(100, (seg.startTime / total) * 100));
    const endPct = Math.max(0, Math.min(100, (seg.endTime / total) * 100));
    const centerPct = (startPct + endPct) / 2;

    // 保持安全边距，避免与左侧当前时间和右侧总时间文字重叠
    const minCenter = 16;
    const maxCenter = 84;
    const safeCenter = Math.max(minCenter, Math.min(maxCenter, centerPct));

    return {
        left: `${safeCenter}%`,
    };
});

// 检查某个特定片段当前是否正在播放
const isProgressInSegment = (seg) => {
    const cur = Number(progress.value);
    return Number.isFinite(cur) && cur >= seg.startTime - 0.5 && cur <= seg.endTime + 0.5;
};

// 点击提示跳转至副歌
const seekToChorusTarget = () => {
    if (!currentOrNextChorus.value) return;
    changeProgress(currentOrNextChorus.value.startTime);
    if (!playing.value) {
        startMusic();
    }
};

const seekToSegment = (seg) => {
    if (!seg) return;
    changeProgress(seg.startTime);
    if (!playing.value) {
        startMusic();
    }
};

const chorusTooltipText = computed(() => {
    if (!currentOrNextChorus.value) return '';
    const range = `${songTime2(currentOrNextChorus.value.startTime)} - ${songTime2(currentOrNextChorus.value.endTime)}`;
    if (chorusMode.value) {
        return `当前已开启只听副歌模式 (${range})`;
    }
    return `当前正在播放副歌 (${range}) · 点击从头播放副歌`;
});
function normalizeSliderVolume(value) {
    const currentVolume = Number(value);
    if (!Number.isFinite(currentVolume)) return 0;
    if (currentVolume > 1 && currentVolume <= 100) return currentVolume / 100;
    return Math.max(0, Math.min(1, currentVolume));
}

const safeVolume = computed({
    get: () => normalizeSliderVolume(volume.value),
    set: value => {
        volume.value = normalizeSliderVolume(value);
    },
});

const PLAYBACK_RATE_PRESETS = Object.freeze([0.5, 0.75, 1, 1.25, 1.5, 2]);
const showSpeedControl = ref(false);

function normalizeSliderRate(value) {
    const currentRate = Number(value);
    if (!Number.isFinite(currentRate) || currentRate <= 0) return 1;
    return Math.round(Math.max(0.5, Math.min(2, currentRate)) * 100) / 100;
}

const isTogetherMode = computed(() => listInfo.value?.type === 'together');

const currentCoverUrl = computed(() => {
    const song = currentSong.value;
    if (!song) return '';
    if (song.type === 'local') {
        return localBase64Img.value || '';
    }
    let cover = song.coverUrl || song.al?.picUrl || song.blurPicUrl || song.img1v1Url || '';
    if (!cover && (isTogetherMode.value || listInfo.value?.type === 'together')) {
        try {
            const togetherStore = useListenTogetherStore();
            const tSong = togetherStore.playback?.song;
            cover = tSong?.coverUrl || tSong?.al?.picUrl || '';
        } catch (_) {}
    }
    return cover ? resolveImageUrl(cover) : '';
});

const coverImage = ref(null);
const coverStage = ref(null);
const coverImageLoaded = ref(false);
const coverImageFailed = ref(false);
const coverImageUnavailable = ref(false);
const coverMotionState = ref('entry');
const coverMotionRun = ref(0);
const coverReleased = ref(false);
const coverImageKey = computed(() => `${songId.value ?? currentSong.value?.id ?? currentIndex.value}:${currentCoverUrl.value}`);
const coverImageSrc = computed(() => coverImageFailed.value ? getDefaultCoverUrl() : currentCoverUrl.value || getDefaultCoverUrl());
// 封面只等待自己的图片，不能被音频缓冲或歌词请求阻塞。
const showCoverSkeleton = computed(() => !coverImageLoaded.value && !coverImageUnavailable.value);

watch(coverImageKey, () => {
    coverImageLoaded.value = false;
    coverImageFailed.value = false;
    coverImageUnavailable.value = false;
    coverReleased.value = false;
    coverMotionState.value = 'waiting';
}, { flush: 'sync' });

watch(playerChangeSong, changing => {
    // 同一首歌重新播放也要重播；不依赖封面 URL 必须发生变化。
    if (changing) {
        coverReleased.value = false;
        coverMotionState.value = 'waiting';
    }
}, { flush: 'sync' });

watch([coverImageLoaded, coverImageUnavailable, coverMotionState], ([loaded, unavailable]) => {
    if (coverMotionState.value !== 'waiting' || (!loaded && !unavailable)) return;
    // 缓存图片和同曲重播可能没有新的 load 事件；等待态也参与监听，不能漏掉完成通知。
    coverMotionState.value = 'replay';
    coverReleased.value = false;
    coverMotionRun.value++;
}, { flush: 'post' });

watch(() => props.panelVisible, visible => {
    // 从主界面或视频画面返回时都重播同一套入场，仍等待外壳展开，不沿用切歌的零延迟。
    if (visible) {
        coverMotionState.value = 'entry';
        coverReleased.value = false;
        coverMotionRun.value++;
    }
}, { flush: 'sync' });

const onCoverCueEnd = event => {
    // 只有当前四角外层的双闪真正播放结束，才释放缩放/外扩；旧节点和子动画不能提前触发。
    if (event.target !== event.currentTarget || event.currentTarget !== coverStage.value?.querySelector('.cover-corners')) return;
    if (!event.animationName.startsWith('dialog-entry-cue') || coverMotionState.value === 'waiting') return;
    coverReleased.value = true;
};

const onCoverImageLoad = event => {
    // 快速切歌时，已被替换的图片不能结束当前封面的加载状态。
    if (event.currentTarget !== coverImage.value || !event.currentTarget.naturalWidth) return;
    coverImageLoaded.value = true;
    coverImageUnavailable.value = false;
};

const onCoverImageError = event => {
    if (event.currentTarget !== coverImage.value) return;
    coverImageLoaded.value = false;
    if (coverImageFailed.value || !currentCoverUrl.value) {
        // 默认封面也失败时停止加载动效，保留静态占位，避免无限重试。
        coverImageUnavailable.value = true;
        return;
    }
    coverImageFailed.value = true;
};

const safePlaybackRate = computed({
    get: () => (isTogetherMode.value ? 1 : normalizeSliderRate(playbackRate.value)),
    set: value => {
        setPlaybackRate(normalizeSliderRate(value));
    },
});

const isCustomSpeedActive = computed(() => Math.abs(safePlaybackRate.value - 1) >= 0.005);

function formatPlaybackRateText(value) {
    const rate = normalizeSliderRate(value);
    const fixed = rate.toFixed(2).replace(/0$/, '');
    return `${fixed}X`;
}

const formattedPlaybackRate = computed(() => formatPlaybackRateText(safePlaybackRate.value));

const toggleSpeedControl = () => {
    showSpeedControl.value = !showSpeedControl.value;
};

const resetPlaybackRate = () => {
    setPlaybackRate(1);
};

const selectPlaybackRatePreset = preset => {
    setPlaybackRate(preset);
};

const isPresetRateActive = preset => Math.abs(safePlaybackRate.value - preset) < 0.011;

// 智能判断当前歌曲有哪些类型的歌词
const hasOriginalLyric = computed(() => {
    if (!lyricsObjArr.value || !Array.isArray(lyricsObjArr.value)) return false;
    return lyricsObjArr.value.some(item => item.lyric && item.lyric.trim() !== '');
});

const hasTransLyric = computed(() => {
    if (!lyricsObjArr.value || !Array.isArray(lyricsObjArr.value)) return false;
    return lyricsObjArr.value.some(item => item.tlyric && item.tlyric.trim() !== '');
});

const hasRomaLyric = computed(() => {
    if (!lyricsObjArr.value || !Array.isArray(lyricsObjArr.value)) return false;
    return lyricsObjArr.value.some(item => item.rlyric && item.rlyric.trim() !== '');
});

const showRomaLyric = computed(() => lyricType.value.includes('roma'));
const toggleRomaLyric = () => {
    if (showRomaLyric.value) lyricType.value.splice(lyricType.value.indexOf('roma'), 1);
    else lyricType.value.push('roma');
};

const hasFuriganaLyric = computed(() => !isDjMode.value && hasOriginalLyric.value &&
    getFuriganaLines(lyricsObjArr.value).length > 0);

const download = () => {
    if (currentSong.value?.type != 'local') {
        let list = [];
        list.push(currentSong.value);
        localStore.updateDownloadList(list);
    }
};

const checkArtist = artistId => {
    const currentSong = songList.value?.[currentIndex.value];
    // 电台模式下禁止点击作者
    if (isDjMode.value || isCurrentSirenSong.value || !artistId) return;
    if (currentSong?.type != 'local') {
        router.push('/mymusic/artist/' + artistId);
        widgetState.value = true;
        lyricShow.value = false;
        playlistWidgetShow.value = false;
        playerStore.forbidLastRouter = true;
        if (videoIsPlaying.value) videoIsPlaying.value = false;
    }
};
const toAddMusicVideo = () => {
    const currentSong = songList.value?.[currentIndex.value];
    if (currentSong) {
        addMusicVideo.value = {
            id: songId.value,
            name: getSongDisplayName(currentSong, '', showSongTranslation.value),
            dt: time.value,
        };
    }
};
const backToVideo = () => {
    if (!videoCoverEnabled.value) return;
    // 暂停或时间轴检查暂时收起视频时，也能返回当前视频画面；不会启动音视频播放。
    videoIsPlaying.value = true;
    playerShow.value = false;
};

const toggleChorus = () => {
    // 这里只切换全局副歌模式，具体的区间播放和后续切歌接管都交给 player 工具层。
    void toggleChorusMode();
};

const addToPlaylist = () => {
    if (currentSong.value && currentSong.value.type !== 'local' && !isDjMode.value && !isCurrentSirenSong.value) {
        otherStore.selectedItem = currentSong.value;
        otherStore.selectedItems = null;
        otherStore.addPlaylistShow = true;
    }
};

// 仅录制器开启时留存标量状态，不读取布局或修改动画。
if (import.meta.env.VITE_ANIMATION_DIAGNOSTICS === '1' && window.windowApi?.animationDiagnosticsEnabled) watch([coverMotionState, coverMotionRun, coverReleased, coverImageLoaded, coverImageUnavailable], () => {
    recordPlayerAnimationState('cover', { phase: coverMotionState.value, run: coverMotionRun.value,
        released: coverReleased.value, loaded: coverImageLoaded.value, unavailable: coverImageUnavailable.value,
        widget: widgetState.value, changing: playerChangeSong.value });
}, { flush: 'sync' });
</script>

<template>
    <div class="player-container">
        <div class="player">
            <div class="player-body">
            <div class="player-cover" :class="{ 'cover-replay-waiting': coverMotionState === 'waiting', 'cover-replay': coverMotionState === 'replay', 'cover-released': coverReleased }">
                <div ref="coverStage" class="cover-stage">
                    <div class="cover" :class="{ 'back-Video': videoCoverEnabled }" @click="backToVideo()">
                        <div class="cover-artwork" :aria-busy="showCoverSkeleton">
                            <SkeletonBox v-if="showCoverSkeleton" class="cover-skeleton" width="100%" height="100%" border-radius="0" />
                            <img
                                ref="coverImage"
                                :key="`${coverImageKey}:${coverImageFailed}`"
                                :src="coverImageSrc"
                                :class="{ 'cover-image-ready': coverImageLoaded }"
                                alt=""
                                decoding="async"
                                @load="onCoverImageLoad"
                                @error="onCoverImageError"
                            />
                        </div>
                    </div>
                    <div :key="coverMotionRun" class="cover-corners" aria-hidden="true" @animationend="onCoverCueEnd">
                        <div class="c-border c-border1"></div>
                        <div class="c-border c-border2"></div>
                        <div class="c-border c-border3"></div>
                        <div class="c-border c-border4"></div>
                    </div>
                </div>
            </div>
            <div class="player-info">
                <div class="info-music" :title="currentSongDisplayName">
                    <div class="music-name-lable" :class="{ 'music-name-lable-in': playerChangeSong }"></div>
                    <OverflowMarquee
                        class="music-name"
                        :class="{ 'music-name-in': playerChangeSong }"
                        :text="currentSongDisplayName"
                        :active="!playerChangeSong && !widgetState"
                        :start-delay-ms="900"
                    ></OverflowMarquee>
                </div>
                <div class="info-music">
                    <div class="music-author-lable" :class="{ 'music-author-lable-video': videoIsPlaying || coverBlur }"></div>
                    <div class="music-author">
                            <span
                                @click="checkArtist(singer.id)"
                                :class="['author', { disabled: isDjMode || isCurrentSirenSong }]"
                                :style="{ color: videoIsPlaying || coverBlur ? 'var(--text)' : 'var(--muted-text)' }"
                                v-for="(singer, index) in songList?.[currentIndex]?.ar || []"
                            >
                            {{ singer.name || '' }}{{ index == (songList?.[currentIndex]?.ar?.length || 0) - 1 ? '' : ' / ' }}
                        </span>
                    </div>
                </div>
            </div>
            <div class="player-control">
                <div class="player-process">
                    <div class="process-time">
                        <span class="time-current">{{ songTime2(progress) }}</span>
                        <!-- 副歌提示标签（仅在播放到副歌时对齐显示于副歌区间上方） -->
                        <Transition name="chorus-badge-fade">
                            <div
                                v-if="hasChorus && isCurrentlyInChorus"
                                class="chorus-badge is-in-chorus"
                                :class="{ 'is-chorus-mode': chorusMode }"
                                :style="chorusBadgeStyle"
                                @click.stop="seekToChorusTarget"
                                v-delayed-tooltip="chorusTooltipText"
                            >
                                <span class="chorus-badge-dot">●</span>
                                <span class="chorus-badge-tag">// CHORUS</span>
                            </div>
                        </Transition>
                        <span class="time-end">{{ songTime2(time) }}</span>
                    </div>
                    <div class="process">
                        <vue-slider
                            id="widget-progress"
                            class="music-progress"
                            @pointerdown.capture="beginProgressSeek"
                            @click="finishProgressSeek"
                            @drag-start="beginProgressSeek"
                            @drag-end="finishProgressSeek"
                            v-model="sliderProgress"
                            :min="0"
                            :max="safeSliderMax"
                            :interval="0.01"
                            :duration="0.7"
                            tooltip="none"
                        ></vue-slider>

                        <!-- 进度条轨道上的副歌高亮区间与标记 -->
                        <div v-if="hasChorus" class="chorus-track-overlay">
                            <div
                                v-for="seg in normalizedChorusSegments"
                                :key="seg.index"
                                class="chorus-track-segment"
                                :class="{
                                    'is-active': isProgressInSegment(seg),
                                    'is-passed': Number(progress) > seg.endTime
                                }"
                                :style="{
                                    left: `${seg.startPercent}%`,
                                    width: `${seg.widthPercent}%`
                                }"
                            >
                                <div class="chorus-segment-bar"></div>
                                <div
                                    class="chorus-pin"
                                    @click.stop="seekToSegment(seg)"
                                    v-delayed-tooltip="`跳转至副歌 ${songTime2(seg.startTime)}`"
                                ></div>
                                <div class="chorus-tick start-tick"></div>
                                <div class="chorus-tick end-tick"></div>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="control">
                    <button type="button" aria-label="上一首" @click="playLast({ userInitiated: true })" v-delayed-tooltip="'上一首'">
                        <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="200" height="200" viewBox="0 0 200 200" fill="none">
                            <defs><rect id="path_0" x="0" y="0" width="200" height="200" /></defs>
                            <g opacity="1" transform="translate(0 0)  rotate(0 100 100)">
                                <mask id="bg-mask-0" fill="white"><use xlink:href="#path_0" /></mask>
                                <g mask="url(#bg-mask-0)">
                                    <path id="arrow" style="fill: #cccccc" transform="translate(35.21963688171376 44.356081611360985)  rotate(-90 66.78036311828623 52.999999999999986)" opacity="0" d="" />
                                    <path
                                        id="arrow"
                                        style="stroke: currentColor; stroke-width: 8; stroke-opacity: 1; stroke-dasharray: 0 0"
                                        transform="translate(35.21963688171376 44.356081611360985)  rotate(-90 66.78036311828623 52.999999999999986)"
                                        d="M133.56,105.98L66.78,0L0,106 "
                                    />
                                </g>
                            </g>
                        </svg>
                    </button>
                    <button type="button" class="play-toggle" :aria-label="playing ? '暂停' : '播放'"
                        @click="playing ? pauseMusic() : startMusic({ userInitiated: true })" v-delayed-tooltip="playing ? '暂停' : '播放'">
                        <svg
                            v-show="playing"
                            xmlns="http://www.w3.org/2000/svg"
                            xmlns:xlink="http://www.w3.org/1999/xlink"
                            width="200"
                            height="200"
                            viewBox="0 0 200 200"
                            fill="none"
                        >
                            <defs><rect id="path_0" x="0" y="0" width="200" height="200" /></defs>
                            <g opacity="1" transform="translate(0 0)  rotate(0 100 100)">
                                <mask id="bg-mask-0" fill="white"><use xlink:href="#path_0" /></mask>
                                <g mask="url(#bg-mask-0)">
                                    <path id="line2" style="fill: #000000" transform="translate(152 24)  rotate(0 0.0005 76)" opacity="1" d="" />
                                    <path
                                        id="line2"
                                        style="stroke: currentColor; stroke-width: 8; stroke-opacity: 1; stroke-dasharray: 0 0"
                                        transform="translate(152 24)  rotate(0 0.0005 76)"
                                        d="M0,0L0,152 "
                                    />
                                    <path id="line1" style="fill: #000000" transform="translate(48 24)  rotate(0 0.0005 76)" opacity="1" d="" />
                                    <path
                                        id="line1"
                                        style="stroke: currentColor; stroke-width: 8; stroke-opacity: 1; stroke-dasharray: 0 0"
                                        transform="translate(48 24)  rotate(0 0.0005 76)"
                                        d="M0,0L0,152 "
                                    />
                                </g>
                            </g>
                        </svg>
                        <svg
                            v-show="!playing"
                            xmlns="http://www.w3.org/2000/svg"
                            xmlns:xlink="http://www.w3.org/1999/xlink"
                            width="200"
                            height="200"
                            viewBox="0 0 200 200"
                            fill="none"
                        >
                            <defs><rect id="path_0" x="0" y="0" width="200" height="200" /></defs>
                            <g opacity="1" transform="translate(0 0)  rotate(0 100 100)">
                                <mask id="bg-mask-0" fill="white"><use xlink:href="#path_0" /></mask>
                                <g mask="url(#bg-mask-0)">
                                    <path id="三角形 1" fill-rule="evenodd" style="fill: #cccccc" transform="translate(0 12)  rotate(90 88 88)" opacity="0" d="M11.79,132L164.21,132L88,0L11.79,132Z " />
                                    <path
                                        id="三角形 1"
                                        style="stroke: currentColor; stroke-width: 8; stroke-opacity: 1; stroke-dasharray: 0 0"
                                        transform="translate(0 12)  rotate(90 88 88)"
                                        d="M11.79,132L164.21,132L88,0L11.79,132Z "
                                    />
                                </g>
                            </g>
                        </svg>
                    </button>
                    <button type="button" aria-label="下一首" @click="playNext({ userInitiated: true })" v-delayed-tooltip="'下一首'">
                        <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="200" height="200" viewBox="0 0 200 200" fill="none">
                            <defs><rect id="path_0" x="0" y="0" width="200" height="200" /></defs>
                            <g opacity="1" transform="translate(0 0)  rotate(0 100 100)">
                                <mask id="bg-mask-0" fill="white"><use xlink:href="#path_0" /></mask>
                                <g mask="url(#bg-mask-0)">
                                    <path id="arrow" style="fill: #cccccc" transform="translate(35.21963688171376 44.356081611360985)  rotate(90 66.78036311828623 52.999999999999986)" opacity="0" d="" />
                                    <path
                                        id="arrow"
                                        style="stroke: currentColor; stroke-width: 8; stroke-opacity: 1; stroke-dasharray: 0 0"
                                        transform="translate(35.21963688171376 44.356081611360985)  rotate(90 66.78036311828623 52.999999999999986)"
                                        d="M133.56,105.98L66.78,0L0,106 "
                                    />
                                </g>
                            </g>
                        </svg>
                    </button>
                </div>

                <div class="player-voluem" data-tour="player-speed">
                    <div class="voluem">
                        <vue-slider
                            v-if="!showSpeedControl"
                            class="volume-slider"
                            v-model="safeVolume"
                            :min="0"
                            :max="1"
                            :interval="0.01"
                            :duration="0.3"
                            tooltip="none"
                        ></vue-slider>
                        <vue-slider
                            v-else
                            class="volume-slider speed-slider"
                            v-model="safePlaybackRate"
                            :min="0.5"
                            :max="2"
                            :interval="0.05"
                            :duration="0.2"
                            :disabled="isTogetherMode"
                            tooltip="none"
                        ></vue-slider>
                    </div>
                    <div class="voluem-num">
                        <div class="bar-mode-tabs">
                            <span
                                class="voluem-title mode-tab"
                                :class="{ active: !showSpeedControl }"
                                role="button"
                                tabindex="0"
                                aria-label="切换到音量调节"
                                @click="showSpeedControl = false"
                                @keydown.enter.prevent="showSpeedControl = false"
                                @keydown.space.prevent="showSpeedControl = false"
                            >VOLUME</span>
                            <span class="mode-divider">/</span>
                            <span
                                class="speed-title mode-tab"
                                :class="{ active: showSpeedControl, modified: isCustomSpeedActive }"
                                role="button"
                                tabindex="0"
                                v-delayed-tooltip="showSpeedControl ? '双击恢复 1.0x 原速' : '切换调整播放倍速'"
                                aria-label="切换到播放倍速调节"
                                @click="toggleSpeedControl()"
                                @dblclick.stop="resetPlaybackRate()"
                                @keydown.enter.prevent="toggleSpeedControl()"
                                @keydown.space.prevent="toggleSpeedControl()"
                            >
                                SPEED
                                <i v-if="isCustomSpeedActive && !showSpeedControl" class="speed-badge">{{ formattedPlaybackRate }}</i>
                            </span>
                        </div>
                        <span v-if="!showSpeedControl" class="num">{{ Math.round(safeVolume * 100) }}</span>
                        <span
                            v-else
                            class="num speed-num"
                            :class="{ 'is-resettable': isCustomSpeedActive }"
                            v-delayed-tooltip="isCustomSpeedActive ? '点击恢复 1.0x 原速' : '当前播放倍速'"
                            role="button"
                            tabindex="0"
                            aria-label="重置播放倍速为1.0倍"
                            @click="resetPlaybackRate()"
                            @keydown.enter.prevent="resetPlaybackRate()"
                            @keydown.space.prevent="resetPlaybackRate()"
                        >{{ formattedPlaybackRate }}</span>
                    </div>
                    <Transition name="speed-presets-drop">
                        <div v-if="showSpeedControl" class="speed-presets" role="group" aria-label="预设播放倍速">
                            <button
                                v-for="preset in PLAYBACK_RATE_PRESETS"
                                :key="preset"
                                type="button"
                                class="speed-preset-chip"
                                :class="{ active: isPresetRateActive(preset) }"
                                :disabled="isTogetherMode"
                                :aria-pressed="isPresetRateActive(preset)"
                                @click="selectPlaybackRatePreset(preset)"
                            >
                                {{ formatPlaybackRateText(preset) }}
                            </button>
                        </div>
                    </Transition>
                </div>
            </div>

            </div>
            <div class="song-control" data-tour="player-tools">
                <slot />
                <svg
                    v-if="currentSong"
                    @click="songInfoShow = true"
                    v-delayed-tooltip="'歌曲信息'"
                    class="icon song-info-button"
                    viewBox="0 0 24 24"
                    xmlns="http://www.w3.org/2000/svg"
                    width="32"
                    height="32"
                    role="button"
                    tabindex="0"
                    aria-label="查看歌曲信息"
                    @keydown.enter.prevent="songInfoShow = true"
                    @keydown.space.prevent="songInfoShow = true"
                >
                    <circle cx="12" cy="12" r="9" />
                    <line x1="12" y1="10.5" x2="12" y2="17" />
                    <circle class="song-info-dot" cx="12" cy="7.2" r="0.8" />
                </svg>
                <svg
                    t="1673355036226"
                    data-tour="player-video"
                    v-if="musicVideo && playerStore.musicVideoMode !== 'pool'"
                    @click="toAddMusicVideo()"
                    v-delayed-tooltip="'添加视频'"
                    class="icon"
                    viewBox="0 0 1024 1024"
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    p-id="16255"
                    width="200"
                    height="200"
                >
                    <path
                        d="M220 600c17.673 0 32 14.327 32 32v91.999l92 0.001c17.673 0 32 14.327 32 32 0 17.673-14.327 32-32 32h-92v92c0 17.673-14.327 32-32 32-17.673 0-32-14.327-32-32v-92H96c-17.673 0-32-14.327-32-32 0-17.673 14.327-32 32-32h92v-92c0-17.673 14.327-32 32-32z m498.268-440c35.307 0 63.928 28.654 63.928 64v147.387l125.63-80.353c21.065-13.473 48.617 1.386 49.166 26.21L957 318v368c0 25.024-27.341 40.268-48.533 27.366l-0.64-0.4-125.63-80.354V800c0 35.346-28.622 64-63.929 64H448v-68.001h266.272V228H134.923V577H67V224c0-35.346 28.622-64 63.928-64h587.34z m174.803 216.417l-110.875 70.916v109.332l110.875 70.916V376.417zM290.713 286c17.673 0 32 14.327 32 32 0 17.673-14.327 32-32 32h-65.854c-17.674 0-32-14.327-32-32 0-17.673 14.326-32 32-32h65.854z"
                        fill="#000000"
                        p-id="16256"
                    ></path>
                </svg>
                <button
                    v-if="hasFuriganaLyric"
                    type="button"
                    class="lyric-glyph-toggle furigana-toggle"
                    :aria-pressed="lyricFurigana"
                    aria-label="日语歌词假名注音"
                    v-delayed-tooltip="lyricFurigana ? '隐藏假名注音' : '显示假名注音'"
                    @click="lyricFurigana = !lyricFurigana"
                >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                        <rect x="1" y="1" width="22" height="22" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5" />
                        <text x="12" y="17" text-anchor="middle" fill="currentColor" lang="ja">あ</text>
                    </svg>
                </button>
                <button
                    v-show="hasRomaLyric && !lyricType.includes('noRoma')"
                    type="button"
                    class="lyric-glyph-toggle"
                    data-tour="player-roma"
                    :aria-pressed="showRomaLyric"
                    aria-label="音译歌词"
                    v-delayed-tooltip="showRomaLyric ? '隐藏音译歌词' : '显示音译歌词'"
                    @click="toggleRomaLyric"
                >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                        <rect x="1" y="1" width="22" height="22" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5" />
                        <text x="12" y="17" text-anchor="middle" fill="currentColor">音</text>
                    </svg>
                </button>
                <!-- 翻译歌词图标 - 只有在当前歌曲有翻译歌词时才显示 -->
                <svg
                    t="1673182625534"
                    data-tour="player-translation"
                    v-show="hasTransLyric && lyricType.indexOf('trans') != -1 && lyricType.indexOf('noTrans') == -1"
                    @click="lyricType.splice(lyricType.indexOf('trans'), 1)"
                    v-delayed-tooltip="'隐藏翻译'"
                    class="icon lyric-toggle active"
                    viewBox="0 0 1024 1024"
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    p-id="49286"
                    width="200"
                    height="200"
                >
                    <path
                        d="M128 64c-35.345655 0-64 28.654345-64 64v768c0 35.345655 28.654345 64 64 64h768c35.345655 0 64-28.654345 64-64v-768c0-35.345655-28.654345-64-64-64h-768z m0-64h768C966.692487 0 1024 57.307513 1024 128v768C1024 966.692487 966.692487 1024 896 1024h-768C57.307513 1024 0 966.692487 0 896v-768C0 57.307513 57.307513 0 128 0z m329.143025 251.428487h301.715127v68.571513c-18.020046 27.895172-58.368 67.967706-96.000589 96.000589 24.064 8.704 69.777949 13.274336 137.143026 13.71336l-13.714538 68.57269c-63.360883-7.297471-123.483807-31.818152-164.572102-54.858152-43.775411 21.120294-101.211218 41.41668-164.570924 54.856975l-27.429076-68.571513c56.378851-8.492138 100.279025-12.452782 137.143026-27.427898-28.031706-24.960883-54.747513-45.038345-68.571513-82.286051h-41.142437v-68.571513z m114.85749 68.571513c12.288 25.728294 22.271411 41.183632 47.998529 60.000515 31.873471-19.969177 45.072478-35.424515 60.048772-60.000515h-108.047301zM512 512h68.571513v-41.142437h68.556211V512h68.586814v68.571513h-68.586814v41.142436h109.729251v68.57269h-109.729251v109.712772H580.57269v-109.713949h-109.71395v-68.571513h109.71395V580.57269H512V512zM306.285462 223.999411c34.286345 22.113692 81.117278 54.858152 109.713949 82.286051l-54.856974 68.57269c-21.504-26.113177-54.527411-65.665471-95.999412-96.000589l41.142437-54.856974z m137.157149 397.714538v54.856975c-56.437701 53.431614-97.586023 90.002538-123.442611 109.715127l-36.000074-58.28561c10.752-9.600883 22.285536-25.042097 22.285536-37.714979V470.857563h-82.284873v-68.572689h150.857563V662.857563c28.631982-9.103007 51.494253-22.817545 68.584459-41.143614z"
                        fill="#000000"
                        p-id="49287"
                    ></path>
                </svg>
                <svg
                    t="1673182625534"
                    data-tour="player-translation"
                    v-show="hasTransLyric && lyricType.indexOf('trans') == -1 && lyricType.indexOf('noTrans') == -1"
                    @click="lyricType.push('trans')"
                    v-delayed-tooltip="'显示翻译'"
                    class="icon lyric-toggle inactive"
                    viewBox="0 0 1024 1024"
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    p-id="49286"
                    width="200"
                    height="200"
                >
                    <path
                        d="M128 64c-35.345655 0-64 28.654345-64 64v768c0 35.345655 28.654345 64 64 64h768c35.345655 0 64-28.654345 64-64v-768c0-35.345655-28.654345-64-64-64h-768z m0-64h768C966.692487 0 1024 57.307513 1024 128v768C1024 966.692487 966.692487 1024 896 1024h-768C57.307513 1024 0 966.692487 0 896v-768C0 57.307513 57.307513 0 128 0z m329.143025 251.428487h301.715127v68.571513c-18.020046 27.895172-58.368 67.967706-96.000589 96.000589 24.064 8.704 69.777949 13.274336 137.143026 13.71336l-13.714538 68.57269c-63.360883-7.297471-123.483807-31.818152-164.572102-54.858152-43.775411 21.120294-101.211218 41.41668-164.570924 54.856975l-27.429076-68.571513c56.378851-8.492138 100.279025-12.452782 137.143026-27.427898-28.031706-24.960883-54.747513-45.038345-68.571513-82.286051h-41.142437v-68.571513z m114.85749 68.571513c12.288 25.728294 22.271411 41.183632 47.998529 60.000515 31.873471-19.969177 45.072478-35.424515 60.048772-60.000515h-108.047301zM512 512h68.571513v-41.142437h68.556211V512h68.586814v68.571513h-68.586814v41.142436h109.729251v68.57269h-109.729251v109.712772H580.57269v-109.713949h-109.71395v-68.571513h109.71395V580.57269H512V512zM306.285462 223.999411c34.286345 22.113692 81.117278 54.858152 109.713949 82.286051l-54.856974 68.57269c-21.504-26.113177-54.527411-65.665471-95.999412-96.000589l41.142437-54.856974z m137.157149 397.714538v54.856975c-56.437701 53.431614-97.586023 90.002538-123.442611 109.715127l-36.000074-58.28561c10.752-9.600883 22.285536-25.042097 22.285536-37.714979V470.857563h-82.284873v-68.572689h150.857563V662.857563c28.631982-9.103007 51.494253-22.817545 68.584459-41.143614z"
                        fill="#8a8a8a"
                        p-id="49287"
                    ></path>
                </svg>
                <!-- 原歌词图标 - 只有在当前歌曲有原歌词时才显示 -->
                <svg
                    t="1673182198291"
                    data-tour="player-original"
                    v-show="hasOriginalLyric && lyricType.indexOf('original') != -1 && lyricType.indexOf('noOriginal') == -1"
                    @click="lyricType.splice(lyricType.indexOf('original'), 1)"
                    v-delayed-tooltip="'隐藏原文歌词'"
                    class="icon lyric-toggle active"
                    viewBox="0 0 1024 1024"
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    p-id="11459"
                    width="200"
                    height="200"
                >
                    <path
                        d="M934.4 1024h-844.8c-49.152 0-89.6-40.448-89.6-89.6v-844.8c0-49.152 40.448-89.6 89.6-89.6h844.8c49.152 0 89.6 40.448 89.6 89.6v844.8c0 49.152-40.448 89.6-89.6 89.6z m-844.8-957.44c-12.8 0-23.04 10.24-23.04 23.04v844.8c0 12.8 10.24 23.04 23.04 23.04h844.8c12.8 0 23.04-10.24 23.04-23.04v-844.8c0-12.8-10.24-23.04-23.04-23.04h-844.8z"
                        fill="#000000"
                        p-id="11460"
                    ></path>
                    <path
                        d="M803.84 283.648h-583.68c-18.432 0-33.28-14.848-33.28-33.28s14.848-33.28 33.28-33.28h583.68c18.432 0 33.28 14.848 33.28 33.28s-14.848 33.28-33.28 33.28z"
                        fill="#000000"
                        p-id="11461"
                    ></path>
                    <path
                        d="M478.72 835.072v-583.68c0-18.432 14.848-33.28 33.28-33.28s33.28 14.848 33.28 33.28v583.68c0 18.432-14.848 33.28-33.28 33.28s-33.28-14.848-33.28-33.28z"
                        fill="#000000"
                        p-id="11462"
                    ></path>
                </svg>
                <svg
                    t="1673182198291"
                    data-tour="player-original"
                    v-show="hasOriginalLyric && lyricType.indexOf('original') == -1 && lyricType.indexOf('noOriginal') == -1"
                    @click="lyricType.push('original')"
                    v-delayed-tooltip="'显示原文歌词'"
                    class="icon lyric-toggle inactive"
                    viewBox="0 0 1024 1024"
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    p-id="11459"
                    width="200"
                    height="200"
                >
                    <path
                        d="M934.4 1024h-844.8c-49.152 0-89.6-40.448-89.6-89.6v-844.8c0-49.152 40.448-89.6 89.6-89.6h844.8c49.152 0 89.6 40.448 89.6 89.6v844.8c0 49.152-40.448 89.6-89.6 89.6z m-844.8-957.44c-12.8 0-23.04 10.24-23.04 23.04v844.8c0 12.8 10.24 23.04 23.04 23.04h844.8c12.8 0 23.04-10.24 23.04-23.04v-844.8c0-12.8-10.24-23.04-23.04-23.04h-844.8z"
                        fill="#8a8a8a"
                        p-id="11460"
                    ></path>
                    <path
                        d="M803.84 283.648h-583.68c-18.432 0-33.28-14.848-33.28-33.28s14.848-33.28 33.28-33.28h583.68c18.432 0 33.28 14.848 33.28 33.28s-14.848 33.28-33.28 33.28z"
                        fill="#8a8a8a"
                        p-id="11461"
                    ></path>
                    <path
                        d="M478.72 835.072v-583.68c0-18.432 14.848-33.28 33.28-33.28s33.28 14.848 33.28 33.28v583.68c0 18.432-14.848 33.28-33.28 33.28s-33.28-14.848-33.28-33.28z"
                        fill="#8a8a8a"
                        p-id="11462"
                    ></path>
                </svg>

                <!-- 下载：本地歌曲不显示 -->
                <svg
                    v-if="songList?.[currentIndex]?.type !== 'local'"
                    data-tour="player-download"
                    t="1669445939818"
                    @click="download()"
                    v-delayed-tooltip="'下载'"
                    class="icon"
                    viewBox="0 0 1024 1024"
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    p-id="5311"
                    width="200"
                    height="200"
                >
                    <path d="M545.472 32v837.504L947.2 467.712l44.544 46.144-478.08 478.144L32.128 510.4l44.48-44.544 405.248 403.712V32h63.616z" p-id="5312"></path>
                </svg>
                <!-- 喜欢 / 取消喜欢（添加到“我喜欢”歌单） -->
                <svg
                    v-if="!isDjMode && currentSong && currentSong.type !== 'local' && !isCurrentSirenSong"
                    v-show="!isCurrentSongLiked"
                    t="1668786418014"
                    data-tour="player-like"
                    @click="likeSong(true)"
                    role="button"
                    tabindex="0"
                    aria-label="添加到我喜欢"
                    :aria-pressed="false"
                    @keydown.enter.prevent="likeSong(true)"
                    @keydown.space.prevent="likeSong(true)"
                    v-delayed-tooltip="'添加到我喜欢'"
                    class="icon like-icon"
                    viewBox="0 0 1024 1024"
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    p-id="1417"
                    width="200"
                    height="200"
                >
                    <path
                        d="M736.603 35.674c-87.909 0-169.647 44.1-223.447 116.819C459.387 79.756 377.665 35.674 289.708 35.674c-158.47 0-287.397 140.958-287.397 314.233 0 103.371 46.177 175.887 83.296 234.151 107.88 169.236 379.126 379.846 390.616 388.725 11.068 8.557 24.007 12.837 36.917 12.837 12.939 0 25.861-4.28 36.917-12.837 11.503-8.879 282.765-219.488 390.614-388.725C977.808 525.793 1024 453.277 1024 349.907 1023.999 176.632 895.071 35.674 736.603 35.674zM888.196 544.065C785.507 705.207 513.139 915.679 513.139 915.679S240.802 705.206 138.081 544.065c-37.884-59.491-71.805-116.034-71.805-194.158 0-134.904 100.025-244.309 223.433-244.309 91.199 0 169.491 59.833 204.225 145.493l0-0.427 0.094 0c2.588 8.933 10.132 15.445 19.113 15.445 9.013 0 16.558-6.512 19.128-15.445l0.265 0c34.813-85.404 112.996-145.066 204.07-145.066 123.378 0 223.433 109.405 223.433 244.309C960.035 428.031 926.111 484.574 888.196 544.065z"
                        fill="#000000"
                        p-id="1418"
                    ></path>
                </svg>
                <svg
                    v-if="!isDjMode && currentSong && currentSong.type !== 'local' && !isCurrentSirenSong"
                    v-show="isCurrentSongLiked"
                    t="1668786896650"
                    data-tour="player-like"
                    @click="likeSong(false)"
                    role="button"
                    tabindex="0"
                    aria-label="取消喜欢"
                    :aria-pressed="true"
                    @keydown.enter.prevent="likeSong(false)"
                    @keydown.space.prevent="likeSong(false)"
                    v-delayed-tooltip="'取消喜欢'"
                    class="icon like-icon liked"
                    viewBox="0 0 1025 1024"
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    p-id="9975"
                    width="200"
                    height="200"
                >
                    <path
                        d="M1024.549 360.609c0-170.492-133.815-309.265-298.055-309.265-81.129 0-157.91 34.998-213.344 94.701-55.509-59.702-132.367-94.701-213.344-94.701C135.49 51.344 1.751 190.041 1.751 360.609c0 5.719 0.534 10.827 0.991 15.021-0.076 1.373-0.152 2.745-0.152 4.194 0 30.193 7.319 63.361 21.73 98.59 0.458 1.295 0.915 2.516 1.449 3.657 90.812 217.844 440.412 468.474 455.279 479.985 9.227 7.092 20.205 10.6 31.263 10.6 11.209 0 22.266-3.659 31.566-10.903 12.733-9.911 310.941-224.551 429.279-427.603 4.498-6.861 7.854-13.494 10.828-19.215 0.914-1.829 1.753-3.658 2.744-5.413l0.382-0.839c0.382-0.686 0.839-1.449 1.296-2.059 7.091-13.802 12.732-26.611 17.232-39.116 12.274-32.177 18.3-60.847 18.3-87.61 0-2.058-0.077-3.888-0.229-5.414C1024.093 370.979 1024.549 366.251 1024.549 360.609z"
                        p-id="9976"
                        fill="#E5404F"
                    ></path>
                </svg>
                <svg
                    v-if="!isDjMode && currentSong && currentSong.type !== 'local' && !isCurrentSirenSong"
                    data-tour="player-add-playlist"
                    @click="addToPlaylist()"
                    v-delayed-tooltip="'添加歌单'"
                    class="icon"
                    viewBox="0 0 1024 1024"
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    width="200"
                    height="200"
                >
                    <path
                        d="M512 85.333333c235.648 0 426.666667 191.018667 426.666667 426.666667s-191.018667 426.666667-426.666667 426.666667S85.333333 747.648 85.333333 512 276.352 85.333333 512 85.333333z m0 85.333334a341.333333 341.333333 0 1 0 0 682.666666 341.333333 341.333333 0 0 0 0-682.666666z m0 128a42.666667 42.666667 0 0 1 42.666667 42.666666v128H682.666667a42.666667 42.666667 0 0 1 0 85.333334H554.666667v128a42.666667 42.666667 0 0 1-85.333334 0V554.666667H341.333333a42.666667 42.666667 0 0 1 0-85.333334h128V341.333333a42.666667 42.666667 0 0 1 42.666667-42.666666z"
                        fill="#000000"
                    ></path>
                </svg>
                <!-- 只听副歌：沿用旧版唱片位按钮位置 -->
                <svg
                    v-if="!isDjMode && currentSong?.type !== 'local' && !isCurrentSirenSong"
                    @click="toggleChorus()"
                    v-delayed-tooltip="'只听副歌'"
                    :class="['icon', 'chorus-toggle', { active: chorusMode }]"
                    viewBox="0 0 1024 1024"
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    width="200"
                    height="200"
                >
                    <path
                        d="M459.838061 502.318545c0-30.657939 24.948364-55.606303 55.606303-55.606303s55.544242 24.948364 55.544242 55.606303-24.886303 55.606303-55.544242 55.606303a55.668364 55.668364 0 0 1-55.606303-55.606303m173.242181 0c0-64.884364-52.751515-117.666909-117.635878-117.666909a117.79103 117.79103 0 0 0-117.666909 117.666909 117.79103 117.79103 0 0 0 117.666909 117.66691 117.76 117.76 0 0 0 117.604848-117.66691"
                        fill="#000000"
                    ></path>
                    <path
                        d="M515.413333 935.439515c-238.809212 0-433.089939-194.311758-433.089939-433.089939 0-238.840242 194.249697-433.18303 433.12097-433.183031 238.809212 0 433.12097 194.342788 433.120969 433.183031 0 238.778182-194.311758 433.089939-433.120969 433.089939m0-928.302545C242.346667 7.13697 20.262788 229.251879 20.262788 502.349576c0 273.035636 222.145939 495.181576 495.181576 495.181576s495.181576-222.17697 495.181575-495.181576c0-273.066667-222.17697-495.243636-495.181575-495.243637"
                        fill="#000000"
                    ></path>
                    <path
                        d="M806.353455 471.288242a31.030303 31.030303 0 0 0-31.030303 31.030303v0.031031c0 143.297939-116.580848 259.847758-259.878788 259.847757a31.030303 31.030303 0 0 0 0 62.060606c177.493333 0 321.939394-144.41503 321.939394-321.939394a31.030303 31.030303 0 0 0-31.030303-31.030303M515.413333 242.439758a31.030303 31.030303 0 0 0 0-62.060606c-177.493333 0-321.877333 144.41503-321.908363 321.908363v0.03103a31.030303 31.030303 0 0 0 62.060606 0c0-143.297939 116.580848-259.878788 259.878788-259.878787z"
                        fill="#000000"
                    ></path>
                </svg>
                <svg
                    t="1670376314067"
                    data-tour="player-mode"
                    @click="changePlayMode()"
                    v-delayed-tooltip="'顺序播放'"
                    v-show="playMode == 0"
                    class="icon"
                    viewBox="0 0 1024 1024"
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    p-id="3089"
                    width="200"
                    height="200"
                >
                    <path
                        d="M342.69 297.61c-22.96 0-41.3-18.63-41.3-41.32 0-22.67 18.34-41.03 41.3-41.03h457.64c61.35 0 117.2 25.32 157.94 65.49 40.76 40.71 65.73 96.88 65.73 158.23v146.07c0 61.65-24.97 117.52-65.73 158.23-40.73 40.17-96.58 65.46-157.94 65.46H342.69c-61.68 0-117.52-25.29-158.23-65.46-36.09-36.62-60.52-85.52-64.6-139.06h-95.4C11.09 604.22 0 592.88 0 579.52c0-6.71 2.93-13.1 7.57-17.16l67.21-67.82 67.8-67.48c9.29-9.59 24.73-9.59 34.32 0h0.56l67.5 67.48 67.21 67.82c9.58 9.29 9.58 25 0 34.91-5.24 4.65-12.22 7.57-19.23 6.95h-91.02c4.05 31.15 18.9 59.66 40.11 80.9h0.3c25.88 25.59 61.41 41.56 100.37 41.56h457.64c38.66 0 74.16-15.98 99.75-41.56C925.97 659.53 942 624.01 942 585.05V438.98c0-38.96-16.03-74.46-41.91-100.05-25.59-25.91-61.09-41.32-99.75-41.32H342.69zM187.63 555.35h47.74l-25.32-25.88v-0.27l-50.32-50.05-50.34 50.05v0.27L83.8 555.35h103.83z"
                        fill="#231815"
                        p-id="3090"
                    ></path>
                </svg>

                <svg
                    t="1668787163705"
                    data-tour="player-mode"
                    @click="changePlayMode()"
                    v-delayed-tooltip="'列表循环'"
                    v-show="playMode == 1"
                    class="icon"
                    viewBox="0 0 1024 1024"
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    p-id="2180"
                    width="200"
                    height="200"
                >
                    <path
                        d="M694.4 854.4H195.2l48 44.8c9.6 6.4 16 16 16 28.8-3.2 19.2-19.2 32-38.4 32-9.6 0-22.4-6.4-28.8-12.8l-108.8-96c-12.8-12.8-16-35.2 0-48L192 704c6.4-6.4 19.2-9.6 28.8-9.6 19.2 0 35.2 16 35.2 35.2 0 9.6-6.4 19.2-12.8 25.6l-41.6 38.4h496c112 0 198.4-89.6 198.4-198.4v-86.4c0-19.2 12.8-32 32-32s32 12.8 32 32v86.4c0 140.8-118.4 259.2-265.6 259.2zM329.6 169.6h496l-48-44.8c-9.6-6.4-16-16-16-28.8 3.2-19.2 19.2-32 38.4-32 9.6 0 22.4 6.4 28.8 12.8l108.8 96c12.8 12.8 16 35.2 0 48L832 320c-6.4 6.4-19.2 9.6-28.8 9.6-19.2 0-35.2-16-35.2-35.2 0-9.6 6.4-19.2 12.8-25.6l41.6-38.4H326.4C217.6 233.6 128 323.2 128 435.2v89.6c0 19.2-12.8 32-32 32s-32-12.8-32-32v-86.4C64 288 182.4 169.6 329.6 169.6z"
                        p-id="2181"
                    ></path>
                </svg>

                <svg
                    t="1668787191526"
                    data-tour="player-mode"
                    @click="changePlayMode()"
                    v-delayed-tooltip="'单曲循环'"
                    v-show="playMode == 2"
                    class="icon"
                    viewBox="0 0 1024 1024"
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    p-id="2500"
                    width="200"
                    height="200"
                >
                    <path
                        d="M928 476.8c-19.2 0-32 12.8-32 32v86.4c0 108.8-86.4 198.4-198.4 198.4H201.6l41.6-38.4c6.4-6.4 12.8-16 12.8-25.6 0-19.2-16-35.2-35.2-35.2-9.6 0-22.4 3.2-28.8 9.6l-108.8 99.2c-16 12.8-12.8 35.2 0 48l108.8 96c6.4 6.4 19.2 12.8 28.8 12.8 19.2 0 35.2-12.8 38.4-32 0-12.8-6.4-22.4-16-28.8l-48-44.8h499.2c147.2 0 265.6-118.4 265.6-259.2v-86.4c0-19.2-12.8-32-32-32zM96 556.8c19.2 0 32-12.8 32-32v-89.6c0-112 89.6-201.6 198.4-204.8h496l-41.6 38.4c-6.4 6.4-12.8 16-12.8 25.6 0 19.2 16 35.2 35.2 35.2 9.6 0 22.4-3.2 28.8-9.6l105.6-99.2c16-12.8 12.8-35.2 0-48l-108.8-96c-6.4-6.4-19.2-12.8-28.8-12.8-19.2 0-35.2 12.8-38.4 32 0 12.8 6.4 22.4 16 28.8l48 44.8H329.6C182.4 169.6 64 288 64 438.4v86.4c0 19.2 12.8 32 32 32z"
                        p-id="2501"
                    ></path>
                    <path d="M544 672V352h-48L416 409.6l16 41.6 60.8-41.6V672z" p-id="2502"></path>
                </svg>

                <svg
                    t="1668787213634"
                    data-tour="player-mode"
                    @click="changePlayMode()"
                    v-delayed-tooltip="'随机播放'"
                    v-show="playMode == 3"
                    class="icon"
                    viewBox="0 0 1024 1024"
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    p-id="2661"
                    width="200"
                    height="200"
                >
                    <path
                        d="M844.8 665.6c-6.4-6.4-16-12.8-25.6-9.6-19.2 0-35.2 16-35.2 35.2 0 9.6 6.4 19.2 12.8 25.6l41.6 41.6c-44.8-6.4-86.4-22.4-121.6-51.2-3.2 0-3.2-3.2-6.4-6.4L332.8 304C268.8 233.6 192 195.2 99.2 195.2c-19.2 0-35.2 16-35.2 35.2s16 32 35.2 32c73.6 0 134.4 32 182.4 86.4l384 400 6.4 6.4c48 38.4 108.8 64 172.8 70.4l-48 44.8c-9.6 6.4-16 19.2-16 28.8 0 19.2 19.2 35.2 38.4 32 9.6 0 19.2-6.4 25.6-12.8l99.2-92.8c16-16 16-41.6 0-57.6l-99.2-102.4z m-3.2-556.8c-12.8-16-32-19.2-48-6.4-9.6 6.4-12.8 16-12.8 25.6 0 12.8 3.2 22.4 16 28.8l41.6 41.6c-73.6 9.6-140.8 38.4-192 89.6l-115.2 118.4c-12.8 12.8-12.8 32 0 44.8 6.4 6.4 16 9.6 25.6 9.6s19.2-3.2 25.6-9.6l112-118.4c41.6-38.4 92.8-64 147.2-70.4l-44.8 44.8c-6.4 6.4-12.8 16-12.8 25.6 0 19.2 16 35.2 32 35.2 9.6 0 19.2-3.2 28.8-9.6L950.4 256c12.8-12.8 12.8-35.2 0-48l-108.8-99.2m-438.4 448c-9.6 0-19.2 3.2-25.6 9.6l-118.4 121.6c-48 44.8-96 67.2-160 67.2H96c-19.2 0-35.2 16-35.2 35.2s16 32 35.2 32h3.2c83.2 0 147.2-32 211.2-86.4l121.6-124.8c6.4-6.4 9.6-12.8 9.6-22.4 0-9.6-3.2-16-9.6-22.4-9.6-6.4-19.2-9.6-28.8-9.6z"
                        p-id="2662"
                    ></path>
                </svg>

                <!-- 歌词候选选择按钮 -->
                <svg
                    v-if="canSelectLyrics"
                    @click="toggleLyricSelectorPanel"
                    v-delayed-tooltip="props.rightPanelMode === 2 ? '保存歌词' : '选择歌词'"
                    :class="{ 'lyric-select-icon-active': props.rightPanelMode === 2, 'lyric-select-icon-inactive': props.rightPanelMode !== 2 }"
                    class="icon lyric-select-icon"
                    viewBox="0 0 24 24"
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    width="32"
                    height="32"
                >
                    <path class="lyric-select-page" d="M6 3.8h8.5l3.5 3.7v12.7H6z" />
                    <path class="lyric-select-fold" d="M14.5 3.8v3.7H18" />
                    <line class="lyric-select-line" x1="8.6" y1="10.5" x2="15.5" y2="10.5" />
                    <line class="lyric-select-line" x1="8.6" y1="13.5" x2="14.2" y2="13.5" />
                    <path class="lyric-select-note" d="M16.6 11.4v4.8a1.6 1.6 0 1 1-.7-1.3V9.5l2.4-.7" />
                </svg>

                <!-- 歌词/评论切换按钮：本地歌曲隐藏评论按钮 -->
                <svg
                    v-if="songList?.[currentIndex]?.type !== 'local' && !isCurrentSirenSong"
                    @click="toggleCommentPanel"
                    @keydown.enter.prevent="toggleCommentPanel"
                    @keydown.space.prevent="toggleCommentPanel"
                    v-delayed-tooltip="props.rightPanelMode === 1 ? '查看歌词' : '查看评论'"
                    :class="{ 'comment-icon-active': props.rightPanelMode === 1, 'comment-icon-inactive': props.rightPanelMode !== 1 }"
                    class="icon comment-icon"
                    role="button"
                    tabindex="0"
                    :aria-label="props.rightPanelMode === 1 ? '查看歌词' : '查看评论'"
                    :aria-pressed="props.rightPanelMode === 1"
                    viewBox="0 0 24 24"
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    width="32"
                    height="32"
                >
                    <path class="comment-bubble" d="M6.4 5.5h8.3a2.8 2.8 0 0 1 2.8 2.8v5a2.8 2.8 0 0 1-2.8 2.8H9.3l-3.8 3v-3h-.3a2.8 2.8 0 0 1-2.8-2.8v-5a2.8 2.8 0 0 1 2.8-2.8h1.2z" />
                    <line class="comment-line" x1="7.2" y1="9.9" x2="13.3" y2="9.9" />
                    <line class="comment-line" x1="7.2" y1="12.6" x2="11.4" y2="12.6" />
                    <rect class="comment-count-pill" :x="commentCountBadgeX" y="0.7" :width="commentCountBadgeWidth" height="9.2" :rx="commentCountBadgeRx" />
                    <text class="comment-count-text" :x="commentCountBadgeCenterX" y="5.35" text-anchor="middle" dominant-baseline="middle" :style="{ fontSize: `${commentCountFontSize}px` }">
                        {{ commentCountText }}
                    </text>
                </svg>
                <!-- 桌面歌词控制按钮 -->
                <svg
                    @click="toggleDesktopLyric"
                    v-delayed-tooltip="isDesktopLyricOpen ? '关闭桌面歌词' : '打开桌面歌词'"
                    :class="{ active: isDesktopLyricOpen }"
                    class="icon desktop-lyric-btn"
                    viewBox="0 0 1024 1024"
                    xmlns="http://www.w3.org/2000/svg"
                    width="200"
                    height="200"
                >
                    <path
                        d="M896 128H128c-70.4 0-128 57.6-128 128v512c0 70.4 57.6 128 128 128h768c70.4 0 128-57.6 128-128V256c0-70.4-57.6-128-128-128zM128 192h768c35.2 0 64 28.8 64 64v85.333333H64V256c0-35.2 28.8-64 64-64z m768 640H128c-35.2 0-64-28.8-64-64V405.333333h896V768c0 35.2-28.8 64-64 64z"
                    ></path>
                    <path d="M256 576h512v64H256z m0 128h384v64H256z"></path>
                </svg>
            </div>
        </div>

        <Teleport to="body">
            <transition name="song-info-metro" :duration="{ enter: 950, leave: 700 }" @after-enter="onSongInfoAfterEnter" @after-leave="onSongInfoAfterLeave">
                <div ref="songInfoLayer" v-if="songInfoShow && currentSong" class="song-info-layer" tabindex="-1" @click.self="closeSongInfo" @keydown.esc="closeSongInfo">
                    <div class="song-info-dialog" :class="{ 'song-info-dialog-active': songInfoShowDelay }" role="dialog" aria-modal="true" aria-label="歌曲信息">
                        <div class="song-info-content">
                            <div class="song-info-title">歌曲信息</div>
                            <div class="song-info-groups">
                                <section class="song-info-group" v-for="group in songInfoGroups" :key="group.title">
                                    <h3>{{ group.title }}</h3>
                                    <dl>
                                        <template v-for="item in group.items" :key="item.label">
                                            <dt>{{ item.label }}</dt>
                                            <dd>{{ item.value }}</dd>
                                        </template>
                                    </dl>
                                </section>
                            </div>
                        </div>
                        <div class="song-info-close" role="button" tabindex="0" aria-label="关闭歌曲信息" @click="closeSongInfo" @keydown.enter.prevent="closeSongInfo" @keydown.space.prevent="closeSongInfo">
                            <svg class="icon" viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg" width="200" height="200">
                                <path d="M576 512l277.333333 277.333333-64 64-277.333333-277.333333L234.666667 853.333333 170.666667 789.333333l277.333333-277.333333L170.666667 234.666667 234.666667 170.666667l277.333333 277.333333L789.333333 170.666667 853.333333 234.666667 576 512z" />
                            </svg>
                        </div>
                        <span class="song-info-corner song-info-corner1"></span>
                        <span class="song-info-corner song-info-corner2"></span>
                        <span class="song-info-corner song-info-corner3"></span>
                        <span class="song-info-corner song-info-corner4"></span>
                    </div>
                </div>
            </transition>
        </Teleport>

        <PlayList class="playlist-widget-player" :class="{ 'playlist-widget-open': playlistWidgetShow }"></PlayList>

        <span class="border border1"></span>
        <span class="border border2"></span>
        <span class="border border3"></span>
        <span class="border border4"></span>
    </div>
</template>

<style scoped lang="scss">
@use '../assets/styles/dialog-entry' as entry;
@include entry.keyframes;
.player-container {
    position: relative;
    z-index: 99;
    &:hover {
        .song-control {
            animation: song-control 0.1s forwards;
            @keyframes song-control {
                10% {
                    opacity: 0;
                }
                20% {
                    opacity: 1;
                }
                30% {
                    opacity: 1;
                }
                40% {
                    opacity: 0;
                }
                50% {
                    opacity: 0;
                }
                60% {
                    opacity: 1;
                }
                70% {
                    opacity: 1;
                }
                80% {
                    opacity: 0;
                }
                90% {
                    opacity: 0;
                }
                100% {
                    opacity: 1;
                }
            }
            svg {
                transition: 0.2s;
                &:hover {
                    cursor: pointer;
                }
                &:active {
                    transform: scale(0.9);
                }
            }
        }
    }
    .player {
        width: 100%;
        height: 100%;
        transition: 0.2s;
        // 右侧工具栏超出播放器主体，文字等局部裁切由各自容器负责。
        overflow: visible;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        .player-body {
            // 主体随外壳展开裁切；工具栏留在这一层之外，避免互相影响。
            width: 100%;
            height: 100%;
            min-height: 0;
            flex-shrink: 0;
            overflow: hidden;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            // 只在跨过布局断点时换动画，同一种布局内拖动窗口不会反复触发。
            animation: player-columns 210ms cubic-bezier(.22, .8, .25, 1);
        }
        .player-cover {
            --cover-cue-delay: var(--player-entry-total, 900ms);
            --cover-settle-duration: 300ms;
            width: 100%;
            flex-shrink: 0;
            transition: 0.2s cubic-bezier(0.33, 0.88, 0.47, 0.94);
            position: relative;
            z-index: 99;
            &.cover-replay {
                // 切歌只重播封面局部动画，无需再等待面板展开。
                --cover-cue-delay: 0ms;
            }
            &.cover-replay-waiting {
                .cover-corners {
                    // 加载期间保持放大贴边，取消上一首尚未结束的闪烁/呼吸。
                    animation: none;
                }
            }
            .cover-stage {
                position: relative;
                // 缩放层独立于切歌和视频悬停反馈，不改变封面占位或下方信息布局。
                transform: scale(1.04);
            }
            &.cover-replay-waiting .cover-stage,
            &.cover-replay .cover-stage {
                // 切歌回到准备态也做过渡；首次打开仍按面板入场时间轴定位。
                transition: transform var(--cover-settle-duration) cubic-bezier(0.4, 0, 0.12, 1);
            }
            &.cover-released {
                .cover-stage {
                    animation: cover-settle var(--cover-settle-duration) cubic-bezier(0.4, 0, 0.12, 1) forwards;
                }
                .c-border {
                    animation: cover-corners-expand var(--cover-settle-duration) cubic-bezier(0.4, 0, 0.12, 1) forwards,
                        cover-corner-breathe 3.6s var(--cover-settle-duration) ease-in-out infinite;
                }
            }
            &.cover-replay.cover-released .cover-stage {
                animation: none;
                transform: scale(1);
            }
            .cover {
                padding: 1.5vh;
                width: 100%;
                opacity: 1;
                transform: scale(1);
                transition: 0.1s cubic-bezier(0.3, 0.79, 0.55, 0.99);
                .cover-artwork {
                    // 图片尚未返回、缺少封面或加载失败时，始终保留完整封面槽位。
                    width: 100%;
                    aspect-ratio: 1;
                    position: relative;
                    overflow: hidden;
                    background: var(--cover-artwork-base, rgba(0, 0, 0, 0.07));
                }
                .cover-skeleton,
                img {
                    position: absolute;
                    inset: 0;
                    width: 100%;
                    height: 100%;
                }
                img {
                    object-fit: cover;
                    box-shadow: 0 0 8px 0 rgba(0, 0, 0, 0.05);
                    opacity: 0;
                    transform: scale(1);
                    transition: opacity 0.15s ease, transform 0.1s cubic-bezier(0.3, 0.79, 0.55, 0.99);
                    &.cover-image-ready {
                        opacity: 1;
                    }
                }
            }
            .back-Video {
                &:hover {
                    cursor: pointer;
                    transform: scale(1.05);
                }
            }
            $boderpx: 2 + Px;
            .cover-corners {
                position: absolute;
                inset: 0;
                pointer-events: none;
                // 双闪独占外层透明度，子角标的呼吸与位移动画无法覆盖它。
                animation: dialog-entry-cue entry.$prepare-duration var(--cover-cue-delay) steps(1, end) forwards;
            }
            .c-border {
                width: 4vh;
                height: 4vh;
                position: absolute;
                transform-origin: center;
                filter: drop-shadow(0 0 1px rgba(255, 255, 255, 0.8));
                // 初始偏移与 .cover 的内边距一致，四角紧贴放大的封面。
                // translate 与呼吸动画的 transform 分离，避免外扩时互相覆盖。
                translate: var(--cover-corner-x) var(--cover-corner-y);
            }
            .c-border1 {
                --cover-corner-x: 1.5vh;
                --cover-corner-y: 1.5vh;
                top: 0;
                left: 0;
                border: {
                    top: $boderpx solid black;
                    left: $boderpx solid black;
                }
            }
            .c-border2 {
                --cover-corner-x: -1.5vh;
                --cover-corner-y: 1.5vh;
                top: 0;
                right: 0;
                border: {
                    top: $boderpx solid black;
                    right: $boderpx solid black;
                }
            }
            .c-border3 {
                --cover-corner-x: -1.5vh;
                --cover-corner-y: -1.5vh;
                bottom: 0;
                right: 0;
                border: {
                    bottom: $boderpx solid black;
                    right: $boderpx solid black;
                }
            }
            .c-border4 {
                --cover-corner-x: 1.5vh;
                --cover-corner-y: -1.5vh;
                bottom: 0;
                left: 0;
                border: {
                    bottom: $boderpx solid black;
                    left: $boderpx solid black;
                }
            }
        }
        .player-info {
            margin-top: 1vh;
            padding: 1.5vh;
            width: 100%;
            .info-music {
                width: 100%;
                display: flex;
                flex-direction: row;
                justify-content: flex-start;
                align-items: center;
                text-align: left;
                white-space: nowrap;
                position: relative;
                &:first-child {
                    padding-bottom: 1.2vh;
                    overflow: hidden;
                }
                .music-name-lable,
                .music-author-lable {
                    position: absolute;
                }
                .music-name,
                .music-author {
                    margin-left: 10px;
                    width: 100%;
                    font-family: SourceHanSansCN-Bold;
                    user-select: text;
                    &::-webkit-scrollbar {
                        display: none;
                    }
                }
                .music-name {
                    margin-left: 1.5vh;
                    overflow: hidden;
                    white-space: nowrap;
                    text-overflow: ellipsis;
                }
                .music-name-lable {
                    width: 100%;
                    height: max(18px, 2.9vh);
                    background-color: black;
                    transition: 0.3s cubic-bezier(0.22, 0.89, 0.58, 0.99);
                    transform: translateX(calc(-100% + 5px));
                }
                .music-name-lable-in {
                    transform: translateX(0);
                }
                .music-name {
                    padding: 0.3vh 0;
                    font-family: SourceHanSansCN-Bold;
                    font-weight: bold;
                    font-size: max(16px, 2.4vh);
                    color: black;
                }
                .music-name-in {
                    opacity: 0;
                }
                .music-author-lable {
                    width: 8px;
                    height: 8px;
                    border: 0.5px solid rgb(105, 105, 105);
                    position: absolute;
                    top: 50%;
                    transform: translateY(-50%);
                    left: -2px;
                    &::after {
                        content: '';
                        width: 4px;
                        height: 4px;
                        background-color: rgb(105, 105, 105);
                        position: absolute;
                        top: 50%;
                        left: 50%;
                        transform: translate(-50%, -50%);
                    }
                }
                .music-author-lable-video {
                    border: 0.5px solid rgb(0, 0, 0);
                    &::after {
                        background-color: rgb(0, 0, 0);
                    }
                }
                .music-author {
                    overflow: hidden;
                    text-overflow: ellipsis;
                    font-size: clamp(12px, 1.35vh, 14px);
                    line-height: 1.35;
                    letter-spacing: 0.15px;
                    color: var(--muted-text);
                    -webkit-font-smoothing: antialiased;
                    text-rendering: optimizeLegibility;
                    .author {
                        transition: 0.2s;
                        &:hover {
                            cursor: pointer;
                            color: var(--text) !important;
                        }
                        &.disabled {
                            pointer-events: none;
                        }
                    }
                }
            }
        }
        .player-control {
            padding: 1.5vh;
            height: 32%;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            .player-process {
                .process-time {
                    position: relative;
                    display: flex;
                    flex-direction: row;
                    justify-content: space-between;
                    align-items: center;
                    font: max(12px, 1.5vh) Bender-Bold;
                    color: black;

                    .chorus-badge {
                        position: absolute;
                        left: 50%;
                        transform: translateX(-50%);
                        display: inline-flex;
                        align-items: center;
                        gap: 5px;
                        padding: 0 7px;
                        height: 1.7vh;
                        font: 1.1vh Bender-Bold, sans-serif;
                        letter-spacing: 0.8px;
                        color: #111213;
                        background: #f59e0b;
                        border: 0.5px solid #f59e0b;
                        cursor: pointer;
                        user-select: none;
                        white-space: nowrap;
                        box-shadow: 0 0 10px rgba(245, 158, 11, 0.45);
                        z-index: 3;
                        transition: opacity 0.2s ease, transform 0.2s ease, left 0.25s ease, box-shadow 0.2s ease;

                        &:hover {
                            box-shadow: 0 0 14px rgba(245, 158, 11, 0.65);
                            transform: translateX(-50%) scale(1.05);
                        }

                        &:active {
                            transform: translateX(-50%) scale(0.96);
                        }

                        .chorus-badge-dot {
                            font-size: 0.85vh;
                            color: #111213;
                            display: inline-flex;
                            align-items: center;
                            line-height: 1;
                            animation: chorus-pulse 1.2s infinite ease-in-out;
                        }

                        .chorus-badge-tag {
                            font-size: 1.1vh;
                            color: #111213;
                            font-weight: 700;
                            letter-spacing: 1px;
                        }
                    }

                    .chorus-badge-fade-enter-active,
                    .chorus-badge-fade-leave-active {
                        transition: opacity 0.25s cubic-bezier(0.25, 1, 0.5, 1), transform 0.25s cubic-bezier(0.25, 1, 0.5, 1);
                    }

                    .chorus-badge-fade-enter-from,
                    .chorus-badge-fade-leave-to {
                        opacity: 0;
                        transform: translate(-50%, -4px) !important;
                    }

                    .chorus-badge-fade-enter-to,
                    .chorus-badge-fade-leave-from {
                        opacity: 1;
                        transform: translate(-50%, 0) !important;
                    }
                }

                .process {
                    width: 100%;
                    height: max(9px, 1.3vh);
                    position: relative;

                    .music-progress {
                        width: 100% !important;
                        height: 100% !important;
                        box-shadow: 0 0 0 0.5px var(--text);
                        transition: 0.2s;
                        :deep(.vue-slider-process),
                        :deep(.vue-slider-dot) {
                            transition-timing-function: cubic-bezier(0.16, 1, 0.3, 1) !important;
                        }
                        @media (prefers-reduced-motion: reduce) {
                            :deep(.vue-slider-process),
                            :deep(.vue-slider-dot) {
                                transition-duration: 0s !important;
                            }
                        }
                    }

                    .chorus-track-overlay {
                        position: absolute;
                        top: 0;
                        left: 0;
                        width: 100%;
                        height: 100%;
                        pointer-events: none;
                        z-index: 2;

                        .chorus-track-segment {
                            position: absolute;
                            top: 0;
                            height: 100%;
                            pointer-events: none;

                            .chorus-segment-bar {
                                width: 100%;
                                height: 100%;
                                position: relative;
                                background-image: repeating-linear-gradient(
                                    -45deg,
                                    rgba(245, 158, 11, 0.28),
                                    rgba(245, 158, 11, 0.28) 3px,
                                    rgba(245, 158, 11, 0.08) 3px,
                                    rgba(245, 158, 11, 0.08) 6px
                                );
                                border-top: 1.5px solid rgba(245, 158, 11, 0.85);
                                border-bottom: 1.5px solid rgba(245, 158, 11, 0.85);
                                box-sizing: border-box;
                                overflow: hidden;
                                transition: background-color 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease;
                            }

                            .chorus-pin {
                                position: absolute;
                                top: -6px;
                                left: 0;
                                transform: translateX(-50%);
                                width: 0;
                                height: 0;
                                border-left: 4px solid transparent;
                                border-right: 4px solid transparent;
                                border-top: 5px solid #f59e0b;
                                cursor: pointer;
                                pointer-events: auto;
                                z-index: 6;
                                transition: transform 0.15s ease, filter 0.15s ease;

                                &:hover {
                                    transform: translateX(-50%) scale(1.35);
                                    filter: drop-shadow(0 0 4px #f59e0b);
                                }
                            }

                            .chorus-tick {
                                position: absolute;
                                top: -2px;
                                bottom: -2px;
                                width: 1.5px;
                                background-color: #f59e0b;
                                pointer-events: none;
                                z-index: 3;

                                &.start-tick {
                                    left: 0;
                                }
                                &.end-tick {
                                    right: 0;
                                }
                            }

                            &.is-active {
                                .chorus-segment-bar {
                                    background-image: repeating-linear-gradient(
                                        -45deg,
                                        rgba(245, 158, 11, 0.5),
                                        rgba(245, 158, 11, 0.5) 3px,
                                        rgba(245, 158, 11, 0.18) 3px,
                                        rgba(245, 158, 11, 0.18) 6px
                                    );
                                    border-top-color: #fbbf24;
                                    border-bottom-color: #fbbf24;
                                    box-shadow: 0 0 8px rgba(245, 158, 11, 0.5);
                                }

                                .chorus-tick {
                                    background-color: #fbbf24;
                                    box-shadow: 0 0 4px #fbbf24;
                                }

                                .chorus-pin {
                                    border-top-color: #fbbf24;
                                    filter: drop-shadow(0 0 3px #fbbf24);
                                }
                            }
                        }
                    }
                }
            }
            .control {
                display: flex;
                flex-direction: row;
                justify-content: space-evenly;
                align-items: center;
                button {
                    width: max(32px, 5vh);
                    aspect-ratio: 1;
                    padding: 0;
                    border: 0;
                    background: transparent !important;
                    color: var(--text);
                    border-radius: 0;
                    transition: transform .15s;
                    &:hover { transform: scale(1.08); }
                    &:active { transform: scale(.92); }
                    &:focus-visible { outline: 2px solid currentColor !important; }
                    svg { width: 100%; height: 100%; }
                }
            }
            .player-voluem {
                position: relative;
                .voluem {
                    width: 100%;
                    height: max(9px, 1.3vh);
                    position: relative;
                    .volume-slider {
                        height: 100% !important;
                        box-shadow: 0 0 0 0.5px var(--text) !important;
                    }
                    .voluem-outline {
                        width: 100%;
                        height: 100%;
                        border: 1px solid var(--text);
                        position: absolute;
                    }
                    .voluem-content {
                        width: 46%;
                        height: 100%;
                        background-color: var(--text);
                        position: absolute;
                    }
                }
                .voluem-num {
                    display: flex;
                    flex-direction: row;
                    justify-content: space-between;
                    align-items: center;
                    font: max(12px, 1.5vh) Bender-Bold;
                    color: black;

                    .bar-mode-tabs {
                        display: inline-flex;
                        align-items: center;
                        gap: 0.65vh;
                        user-select: none;
                    }

                    .mode-divider {
                        opacity: 0.32;
                        font-size: max(11px, 1.3vh);
                        pointer-events: none;
                    }

                    .mode-tab {
                        display: inline-flex;
                        align-items: center;
                        gap: 0.45vh;
                        opacity: 0.42;
                        cursor: pointer;
                        transition: opacity 0.18s ease, transform 0.18s ease;
                        position: relative;

                        &.active {
                            opacity: 1;
                        }

                        &.modified:not(.active) {
                            opacity: 0.86;
                        }

                        &:hover {
                            opacity: 0.92;
                        }

                        &:active {
                            transform: scale(0.95);
                        }
                    }

                    .speed-badge {
                        font-style: normal;
                        font: max(10px, 1.15vh) Bender-Bold;
                        line-height: 1;
                        padding: 0.15vh 0.45vh;
                        background-color: var(--text);
                        color: var(--bg) !important;
                        letter-spacing: 0.02em;
                    }

                    .speed-num {
                        transition: opacity 0.18s ease, transform 0.18s ease;

                        &.is-resettable {
                            cursor: pointer;
                            text-decoration: underline;
                            text-decoration-thickness: 1px;
                            text-underline-offset: 2px;

                            &:hover {
                                opacity: 0.72;
                            }

                            &:active {
                                transform: scale(0.94);
                            }
                        }
                    }
                }
                .speed-presets {
                    position: absolute;
                    bottom: calc(100% + 0.55vh);
                    left: 0;
                    right: 0;
                    z-index: 5;
                    display: grid;
                    grid-template-columns: repeat(6, minmax(0, 1fr));
                    gap: 0.45vh;
                    width: 100%;

                    .speed-preset-chip {
                        appearance: none;
                        min-width: 0;
                        height: max(16px, 2.1vh);
                        padding: 0;
                        border: 0.5px solid var(--text) !important;
                        border-radius: 0 !important;
                        background-color: transparent !important;
                        color: var(--text) !important;
                        font: max(10px, 1.18vh) Bender-Bold;
                        letter-spacing: 0.01em;
                        display: inline-flex;
                        align-items: center;
                        justify-content: center;
                        cursor: pointer;
                        opacity: 0.68;
                        transition: opacity 0.16s ease, background-color 0.16s ease, color 0.16s ease, transform 0.14s ease;

                        &:hover:not(:disabled) {
                            opacity: 1;
                            background-color: rgba(128, 128, 128, 0.14) !important;
                        }

                        &:active:not(:disabled) {
                            transform: scale(0.94);
                        }

                        &.active {
                            opacity: 1;
                            background-color: var(--text) !important;
                            color: var(--bg) !important;
                        }

                        &:disabled {
                            opacity: 0.32;
                            cursor: not-allowed;
                        }
                    }
                }
                .speed-presets-drop-enter-active,
                .speed-presets-drop-leave-active {
                    transition: opacity 0.18s cubic-bezier(0.3, 0.79, 0.55, 0.99), transform 0.18s cubic-bezier(0.3, 0.79, 0.55, 0.99);
                }
                .speed-presets-drop-enter-from,
                .speed-presets-drop-leave-to {
                    opacity: 0;
                    transform: translateY(0.4vh);
                }
            }
        }
        .song-control {
            width: 50px;
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 2.7vh;
            position: absolute;
            bottom: 2vh;
            right: -50px;
            opacity: 0;
            &:focus-within {
                opacity: 1;
            }
            svg {
                margin-top: 0;
                width: 2.5vh;
                height: 2.5vh;
                display: block;
            }
            .lyric-glyph-toggle {
                padding: 0;
                border: 0;
                border-radius: 0;
                background: transparent !important; // 覆盖暗色主题的通用按钮底色
                color: var(--text, #000);
                opacity: 0.55;
                text {
                    font: 700 15px SourceHanSansCN-Bold, sans-serif;
                }
                &[aria-pressed='true'],
                &:hover,
                &:focus-visible {
                    opacity: 1;
                }
                &:focus-visible {
                    outline: 2px solid currentColor !important;
                    outline-offset: 3px;
                }
            }
            .like-icon.liked path {
                fill: #E5404F;
            }
        }
    }
    .playlist-widget-player {
        position: absolute;
        right: -370px;
        bottom: 0;
        z-index: 1000;
        transform-origin: bottom left;
    }
    $boderPosition: -0.75 + vh;
    .border {
        width: 1.5vh;
        height: 1.5vh;
        background-color: black;
        position: absolute;
        z-index: 100;
    }
    .border1 {
        top: $boderPosition;
        left: $boderPosition;
    }
    .border2 {
        top: $boderPosition;
        right: $boderPosition;
    }
    .border3 {
        bottom: $boderPosition;
        right: $boderPosition;
    }
    .border4 {
        bottom: $boderPosition;
        left: $boderPosition;
    }

    // 歌词候选图标样式
    .lyric-select-icon {
        cursor: pointer;
        transition: color 0.3s ease, opacity 0.3s ease, transform 0.3s ease;
        color: rgba(0, 0, 0, 0.6);
        overflow: visible;
        width: 3.16vh !important;
        height: 3.16vh !important;
        margin-bottom: -0.5vh;

        .lyric-select-page,
        .lyric-select-fold,
        .lyric-select-line,
        .lyric-select-note {
            fill: none;
            stroke: currentColor;
            stroke-width: 1.45;
            stroke-linecap: round;
            stroke-linejoin: round;
            vector-effect: non-scaling-stroke;
        }

        &.lyric-select-icon-inactive {
            color: #8a8a8a;
            opacity: 0.62;
        }

        &.lyric-select-icon-active {
            color: #000000;
            opacity: 1;
        }

        &:hover {
            transform: scale(1.05);
        }
    }

    // 评论图标样式
    .comment-icon {
        cursor: pointer;
        transition: color 0.3s ease, opacity 0.3s ease, transform 0.3s ease;
        color: rgba(0, 0, 0, 0.6);
        overflow: visible;
        width: 3.16vh !important;
        height: 3.16vh !important;
        margin-bottom: -0.5vh;

        .comment-bubble,
        .comment-line {
            fill: none;
            stroke: currentColor;
            stroke-width: 1.5;
            stroke-linecap: round;
            stroke-linejoin: round;
            vector-effect: non-scaling-stroke;
        }

        .comment-count-pill {
            fill: #000000;
            opacity: 0.96;
        }

        .comment-count-text {
            fill: #ffffff;
            opacity: 1;
            font-family: SourceHanSansCN-Bold;
            font-size: 7.2px;
            font-weight: 700;
            letter-spacing: 0;
        }

        &.comment-icon-inactive {
            color: #8a8a8a;

            .comment-bubble,
            .comment-line {
                opacity: 0.5;
            }
        }

        &.comment-icon-active {
            opacity: 1;
            color: #000000;
        }

        &:focus-visible {
            outline: 2px solid currentColor;
            outline-offset: 3px;
        }

        &:hover {
            transform: scale(1.05);
        }
    }

    .desktop-lyric-btn {
        opacity: 0.5;
        transition: opacity 0.2s ease, transform 0.2s ease;

        path {
            fill: #8a8a8a;
        }

        &.active {
            opacity: 1;

            path {
                fill: #000000;
            }
        }

        &:hover {
            opacity: 0.8;
            transform: scale(1.05);
        }

        &:active {
            transform: scale(0.95);
        }
    }

    .chorus-toggle {
        opacity: 0.5;
        transition: opacity 0.2s ease, transform 0.2s ease;

        path {
            fill: #8a8a8a;
        }

        &.active {
            opacity: 1;

            path {
                fill: #000000;
            }
        }

        &:hover {
            opacity: 0.8;
            transform: scale(1.05);
        }

        &:active {
            transform: scale(0.95);
        }
    }

    .song-info-button {
        overflow: visible;
        color: #8a8a8a;

        circle,
        line {
            fill: none;
            stroke: currentColor;
            stroke-width: 1.6;
            stroke-linecap: round;
            vector-effect: non-scaling-stroke;
        }

        .song-info-dot {
            fill: currentColor;
            stroke: none;
        }

        &:hover {
            color: #000000;
        }
    }

}

// 让封面使用文字和操作占位后剩余的正方形，矮窗不挤压底部滑杆。
@media (width < 700px), (height < 672px) {
    .player-container .player {
        .player-cover {
            flex: 1;
            min-height: 0;
            container-type: size;
            display: grid;
            grid-template: 100% / 100%;
            place-items: center;
            .cover-stage { width: min(100cqw, 100cqh); }
        }
        .player-control { flex-shrink: 0; min-height: 118px; }
        .song-control {
            max-height: calc(100% - 20px);
            gap: clamp(10px, 2.3vh, 22px);
            overflow: auto;
            scrollbar-width: none;
            > * { flex-shrink: 0; }
            svg { width: clamp(17px, 2.6vh, 23px); height: auto; }
        }
    }
}
.player-container.compact:not(.bar) {
    .border { width: 8px; height: 8px; }
    .border1, .border2 { top: -4px; }
    .border3, .border4 { bottom: -4px; }
    .border1, .border4 { left: -4px; }
    .border2, .border3 { right: -4px; }
    .player {
        .player-body { animation-name: player-stack; }
        .player-info {
            margin-top: 0;
            padding: clamp(6px, 1.7vh, 16px) min(1.5vh, 12px);
            .info-music {
                .music-name { margin-left: 12px; font-size: clamp(16px, min(5vw, 3.2vh), 22px); }
                .music-name-lable { height: 1.1em; }
            }
        }
        .player-control {
            height: clamp(126px, 30%, 235px);
            padding: min(1.5vh, 12px);
            .control button { width: clamp(32px, 6vh, 50px); }
        }
        .song-control { display: none; }
    }
    &.with-tools .song-control {
        display: flex;
        top: 0;
        bottom: 0;
        margin-block: auto;
        height: fit-content;
        max-height: 100%;
        padding-block: 4px;
        animation: none;
        opacity: 1;
    }
    &.panel-open .player-body { visibility: hidden; }

    // 中等横窗左右排列。再窄时保留曲名、进度、切歌和音量。
    @media (width >= 480px) and (height < 580px) {
        .player .player-body {
            animation-name: player-row;
            display: grid;
            grid-template: "art info" auto "art controls" auto / min(42%, 80vh) minmax(0, 1fr);
            align-content: center;
            column-gap: 2vw;
            .player-cover { grid-area: art; }
            .player-info { grid-area: info; }
            .player-control { grid-area: controls; height: clamp(118px, 40vh, 190px); }
        }
    }
    @media (width < 480px) and (height < 405px) {
        .player .player-body { animation-name: player-controls; }
        .player .player-cover { display: none; }
        .player .player-control { flex: 1; }
    }
    @media (height < 280px) {
        .player .player-body {
            animation-name: player-short;
            @media (width >= 480px) { animation-name: player-controls; }
            .player-control { min-height: 0; height: auto; gap: 8px; }
            .player-voluem { display: none; }
            .player-info { padding-block: 0 6px; }
        }
    }
    @media (height < 202px) {
        .player .player-body {
            .info-music:last-child, .process-time { display: none; }
        }
    }
    @media (width < 215px) {
        .player .player-control .player-voluem { display: none; }
    }
}

.player-container.compact .playlist-widget-player { display: none; }
.player-container.bar .player {
    // 只拖动内层。外壳右侧的留白属于展开按钮，原生拖动区会抢走它的点击。
    -webkit-app-region: drag;
    .song-control { display: none; }
    .player-body {
        animation-name: player-strip;
        display: grid;
        grid-template: "art info keys" minmax(0, 1fr) "art seek keys" auto / min(76vh, 17vw, 112px) minmax(0, 1fr) auto;
        gap: 0 min(14px, 3vw);
        align-items: center;
        padding: 1px;
        .player-cover {
            display: grid;
            grid-area: art;
            height: 100%;
            .cover { padding: 0; pointer-events: none; }
            .cover-corners { display: none; }
            .cover-stage { transform: none; animation: none; }
        }
        .player-info {
            grid-area: info;
            padding: 0;
            .info-music {
                display: flex;
                padding: 0;
                .music-name, .music-author { margin: 0; line-height: 1.35; }
                .music-name { font-size: clamp(14px, 18vh, 20px); }
                .music-author { font-size: 12px; pointer-events: none; }
                .music-author-lable, .music-name-lable { display: none; }
            }
        }
        .player-control { display: contents; }
        .control, .player-process, .player-voluem { -webkit-app-region: no-drag; }
        .control {
            grid-area: keys;
            gap: min(3px, 1vw);
            button {
                width: min(70vh, clamp(25px, 8vw, 38px));
                padding: min(7px, 1.5vw, 14vh);
                &.play-toggle {
                    padding: min(9px, 1.8vw, 16vh);
                    background: var(--text) !important;
                    svg path { stroke: var(--bg) !important; }
                }
                svg path { stroke-width: 13 !important; fill: none !important; }
            }
        }
        .player-process {
            grid-area: seek;
            .process-time { display: none; }
            .process {
                height: min(13px, 17vh);
                .music-progress {
                    box-shadow: none !important;
                    display: grid;
                    align-items: center;
                    :deep(.vue-slider-rail) {
                        height: 5px;
                        background: var(--border);
                    }
                    &:hover :deep(.vue-slider-rail) { height: 8px; }
                }
            }
        }
        .player-voluem, .chorus-track-overlay, .process-time .chorus-badge { display: none; }
        @media (height >= 104px) {
            .player-process .process-time { display: flex; }
        }
        @media (width >= 430px) and (70px <= height < 104px) {
            .player-info .info-music:last-child { padding-right: 91px; }
            .player-process .process-time {
                display: flex;
                position: absolute;
                right: 0;
                bottom: calc(100% + 4px);
                gap: 4px;
                .time-current::after { content: ' /'; opacity: .5; }
            }
            .player-process { position: relative; }
            .player-info { align-self: end; padding-bottom: 4px; }
        }
        @media (width >= 660px) and (height >= 68px) {
            animation-name: player-row;
            grid-template-columns: min(76vh, 112px) minmax(0, 1fr) auto 155px;
            grid-template-areas: "art info keys volume" "art seek keys volume";
            .player-voluem { display: block; grid-area: volume; }
        }
        @media (height < 66px) {
            .player-info .info-music:last-child { display: none; }
            .player-process .process { height: 7px; }
            .player-process .process .music-progress :deep(.vue-slider-dot) { height: 7px !important; }
        }
        @media (height < 37px) {
            .player-process { display: none; }
            .player-info .info-music .music-name { font-size: min(13px, 52vh); }
        }
        @media (width < 320px) {
            animation-name: player-controls;
            grid-template-columns: minmax(0, 1fr) auto;
            grid-template-areas: "info keys" "seek keys";
            .player-cover { display: none; }
        }
        @media (width < 212px) {
            animation-name: player-short;
            .control button:not(.play-toggle) { display: none; }
        }
    }
    ~ .border { display: none; }
}

@keyframes player-columns {
    from { opacity: .55; transform: translateX(10px); }
}
@keyframes player-stack {
    from { opacity: .55; transform: translateY(8px) scale(.985); }
}
@keyframes player-row {
    from { opacity: .55; transform: translateX(-9px) scale(.99); }
}
@keyframes player-controls {
    from { opacity: .6; transform: translateY(-5px); }
}
@keyframes player-short {
    from { opacity: .6; transform: scale(.975); }
}
@keyframes player-strip {
    from { opacity: .5; transform: translateY(3px) scale(.98); }
}

.song-info-layer {
    --song-info-width: min(700px, calc(100vw - 200px));
    --song-info-height: min(400px, calc(100vh - 140px));
    position: fixed;
    z-index: 10000;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 40px;
    box-sizing: border-box;
    outline: none;
}

.song-info-dialog {
    position: relative;
    width: 0;
    height: 0;
    padding: 0;
    background: rgba(0, 0, 0, 0.66);
    -webkit-backdrop-filter: blur(18px) saturate(120%);
    backdrop-filter: blur(18px) saturate(120%);
    border: 1px solid rgba(255, 255, 255, 0.12);
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
    color: rgba(255, 255, 255, 0.92);
    text-align: left;

    &-active {
        width: var(--song-info-width);
        height: var(--song-info-height);
        padding: 30px 60px;
    }
}

.song-info-content {
    width: 100%;
    height: 100%;
    overflow: hidden;
}

.song-info-title {
    padding-bottom: 14px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.18);
    font: 18px SourceHanSansCN-Bold;
    letter-spacing: 0.08em;
}

.song-info-groups {
    height: calc(100% - 42px);
    padding: 16px 2px 4px;
    overflow: auto;

    &::-webkit-scrollbar {
        display: none;
    }
}

.song-info-group {
    & + & {
        margin-top: 22px;
    }

    h3 {
        margin: 0 0 10px;
        color: rgba(255, 255, 255, 0.66);
        font: 11px Bender-Bold;
        letter-spacing: 0.16em;
    }

    dl {
        display: grid;
        grid-template-columns: 120px minmax(0, 1fr);
        gap: 8px 18px;
        margin: 0;
        font: 13px Source Han Sans;
        text-align: left;
    }

    dt {
        color: rgba(255, 255, 255, 0.62);
    }

    dd {
        min-width: 0;
        margin: 0;
        color: rgba(255, 255, 255, 0.94);
        overflow-wrap: anywhere;
        user-select: text;
    }
}

.song-info-close {
    width: 25px;
    height: 25px;
    position: absolute;
    z-index: 2;
    top: 15px;
    right: 15px;
    opacity: 0;
    animation: song-info-close-in 0.1s 0.65s forwards;

    &:hover {
        cursor: pointer;
        opacity: 0.8 !important;
    }

    svg {
        width: 100%;
        height: 100%;
    }

    path {
        fill: #ffffff !important;
    }
}

.song-info-corner {
    width: 9px;
    height: 9px;
    background-color: rgba(247, 247, 247, 0.9);
    position: absolute;
    @include entry.cue;
}

.song-info-corner1 { top: -4px; left: -4px; }
.song-info-corner2 { top: -4px; right: -4px; }
.song-info-corner3 { bottom: -4px; right: -4px; }
.song-info-corner4 { bottom: -4px; left: -4px; }

@media (width < 700px), (height < 480px) {
    .song-info-layer {
        --song-info-width: calc(100vw - 36px);
        --song-info-height: calc(100vh - 84px);
        padding: 0;
    }
    .song-info-dialog-active { padding: 16px; }
    .song-info-group dl { grid-template-columns: 70px minmax(0, 1fr); }
}
@media (height <= 160px) {
    .song-info-layer { display: none; }
}

.song-info-metro-enter-active {
    .song-info-dialog {
        animation: song-info-dialog-in 0.6s entry.$prepare-duration both;
    }
}

.song-info-metro-leave-active {
    .song-info-dialog {
        animation: song-info-dialog-in 0.6s 0.1s reverse both;
    }

    .song-info-close {
        display: none;
    }
}

@keyframes song-info-dialog-in {
    0% {
        width: 0;
        height: 0;
        padding: 0;
    }
    50% {
        width: var(--song-info-width);
        height: 0;
        padding: 0 60px;
    }
    100% {
        width: var(--song-info-width);
        height: var(--song-info-height);
        padding: 30px 60px;
    }
}

@keyframes song-info-close-in {
    from { opacity: 0; }
    to { opacity: 1; }
}

@keyframes chorus-pulse {
    0%, 100% {
        opacity: 1;
        transform: scale(1);
    }
    50% {
        opacity: 0.35;
        transform: scale(0.75);
    }
}

@keyframes cover-corner-breathe {
    0%, 100% { opacity: 1; transform: scale(1); }
    50% { opacity: 0.35; transform: scale(0.97); }
}

@keyframes cover-settle {
    from { transform: scale(1.04); }
    to { transform: scale(1); }
}

@keyframes cover-corners-expand {
    from { translate: var(--cover-corner-x) var(--cover-corner-y); }
    to { translate: 0 0; }
}

:global(html.dark .player-container .player-cover .cover-artwork) {
    --cover-artwork-base: rgba(255, 255, 255, 0.08);
}

@media (prefers-reduced-motion: reduce) {
    .player-container .player .player-body { animation: none !important; }
    .player-container .player .player-cover .cover {
        transition: none;
    }
    .player-container .player .player-cover .cover img {
        transition: none;
        transform: none;
    }
    .player-container .player .player-cover .cover-stage {
        animation: none !important;
        transition: none !important;
        transform: none !important;
    }
    .player-container .player .player-cover .cover-corners,
    .player-container .player .player-cover .c-border {
        // 直接显示最终构图，跳过闪烁、缩放、外扩和循环呼吸。
        animation: none !important;
        translate: none;
        opacity: 1;
    }
    .song-info-corner, .song-info-close,
    .song-info-metro-enter-active .song-info-dialog,
    .song-info-metro-leave-active .song-info-dialog,
    .chorus-badge .chorus-badge-dot {
        animation-duration: 0.01ms;
        animation-delay: 0ms;
    }
    .chorus-badge-fade-enter-active,
    .chorus-badge-fade-leave-active {
        transition: none !important;
    }
}
</style>

<style lang="scss">
body.onboarding-player-tools-visible .player-container .player .song-control {
    opacity: 1 !important;
    animation: none !important;
}
</style>
