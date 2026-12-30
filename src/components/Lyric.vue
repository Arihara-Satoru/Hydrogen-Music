<script setup>
import { ref, watch, onMounted, onUnmounted, nextTick, computed } from 'vue';
import { changeProgress, musicVideoCheck } from '../utils/player';
import { usePlayerStore } from '../store/playerStore';
import { storeToRefs } from 'pinia';
import { syncLyricIndexForSeek } from '../composables/usePlayerRuntime';
import { useLyricFurigana } from '../composables/useLyricFurigana';
import { vDelayedTooltip } from '../utils/delayedTooltip';
import loudnessBadge from '../assets/img/loudness-badge.png';
import { formatAudioInfo } from '../utils/quality';
import { recordPlayerAnimationState } from '../utils/animationDiagnosticState';

const props = defineProps({
    panelVisible: { type: Boolean, default: true },
    allowFurigana: { type: Boolean, default: true },
});

const playerStore = usePlayerStore();
const {
    playing,
    progress,
    lyricsObjArr,
    songList,
    currentIndex,
    currentMusic,
    widgetState,
    lyricShow,
    lyricEle,
    isLyricDelay,
    lyricSize,
    tlyricSize,
    rlyricSize,
    furiganaSize,
    lyricType,
    lyricInterludeTime,
    lyricBlur,
    lyricFurigana,
    videoIsPlaying,
} = storeToRefs(playerStore);

const lyricScroll = ref();
const lyricScrollArea = ref();
const lyricLines = ref();
const heightVal = ref(0);
const minHeightVal = ref(null);
const maxHeightVal = ref(null);
const lineOffset = ref(0);
const isLyricActive = ref(true);
const pauseActiveTimer = ref(null);
const lycCurrentIndex = ref(null);
const interludeIndex = ref(null);
const interludeAnimation = ref(false);
const interludeRemainingTime = ref(null);
// 当从有间奏的行切换到下一行时，立即折叠上一行的间奏，避免其收起动画影响高度测量
const interludeFastClose = ref(false);
let interludeInTimer = null;
let interludeOutTimer = null;
let interludeProgressInterval = null;
// 在“上一句预计结束”时再启动间奏的延迟定时器（启发式）
let interludeDeferStartTimer = null;

let initMax = null;
let initOffset = null;
let size = null;
let lyricRevealToken = 0;

const LYRIC_FONT_READY_TIMEOUT_MS = 900;
const LYRIC_LAYOUT_STABLE_SAMPLE_TARGET = 2;
const LYRIC_LAYOUT_STABLE_MAX_ATTEMPTS = 8;
const LYRIC_MANUAL_SCROLL_RESUME_MS = 2000;

// 切回歌词时抑制首帧闪烁（先隐藏，定位完成后再显示）
const suppressLyricFlash = ref(true);
const lyricAreaReady = ref(false);
const lyricRevealAnimating = ref(false);
const lyricEntryTrack = ref();
let lyricEntryAnimation = null;

function cancelLyricEntry() {
    if (lyricEntryAnimation) lyricEntryAnimation.cancel();
    lyricEntryAnimation = null;
    lyricRevealAnimating.value = false;
}

function startLyricEntry(token) {
    cancelLyricEntry();
    const track = lyricEntryTrack.value;
    if (!track || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // 在真实正文行之间选取起点，首句从后方回滚，尾句从前方滚入。
    // 不复制歌词，也不越过首尾边界；只有一行时使用轻微的归位位移。
    const indices = Array.from(lyricsObjArr.value || [], (item, index) => item?.lyric?.trim() ? index : -1)
        .filter(index => index >= 0);
    if (!indices.length) return;
    const target = Math.max(0, indices.indexOf(lycCurrentIndex.value));
    const currentOffset = computeCumulativeOffset(indices[target]);
    const maxTravel = (lyricScroll.value?.clientHeight || 500) * 2.2;
    const before = currentOffset - computeCumulativeOffset(indices[0]);
    const after = computeCumulativeOffset(indices[indices.length - 1]) - currentOffset;
    // 靠近开头时借用后方歌词，避免只能滚动一两行；尾部始终使用前方内容。
    const direction = before >= Math.min(maxTravel, after) ? -1 : 1;
    let start = target;
    for (let step = target + direction; step >= 0 && step < indices.length; step += direction) {
        const distance = Math.abs(currentOffset - computeCumulativeOffset(indices[step]));
        if (distance > maxTravel) break;
        start = step;
    }
    const delta = currentOffset - computeCumulativeOffset(indices[start]);
    const travel = delta || Math.min(32, (cachedLineHeights?.[indices[target]] || 60) * 0.35);
    lyricRevealAnimating.value = true;
    const animation = track.animate([
        { transform: `translate3d(0, ${travel}px, 0)` },
        { transform: 'translate3d(0, 0, 0)' },
    ], { duration: delta ? 1800 : 650, easing: 'cubic-bezier(0.18, 0.45, 0.18, 1)' });
    lyricEntryAnimation = animation;
    animation.onfinish = () => {
        if (lyricEntryAnimation !== animation || !isLyricRevealTokenActive(token)) return;
        cancelLyricEntry();
        // 播放在入场期间继续推进，最终位置始终交给实时歌词索引。
        syncLyricPosition();
    };
}

// 在高频同步中避免并发测量
const syncingLayout = ref(false);
const currentSong = computed(() => {
    const list = Array.isArray(songList.value) ? songList.value : [];
    const index = Number.isInteger(currentIndex.value) ? currentIndex.value : -1;

    return index >= 0 && index < list.length ? list[index] : null;
});

// —— 每首歌自适应的演唱时长估计模型 ——
// 以该首歌中“非间奏”的行间间隔，反推每个“文本单位”的平均时长（秒/单位），用于估计单行演唱结束点
const songSecPerUnit = ref(0.22); // 回退默认：每个文本单位约 0.22s

function textUnitCount(text) {
    if (!text || typeof text !== 'string') return 0;
    const trimmed = text.trim();
    if (!trimmed) return 0;
    // 汉字（含扩展、兼容区）
    const han = (trimmed.match(/[\u4E00-\u9FFF\u3400-\u4DBF\uF900-\uFAFF]/g) || []).length;
    // 日文平假名、片假名、片假名扩展、半角片假名
    const hira = (trimmed.match(/[\u3040-\u309F]/g) || []).length;
    const kata = (trimmed.match(/[\u30A0-\u30FF]/g) || []).length; // 含长音符“ー”
    const kataExt = (trimmed.match(/[\u31F0-\u31FF]/g) || []).length;
    const halfKata = (trimmed.match(/[\uFF66-\uFF9D]/g) || []).length;
    // 英文按词估计
    const words = trimmed.split(/\s+/).filter(Boolean).length;
    // 将英文词按 0.6 的权重折算为“单位”，避免对长单词过度计数
    // 假名与汉字都按 1.0 的单位权重计算，避免日文歌词被低估
    return han + hira + kata + kataExt + halfKata + words * 0.6;
}

function median(arr) {
    if (!arr.length) return NaN;
    const a = arr.slice().sort((x, y) => x - y);
    const mid = a.length >> 1;
    return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}

function recomputeSongTimingModel() {
    try {
        const arr = Array.isArray(lyricsObjArr.value) ? lyricsObjArr.value : [];
        if (!arr.length) return;
        const candidates = [];
        const thr = Number(lyricInterludeTime.value || 0) || 8; // 用户阈值或回退 8s
        const upper = Math.min(Math.max(thr - 1, 4.5), 10); // 认为 <= upper 的行间隔主要是演唱
        const lower = 0.8; // 过滤极短的间隔
        for (let i = 0; i < arr.length - 1; i++) {
            const cur = arr[i];
            const nextIdx = findNextContentIndex(i);
            if (nextIdx === -1) continue;
            const next = arr[nextIdx];
            if (!cur || !next) continue;
            const t0 = Number(cur.time);
            const t1 = Number(next.time);
            if (!Number.isFinite(t0) || !Number.isFinite(t1)) continue;
            const gap = t1 - t0;
            if (!(gap > lower && gap <= upper)) continue;
            const units = textUnitCount(String(cur.lyric || ''));
            if (!(units > 0)) continue;
            const spUnit = gap / units; // 秒/单位
            if (Number.isFinite(spUnit) && spUnit > 0.05 && spUnit < 0.8) candidates.push(spUnit);
        }
        if (candidates.length) {
            const med = median(candidates);
            // 夹在合理区间，避免异常值
            songSecPerUnit.value = Math.min(0.45, Math.max(0.08, med));
        } else {
            // 回退默认
            songSecPerUnit.value = 0.22;
        }
    } catch (_) {
        // 回退默认
        songSecPerUnit.value = 0.22;
    }
}

const waitForNextFrame = () =>
    new Promise(resolve => {
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => resolve());
        } else {
            setTimeout(resolve, 16);
        }
    });

const waitForLayoutCommit = async () => {
    await nextTick();
    await waitForNextFrame();
};

const sleep = timeout =>
    new Promise(resolve => {
        setTimeout(resolve, timeout);
    });

const withTimeout = async (promise, timeoutMs) => {
    await Promise.race([Promise.resolve(promise).catch(() => {}), sleep(timeoutMs)]);
};

function getLyricLineElements() {
    if (lyricScroll.value && typeof lyricScroll.value.getElementsByClassName === 'function') {
        return lyricScroll.value.getElementsByClassName('lyric-line');
    }
    if (typeof document !== 'undefined') {
        return document.getElementsByClassName('lyric-line');
    }
    return [];
}

function createLyricRevealToken() {
    cancelLyricEntry();
    lyricRevealToken += 1;
    return lyricRevealToken;
}

function isLyricRevealTokenActive(token) {
    return lyricRevealToken === token;
}

function invalidateLyricReveal() {
    cancelLyricEntry();
    lyricRevealToken += 1;
    lyricAreaReady.value = false;
    lyricRevealAnimating.value = false;
    suppressLyricFlash.value = true;
}

async function waitForLyricFonts(token) {
    if (typeof document === 'undefined' || !isLyricRevealTokenActive(token)) return;
    const fontSet = document.fonts;
    if (!fontSet) return;
    if (fontSet.status === 'loaded') return;

    const lyricFontSize = Math.max(
        Number(lyricSize.value || 0) || 20,
        Number(tlyricSize.value || 0) || 14,
        Number(rlyricSize.value || 0) || 12
    );

    try {
        if (typeof fontSet.load === 'function') {
            await withTimeout(
                Promise.allSettled([
                    fontSet.load(`700 ${lyricFontSize}px SourceHanSansCN-Bold`, '歌词 Lyric'),
                    fontSet.load('700 10px Bender-Bold', 'MUSIC INTERLUDE THE REMAINING TIME'),
                ]),
                LYRIC_FONT_READY_TIMEOUT_MS
            );
            return;
        }

        if (typeof fontSet.ready?.then === 'function') {
            await withTimeout(fontSet.ready, LYRIC_FONT_READY_TIMEOUT_MS);
        }
    } catch (_) {
        // ignore and continue with best-effort layout
    }
}

// 是否存在歌词列表与有效原文内容
const hasLyricsList = computed(() => Array.isArray(lyricsObjArr.value) && lyricsObjArr.value.length > 0);
const hasAnyLyricContent = computed(() => {
    if (!Array.isArray(lyricsObjArr.value)) return false;
    return lyricsObjArr.value.some(item => !!(item && item.lyric && String(item.lyric).trim()))
});
const isLyricDataPending = computed(() => lyricsObjArr.value === null);
const showLyricNoData = computed(() => {
    if (lyricType.value.indexOf('original') == -1) return true;
    if (isLyricDataPending.value) return false;
    return !hasLyricsList.value || !hasAnyLyricContent.value;
});
const showLyricArea = computed(() => {
    return !!(hasLyricsList.value && hasAnyLyricContent.value && lyricShow.value && lyricType.value.indexOf('original') != -1);
});
const audioInfo = computed(() => formatAudioInfo(
    currentSong.value?.type === 'local' ? currentSong.value.format : currentSong.value?.level || {}
));
const showLyricPlaceholder = ref(showLyricNoData.value);

// 原文重新显示时保留占位，等歌词完成测量后再交叉淡化，避免中间出现空白帧
watch(
    showLyricNoData,
    visible => {
        if (visible || !showLyricArea.value) showLyricPlaceholder.value = visible;
    },
    { flush: 'sync' }
);

// 缓存歌词行高度与前缀和，避免多轮测量和滚动中频繁触发 DOM 重排（Layout Thrashing）
let cachedLineHeights = null;
let cachedPrefixSums = null;
let cachedTotalHeight = 0;
let isLayoutDirty = true;

function invalidateLayoutCache() {
    isLayoutDirty = true;
}

function updateMeasuredHeights() {
    const lines = lyricEle.value;
    if (!lines || !lines.length) {
        cachedLineHeights = null;
        cachedPrefixSums = null;
        cachedTotalHeight = 0;
        isLayoutDirty = false;
        return;
    }

    const count = lines.length;
    const heights = new Float32Array(count);
    const prefixSums = new Float32Array(count);
    const fallbackSize = size || 0;

    let runningTotal = 0;
    for (let i = 0; i < count; i++) {
        const el = lines[i];
        const h = el ? (el.offsetParent !== null ? el.clientHeight + 10 : 0) : fallbackSize;
        heights[i] = h;
        runningTotal += h;
        prefixSums[i] = runningTotal;
    }

    cachedLineHeights = heights;
    cachedPrefixSums = prefixSums;
    cachedTotalHeight = runningTotal;
    isLayoutDirty = false;
}

// 计算指定索引之前（含该索引）的累计高度，优先使用缓存的前缀和，回退为均匀估算
function computeCumulativeOffset(index) {
    if (!lyricEle.value || !lyricEle.value.length) {
        return (index + 1) * (size || 0);
    }
    if (isLayoutDirty || !cachedPrefixSums || cachedPrefixSums.length !== lyricEle.value.length) {
        updateMeasuredHeights();
    }
    if (!cachedPrefixSums || index < 0) return 0;
    const safeIdx = Math.min(index, cachedPrefixSums.length - 1);
    return cachedPrefixSums[safeIdx];
}

// 计算整份歌词的总高度（用于边界与容器高度），优先缓存，回退估算
function computeTotalHeight() {
    if (!lyricEle.value || !lyricEle.value.length) return initMax || 0;
    if (isLayoutDirty || !cachedPrefixSums || cachedPrefixSums.length !== lyricEle.value.length) {
        updateMeasuredHeights();
    }
    return cachedTotalHeight || (initMax || 0);
}

function getInterludeHeightCompensation(index) {
    if (!Number.isInteger(index) || index < 0) return 0
    if (interludeIndex.value !== index) return 0
    if (!lyricEle.value || !lyricEle.value[index]) return 0
    const interludeEl = lyricEle.value[index].querySelector('.music-interlude')
    if (!interludeEl) return 0
    return interludeEl.clientHeight || 0
}

function getMeasuredLyricMetrics(index) {
    const compensation = getInterludeHeightCompensation(index)
    const offset = Math.max(0, computeCumulativeOffset(index) - compensation)
    const total = Math.max(0, computeTotalHeight() - compensation)
    return { offset, total }
}

const clearLycAnimation = flag => {
    if (flag) isLyricDelay.value = false;
    for (let i = 0; i < lyricEle.value.length; i++) {
        lyricEle.value[i].style.transitionDelay = 0 + 's';
        // 当启用歌词模糊时，移除内联 filter 以便使用样式表控制
        if (lyricBlur.value) lyricEle.value[i].firstChild.style.removeProperty('filter');
    }
    if (flag) {
        const forbidDelayTimer = setTimeout(() => {
            isLyricDelay.value = true;
            clearTimeout(forbidDelayTimer);
        }, 500);
    }
};

const setMaxHeight = change => {
    if (!lyricsObjArr.value) return;

    // 判断本首歌实际是否存在翻译/音译，避免没有对应内容时仍按照勾选项计算高度
    const hasAnyTrans = Array.isArray(lyricsObjArr.value) && lyricsObjArr.value.some(item => !!(item.tlyric && item.tlyric.trim()))
    const hasAnyRoma = Array.isArray(lyricsObjArr.value) && lyricsObjArr.value.some(item => !!(item.rlyric && item.rlyric.trim()))

    const showOriginal = lyricType.value.indexOf('noOriginal') == -1 && lyricType.value.indexOf('original') != -1
    const showTrans = (lyricType.value.indexOf('noTrans') == -1 && lyricType.value.indexOf('trans') != -1) && hasAnyTrans
    const showRoma = (lyricType.value.indexOf('noRoma') == -1 && lyricType.value.indexOf('roma') != -1) && hasAnyRoma

    size = (
        parseInt(showOriginal ? lyricSize.value : 0) +
        parseInt(showTrans ? tlyricSize.value : 0) +
        parseInt(showRoma ? rlyricSize.value : 0)
    ) * 1.5 + 30;
    initMax = lyricsObjArr.value.length * size;
    heightVal.value = initMax;
    initOffset = -(initMax - 260);
    // 使用DOM实际高度计算偏移，回退到均匀估算
    let { offset, total } = getMeasuredLyricMetrics(lycCurrentIndex.value)
    if (change) {
        // 同步容器总高度并重算基础偏移
        initMax = total || initMax
        initOffset = -(initMax - 260)
        lineOffset.value = initOffset - offset
        minHeightVal.value = offset
        maxHeightVal.value = initMax + offset
    } else {
        initMax = total || initMax
        initOffset = -(initMax - 260)
        maxHeightVal.value = initMax
    }
    if (lyricScrollArea.value) lyricScrollArea.value.style.height = initMax + 'Px';
    return { offset, total };
};

const setDefaultStyle = async token => {
    clearLyricAutoResumeTimer();
    isLyricActive.value = true;
    lyricAreaReady.value = false;
    lycCurrentIndex.value = syncLyricIndexForSeek(getSafeSeek());
    interludeAnimation.value = false;
    await nextTick();
    if (!isLyricRevealTokenActive(token)) return;
    lyricEle.value = getLyricLineElements();
    invalidateLayoutCache();
    // 复用本轮读出的布局数据，避免写入容器高度后立即再读 DOM 触发重排。
    const metrics = setMaxHeight(true);
    syncLyricPosition(metrics);
};

function captureLyricLayoutSignature() {
    const lines = lyricEle.value;
    const activeIndex =
        Number.isInteger(lycCurrentIndex.value) && lycCurrentIndex.value >= 0 && lines?.[lycCurrentIndex.value]?.offsetParent !== null
            ? lycCurrentIndex.value
            : 0;
    const activeLine = lines?.[activeIndex] || null;

    return {
        areaWidth: Math.round(lyricScroll.value?.clientWidth || 0),
        // 读取列表自身高度即可发现字体/换行变化，无须每帧遍历所有歌词行。
        totalHeight: Math.round(lyricLines.value?.offsetHeight || 0),
        activeHeight: Math.round(activeLine?.clientHeight || 0),
        activeWidth: Math.round(activeLine?.clientWidth || 0),
    };
}

function isSameLyricLayoutSignature(prev, next) {
    if (!prev || !next) return false;
    return (
        prev.areaWidth === next.areaWidth &&
        prev.totalHeight === next.totalHeight &&
        prev.activeHeight === next.activeHeight &&
        prev.activeWidth === next.activeWidth
    );
}

// 歌词数据变化只更新缓存与时长模型；入场准备由下方的统一监听调度。
watch(
    () => lyricsObjArr.value,
    newLyrics => {
        invalidateLayoutCache();
        if (newLyrics && newLyrics.length > 0) {
            // 重新根据本首歌的行间隔校准演唱速率
            recomputeSongTimingModel();
            return;
        }

        invalidateLyricReveal();
    }
);

// 根据显示配置（翻译/原文/音译、字号）动态调整高度与位置
const applyLyricLayout = async ({ waitForPaint = false, token } = {}) => {
    if (!lyricsObjArr.value || !lyricsObjArr.value.length) return;
    if (syncingLayout.value) return;
    syncingLayout.value = true;
    try {
        await waitForLayoutCommit();
        if (token !== undefined && !isLyricRevealTokenActive(token)) return;
        const syncedIndex = syncLyricIndexForSeek(getSafeSeek());
        lycCurrentIndex.value = syncedIndex;
        await nextTick();
        if (token !== undefined && !isLyricRevealTokenActive(token)) return;
        lyricEle.value = getLyricLineElements();
        invalidateLayoutCache();
        const metrics = setMaxHeight(true);
        syncLyricPosition(metrics);
        if (waitForPaint) {
            await waitForLayoutCommit();
        }
    } finally {
        syncingLayout.value = false;
    }
};

const recalcLyricLayout = async () => {
    cancelLyricEntry();
    invalidateLayoutCache();
    await applyLyricLayout();
};

const waitForStableLyricLayout = async token => {
    let previousSignature = captureLyricLayoutSignature();
    let stableSamples = 0;
    const sampleTarget = typeof document !== 'undefined' && document.fonts?.status === 'loaded'
        ? 1
        : LYRIC_LAYOUT_STABLE_SAMPLE_TARGET;

    for (let attempt = 0; attempt < LYRIC_LAYOUT_STABLE_MAX_ATTEMPTS; attempt++) {
        if (!isLyricRevealTokenActive(token) || !showLyricArea.value) return false;
        await waitForLayoutCommit();
        if (!isLyricRevealTokenActive(token) || !showLyricArea.value) return false;

        lyricEle.value = getLyricLineElements();
        const signature = captureLyricLayoutSignature();
        if (isSameLyricLayoutSignature(previousSignature, signature)) {
            stableSamples += 1;
            if (signature.areaWidth > 0 && stableSamples >= sampleTarget) return true;
        } else {
            stableSamples = 0;
            await applyLyricLayout({ waitForPaint: true, token });
        }
        previousSignature = signature;
    }

    return true;
};

const prepareLyricReveal = async () => {
    if (!lyricAreaVisible.value) return;

    const token = createLyricRevealToken();
    suppressLyricFlash.value = true;
    lyricAreaReady.value = false;
    lyricRevealAnimating.value = false;

    await nextTick();
    if (!isLyricRevealTokenActive(token) || !showLyricArea.value) return;

    await waitForLyricFonts(token);
    if (!isLyricRevealTokenActive(token) || !showLyricArea.value) return;

    await setDefaultStyle(token);
    if (!isLyricRevealTokenActive(token) || !showLyricArea.value) return;

    await waitForStableLyricLayout(token);
    if (!isLyricRevealTokenActive(token) || !showLyricArea.value) return;

    lastObservedWidth = lyricScroll.value?.clientWidth || 0;
    lyricAreaReady.value = true;
    suppressLyricFlash.value = false;
    showLyricPlaceholder.value = false;
    await nextTick();
    if (isLyricRevealTokenActive(token)) startLyricEntry(token);
};

// —— 间奏等待动画——
function clearInterludeTimers() {
    try { if (interludeInTimer) clearTimeout(interludeInTimer) } catch (_) {}
    try { if (interludeOutTimer) clearTimeout(interludeOutTimer) } catch (_) {}
    try { if (interludeDeferStartTimer) clearTimeout(interludeDeferStartTimer) } catch (_) {}
    interludeInTimer = null;
    interludeOutTimer = null;
    interludeDeferStartTimer = null;
}

function getSafeSeek() {
    try {
        if (currentMusic.value && typeof currentMusic.value.seek === 'function') {
            const s = currentMusic.value.seek();
            if (typeof s === 'number' && !Number.isNaN(s)) return s;
        }
    } catch (_) {}
    return typeof progress.value === 'number' ? progress.value : 0;
}

// 辅助：查找“下一句有正文内容的歌词”的索引（忽略仅用于时长占位、正文为空的行）
function findNextContentIndex(fromIdx) {
    if (!lyricsObjArr.value || !Array.isArray(lyricsObjArr.value)) return -1;
    for (let i = fromIdx + 1; i < lyricsObjArr.value.length; i++) {
        const it = lyricsObjArr.value[i];
        if (it && typeof it.lyric === 'string' && it.lyric.trim()) return i;
    }
    return -1;
}

// 启发式：估算一行歌词的大致演唱时长（秒）
// 中文字符约 0.25s/字，英文按单词 0.18s/词，基础时长 0.8s，夹在 [1.0s, 6.0s]
function estimateLineDurationSec(text) {
    const units = textUnitCount(text);
    const basePad = 0.5; // 最小基底，避免过短
    const est = basePad + (units > 0 ? units * songSecPerUnit.value : 0);
    return Math.min(7.0, Math.max(0.8, est));
}

// 计算“上一句预计结束时间”：行起始 + 估算时长，但不超过下一行起始
function estimateLineEndTimeSec(index, nextIndex) {
    const cur = lyricsObjArr.value?.[index];
    const nxt = lyricsObjArr.value?.[nextIndex];
    if (!cur || typeof cur.time !== 'number') return NaN;
    const lineStart = Number(cur.time);
    const nextStart = (nxt && typeof nxt.time === 'number') ? Number(nxt.time) : Infinity;
    const estDur = estimateLineDurationSec(String(cur.lyric || ''));
    const estEnd = lineStart + estDur;
    return Math.min(estEnd, nextStart);
}

// 当当前歌词行号变化时，根据阈值决定是否展示/收起间奏
function handleInterludeOnIndexChange(newIdx) {
    if (!lyricsObjArr.value || !Array.isArray(lyricsObjArr.value)) return;
    if (typeof newIdx !== 'number') return;
    if (newIdx < 0) {
        interludeAnimation.value = false;
        clearInterludeTimers();
        interludeIndex.value = null;
        interludeRemainingTime.value = null;
        return;
    }

    // 只对“有下一句正文”的情况启用间奏，否则视为“没有下一句歌词”不展示
    const nextIdx = findNextContentIndex(newIdx);
    if (nextIdx === -1) {
        interludeAnimation.value = false;
        clearInterludeTimers();
        interludeIndex.value = null;
        interludeRemainingTime.value = null;
        return;
    }

    const currentSeek = getSafeSeek();
    const nextLineTime = Number(lyricsObjArr.value[nextIdx]?.time ?? NaN);
    if (!Number.isFinite(nextLineTime)) return;

    const threshold = Number(lyricInterludeTime.value || 0);
    const rate = Math.max(0.5, Math.min(2, Number(playerStore.playbackRate) || 1));

    // 先清理任何既有定时器
    clearInterludeTimers();

    // 启发式：以“上一句预计结束时间”为起点计算纯间奏
    const estEnd = estimateLineEndTimeSec(newIdx, nextIdx);
    if (!Number.isFinite(estEnd)) return;
    const pureGap = nextLineTime - estEnd; // 仅“上一句结束”到“下一句开始”的空档

    if (pureGap >= threshold) {
        interludeIndex.value = newIdx;
        interludeAnimation.value = false;
        const delayMs = Math.max(0, Math.round(((estEnd - currentSeek) / rate) * 1000));
        interludeDeferStartTimer = setTimeout(() => {
            if (lycCurrentIndex.value !== newIdx) return;
            interludeAnimation.value = true;
            interludeDeferStartTimer = null;
        }, delayMs);
    } else {
        // 不满足阈值：确保不展示
        interludeAnimation.value = false;
        interludeFastClose.value = true;
        interludeOutTimer = setTimeout(() => {
            interludeIndex.value = null;
            interludeFastClose.value = false;
            interludeOutTimer = null;
        }, 900);
        interludeRemainingTime.value = null;
    }
}

// 在进度变化时，仅更新倒计时与“<1s 收起”的判断（不做阈值判断，避免提前收起）
function handleInterludeOnProgress() {
    if (!lyricsObjArr.value || !Array.isArray(lyricsObjArr.value)) return;
    if (!playing.value || !lyricShow.value) return;
    const idx = typeof lycCurrentIndex.value === 'number' ? lycCurrentIndex.value : -1;
    if (idx < 0) return;

    // 若没有下一句“有正文内容”的歌词，则不展示/继续间奏
    const nextIdx = findNextContentIndex(idx);
    if (nextIdx === -1) {
        interludeAnimation.value = false;
        clearInterludeTimers();
        interludeIndex.value = null;
        interludeRemainingTime.value = null;
        return;
    }

    const currentSeek = getSafeSeek();
    const nextLineTime = Number(lyricsObjArr.value[nextIdx]?.time ?? NaN);
    if (!Number.isFinite(nextLineTime)) return;
    const estEnd = estimateLineEndTimeSec(idx, nextIdx);
    if (!Number.isFinite(estEnd)) return;

    // 若尚未到“上一句预计结束”时刻，则不应显示动画
    if (currentSeek < estEnd) {
        interludeAnimation.value = false;
        interludeRemainingTime.value = null;
        return;
    }

    const gap = nextLineTime - currentSeek; // 距离下一句开始的剩余秒
    const pureGapRemaining = nextLineTime - Math.max(currentSeek, estEnd); // 仅剩余的纯间奏秒数
    const rate = Math.max(0.5, Math.min(2, Number(playerStore.playbackRate) || 1));
    if (gap / rate < 1) {
        interludeAnimation.value = false;
        clearInterludeTimers();
        interludeOutTimer = setTimeout(() => {
            interludeIndex.value = null;
            interludeOutTimer = null;
        }, 900);
        interludeRemainingTime.value = null;
    } else {
        interludeRemainingTime.value = Math.max(0, Math.trunc(pureGapRemaining / rate - 1));
    }
}

// Resize 触发同步：容器尺寸改变后重新测量与同步
let lyricResizeObserver = null;
let resizeRaf = 0;
let lastObservedWidth = 0;
const scheduleLayout = () => {
    // 揭示动画准备中时不被微小抖动干扰
    if (suppressLyricFlash.value) return;
    const curWidth = lyricScroll.value?.clientWidth || 0;
    if (lastObservedWidth && Math.abs(curWidth - lastObservedWidth) < 2) return;
    lastObservedWidth = curWidth;
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(async () => {
        resizeRaf = 0;
        cancelLyricEntry();
        invalidateLayoutCache();
        await applyLyricLayout();
    });
};

// 仅在类型变化时做常规重算（显示/隐藏由可见性观察处理）
watch(
    lyricType,
    async () => {
        invalidateLayoutCache();
        await recalcLyricLayout();
    },
    { deep: true, flush: 'post' }
);

// 当“间奏阈值”调整时，重新校准本歌演唱速率模型
watch(
    () => lyricInterludeTime.value,
    () => {
        recomputeSongTimingModel();
    }
);

// 首页的播放器由 v-show 隐藏，不能把零尺寸布局当作已经准备完成。
const lyricAreaVisible = computed(() => {
    return showLyricArea.value && !widgetState.value && props.panelVisible;
});

const furiganaEnabled = computed(() => props.allowFurigana && lyricFurigana.value);
const furiganaLines = useLyricFurigana(lyricsObjArr, furiganaEnabled, lyricAreaVisible);
const furiganaFontSize = computed(() => furiganaLines.value ? `${furiganaSize.value}px` : null);
watch([furiganaLines, furiganaFontSize], () => {
    invalidateLayoutCache();
    if (lyricAreaVisible.value && lyricAreaReady.value && isLyricActive.value) {
        void applyLyricLayout();
    }
}, { flush: 'post' });

// 当区域从隐藏 -> 显示时，统一走准备流程；隐藏时立即取消旧的 reveal 任务
watch(
    [lyricAreaVisible, lyricsObjArr],
    async ([visible]) => {
        if (visible) {
            await prepareLyricReveal();
            return;
        }

        invalidateLyricReveal();
    },
    { flush: 'post' }
);

watch([lyricSize, tlyricSize, rlyricSize], recalcLyricLayout, { flush: 'post' });

// 增强版的当前歌词索引监听（统一复用 syncLyricPosition，避免重复逻辑导致状态不一致）
const { currentLyricIndex } = storeToRefs(playerStore);
watch(
    currentLyricIndex,
    async (newIndex) => {
        // 若上一行存在已展开的间奏，为防止其收起过渡影响高度测量，启用快速折叠
        if (interludeIndex.value != null && interludeIndex.value !== newIndex) {
            interludeFastClose.value = true;
        }
        lycCurrentIndex.value = newIndex;
        // 等待DOM稳定后，手动滚动暂停期间只更新高亮，不抢回滚动位置
        await nextTick();
        if (isLyricActive.value) {
            syncLyricPosition();
        }
        // 短暂延时后恢复正常过渡（供后续可能的间奏展开使用）
        if (interludeFastClose.value) {
            setTimeout(() => { interludeFastClose.value = false; }, 120);
        }
        // 仅在索引变化时做阈值判断，是否展示/收起间奏
        handleInterludeOnIndexChange(newIndex);
    },
    { immediate: true, flush: 'post' }
); // 添加 immediate 选项确保立即执行

function clearLyricAutoResumeTimer() {
    if (!pauseActiveTimer.value) return;
    clearTimeout(pauseActiveTimer.value);
    pauseActiveTimer.value = null;
}

const changeProgressLyc = async (time, index) => {
    cancelLyricEntry();
    clearLyricAutoResumeTimer();
    isLyricActive.value = true;
    if (lyricScrollArea.value) {
        lyricScrollArea.value.style.height = initMax + 'Px';
    }
    lycCurrentIndex.value = index;
    playerStore.currentLyricIndex = index;

    if (!playing.value) {
        const { offset, total } = getMeasuredLyricMetrics(lycCurrentIndex.value)
        initMax = total || initMax
        initOffset = -(initMax - 260)
        lineOffset.value = initOffset - offset
        minHeightVal.value = offset
        maxHeightVal.value = initMax + offset
    }
    progress.value = time;
    changeProgress(time);
    await nextTick();
    syncLyricPosition();
};

// 同步当前歌词位置的函数
const syncLyricPosition = (measuredMetrics) => {
    if (lycCurrentIndex.value !== null && lycCurrentIndex.value >= 0 && lyricEle.value && lyricEle.value[lycCurrentIndex.value]) {
        const { offset, total } = measuredMetrics || getMeasuredLyricMetrics(lycCurrentIndex.value)
        initMax = total || initMax
        initOffset = -(initMax - 260)
        lineOffset.value = initOffset - offset
        minHeightVal.value = offset
        maxHeightVal.value = initMax + offset
        // 确保歌词容器高度正确
        if (lyricScrollArea.value) {
            lyricScrollArea.value.style.height = initMax + 'Px';
            heightVal.value = initMax;
        }
        // 重置为激活状态
        isLyricActive.value = true;
    }
};

// 检测大幅进度跳转（拖动进度条）时立即恢复歌词同步
watch(
    () => progress.value,
    (newVal, oldVal) => {
        // 仅更新倒计时与 <1s 收起，不做阈值判断
        handleInterludeOnProgress();
        if (typeof oldVal !== 'number') return;
        if (Math.abs(newVal - oldVal) <= 1.2) return;

        cancelLyricEntry();
        clearLyricAutoResumeTimer();
        isLyricActive.value = true;
        syncLyricPosition();
    }
);

const handleLyricWheel = e => {
    if (!lyricScrollArea.value) return;
    const wheelDeltaY = typeof e.wheelDeltaY === 'number' ? e.wheelDeltaY : -Number(e.deltaY || 0);
    if (!Number.isFinite(wheelDeltaY) || wheelDeltaY === 0) return;

    cancelLyricEntry();
    isLyricActive.value = false;
    heightVal.value += wheelDeltaY < 0 ? wheelDeltaY + 76 : wheelDeltaY - 76;

    if (heightVal.value < minHeightVal.value) heightVal.value = minHeightVal.value;
    if (heightVal.value > maxHeightVal.value) heightVal.value = maxHeightVal.value;

    lyricScrollArea.value.style.height = heightVal.value + 'Px';

    clearLyricAutoResumeTimer();
    pauseActiveTimer.value = setTimeout(() => {
        pauseActiveTimer.value = null;
        isLyricActive.value = true;
        syncLyricPosition();
    }, LYRIC_MANUAL_SCROLL_RESUME_MS);
};

onMounted(() => {
    lyricScroll.value.addEventListener('wheel', handleLyricWheel);

    if (showLyricArea.value) {
        void prepareLyricReveal();
    }

    // 监听容器尺寸变化，变化后重新同步（例如窗口尺寸变化、父容器变化、字体替换等）
    if (typeof ResizeObserver !== 'undefined') {
        lyricResizeObserver = new ResizeObserver(() => scheduleLayout());
        if (lyricScroll.value) lyricResizeObserver.observe(lyricScroll.value);
    } else {
        window.addEventListener('resize', scheduleLayout);
    }
});

onUnmounted(() => {
    invalidateLyricReveal();
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    clearInterludeTimers();
    clearLyricAutoResumeTimer();
    if (interludeProgressInterval) { clearInterval(interludeProgressInterval); interludeProgressInterval = null; }
    if (lyricScroll.value) lyricScroll.value.removeEventListener('wheel', handleLyricWheel);
    if (lyricResizeObserver) {
        lyricResizeObserver.disconnect();
        lyricResizeObserver = null;
    } else {
        window.removeEventListener('resize', scheduleLayout);
    }
});

// 启动/停止 200ms 的进度轮询
watch([playing, lyricShow], ([p, show]) => {
    if (p && show) {
        if (!interludeProgressInterval) {
            interludeProgressInterval = setInterval(() => {
                handleInterludeOnProgress();
            }, 200);
        }
    } else {
        if (interludeProgressInterval) {
            clearInterval(interludeProgressInterval);
            interludeProgressInterval = null;
        }
    }
});
if (import.meta.env.VITE_ANIMATION_DIAGNOSTICS === '1' && window.windowApi?.animationDiagnosticsEnabled) watch([lyricAreaReady, suppressLyricFlash, lyricRevealAnimating], () => {
    recordPlayerAnimationState('lyric', { ready: lyricAreaReady.value, suppressed: suppressLyricFlash.value,
        animating: lyricRevealAnimating.value, widget: widgetState.value, lines: lyricsObjArr.value?.length ?? null });
}, { flush: 'sync' });
</script>

<template>
    <div class="lyric-container" :class="{ 'blur-enabled': lyricBlur }">
        <Transition name="lyric-content">
            <div
                v-show="showLyricArea"
                class="lyric-area"
                :class="{
                    'no-flash': suppressLyricFlash || !lyricAreaReady,
                    'reveal-active': lyricAreaReady,
                    'reveal-animating': lyricRevealAnimating,
                }"
                ref="lyricScroll"
            >
                <div class="lyric-entry-track" ref="lyricEntryTrack">
                <div class="lyric-scroll-area" ref="lyricScrollArea"></div>
                <div class="lyric-lines" ref="lyricLines" :style="{ transform: `translate3d(0, ${lineOffset}px, 0)`, '--furigana-size': furiganaFontSize }">
                    <div class="lyric-line" v-for="(item, index) in lyricsObjArr" v-show="item.lyric" :key="index">
                        <div class="line" @click="changeProgressLyc(item.time, index)" :class="{ 'line-highlight': index == lycCurrentIndex, 'lyric-inactive': !isLyricActive || item.active }">
                            <span class="roma" :style="{ 'font-size': rlyricSize + 'px' }" v-if="item.rlyric && lyricType.indexOf('roma') != -1">{{ item.rlyric }}</span>
                            <span class="original" :style="{ 'font-size': lyricSize + 'px' }" v-if="lyricType.indexOf('original') != -1">
                                <template v-if="furiganaLines?.has(item.lyric)">
                                    <template v-for="(part, partIndex) in furiganaLines.get(item.lyric)" :key="partIndex">
                                        <ruby v-if="part.reading" lang="ja">{{ part.text }}<rt>{{ part.reading }}</rt></ruby><template v-else>{{ part.text }}</template>
                                    </template>
                                </template>
                                <template v-else>{{ item.lyric }}</template>
                            </span>
                            <span class="trans" :style="{ 'font-size': tlyricSize + 'px' }" v-if="item.tlyric && lyricType.indexOf('trans') != -1">{{ item.tlyric }}</span>
                            <div
                                class="hilight"
                                :class="{ 'hilight-active': index == lycCurrentIndex }"
                                :style="{ backgroundColor: videoIsPlaying ? 'var(--lyric-hilight-bg-dim)' : 'var(--lyric-hilight-bg)' }"
                            ></div>
                        </div>
                        <div v-if="lycCurrentIndex != -1 && interludeIndex == index" class="music-interlude" :class="{ 'music-interlude-in': interludeAnimation, 'music-interlude-fast-close': interludeFastClose }">
                            <div class="interlude-left">
                                <div class="diamond">
                                    <div class="diamond-inner"></div>
                                </div>
                            </div>
                            <div class="interlude-right">
                                <div class="triangle"></div>
                                <span class="remaining">THE REMAINING TIME: {{ interludeRemainingTime }}</span>
                                <div class="interlude-title">
                                    <span class="title">MUSIC INTERLUDE</span>
                                    <div class="title-style">
                                    <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="49" height="50" viewBox="0 0 49 50" fill="none">
                                        <defs><rect id="path_0" x="0" y="0" width="49" height="50" /></defs>
                                        <g opacity="1" transform="translate(0 0)  rotate(0 24.5 25)">
                                            <mask id="bg-mask-0" fill="white"><use xlink:href="#path_0" /></mask>
                                            <g mask="url(#bg-mask-0)">
                                                <path id="line" style="fill: #ffffff" transform="translate(46 0)  rotate(0 0.0005 50)" opacity="1" d="" />
                                                <path
                                                    id="line"
                                                    style="stroke: #ffffff; stroke-width: 1; stroke-opacity: 1; stroke-dasharray: 0 0"
                                                    transform="translate(46 0)  rotate(0 0.0005 50)"
                                                    d="M0,0L0,100 "
                                                />
                                                <path id="line" style="fill: #ffffff" transform="translate(27 0)  rotate(0 0.0005 50)" opacity="1" d="" />
                                                <path
                                                    id="line"
                                                    style="stroke: #ffffff; stroke-width: 1; stroke-opacity: 1; stroke-dasharray: 0 0"
                                                    transform="translate(27 0)  rotate(0 0.0005 50)"
                                                    d="M0,0L0,100 "
                                                />
                                                <path id="line" style="fill: #ffffff" transform="translate(48 0)  rotate(0 0.0005 50)" opacity="1" d="" />
                                                <path
                                                    id="line"
                                                    style="stroke: #ffffff; stroke-width: 1; stroke-opacity: 1; stroke-dasharray: 0 0"
                                                    transform="translate(48 0)  rotate(0 0.0005 50)"
                                                    d="M0,0L0,100 "
                                                />
                                                <path id="line" style="fill: #ffffff" transform="translate(19 0)  rotate(0 0.0005 50)" opacity="1" d="" />
                                                <path
                                                    id="line"
                                                    style="stroke: #ffffff; stroke-width: 2; stroke-opacity: 1; stroke-dasharray: 0 0"
                                                    transform="translate(19 0)  rotate(0 0.0005 50)"
                                                    d="M0,0L0,100 "
                                                />
                                                <path id="line" style="fill: #ffffff" transform="translate(34 0)  rotate(0 0.0005 50)" opacity="1" d="" />
                                                <path
                                                    id="line"
                                                    style="stroke: #ffffff; stroke-width: 1; stroke-opacity: 1; stroke-dasharray: 0 0"
                                                    transform="translate(34 0)  rotate(0 0.0005 50)"
                                                    d="M0,0L0,100 "
                                                />
                                                <path id="line" style="fill: #ffffff" transform="translate(16 0)  rotate(0 0.0005 50)" opacity="1" d="" />
                                                <path
                                                    id="line"
                                                    style="stroke: #ffffff; stroke-width: 1; stroke-opacity: 1; stroke-dasharray: 0 0"
                                                    transform="translate(16 0)  rotate(0 0.0005 50)"
                                                    d="M0,0L0,100 "
                                                />
                                                <path id="line" style="fill: #ffffff" transform="translate(43 0)  rotate(0 0.0005 50)" opacity="1" d="" />
                                                <path
                                                    id="line"
                                                    style="stroke: #ffffff; stroke-width: 1; stroke-opacity: 1; stroke-dasharray: 0 0"
                                                    transform="translate(43 0)  rotate(0 0.0005 50)"
                                                    d="M0,0L0,100 "
                                                />
                                                <path id="line" style="fill: #ffffff" transform="translate(43 0)  rotate(0 0.0005 50)" opacity="1" d="" />
                                                <path
                                                    id="line"
                                                    style="stroke: #ffffff; stroke-width: 1; stroke-opacity: 1; stroke-dasharray: 0 0"
                                                    transform="translate(43 0)  rotate(0 0.0005 50)"
                                                    d="M0,0L0,100 "
                                                />
                                                <path id="line" style="fill: #ffffff" transform="translate(23 0)  rotate(0 0.0005 50)" opacity="1" d="" />
                                                <path
                                                    id="line"
                                                    style="stroke: #ffffff; stroke-width: 2; stroke-opacity: 1; stroke-dasharray: 0 0"
                                                    transform="translate(23 0)  rotate(0 0.0005 50)"
                                                    d="M0,0L0,100 "
                                                />
                                                <path id="line" style="fill: #ffffff" transform="translate(12 0)  rotate(0 0.0005 50)" opacity="1" d="" />
                                                <path
                                                    id="line"
                                                    style="stroke: #ffffff; stroke-width: 2; stroke-opacity: 1; stroke-dasharray: 0 0"
                                                    transform="translate(12 0)  rotate(0 0.0005 50)"
                                                    d="M0,0L0,100 "
                                                />
                                                <path id="line" style="fill: #ffffff" transform="translate(5 0)  rotate(0 0.0005 50)" opacity="1" d="" />
                                                <path
                                                    id="line"
                                                    style="stroke: #ffffff; stroke-width: 1; stroke-opacity: 1; stroke-dasharray: 0 0"
                                                    transform="translate(5 0)  rotate(0 0.0005 50)"
                                                    d="M0,0L0,100 "
                                                />
                                                <path id="line" style="fill: #ffffff" transform="translate(8 0)  rotate(0 0.0005 50)" opacity="1" d="" />
                                                <path
                                                    id="line"
                                                    style="stroke: #ffffff; stroke-width: 2; stroke-opacity: 1; stroke-dasharray: 0 0"
                                                    transform="translate(8 0)  rotate(0 0.0005 50)"
                                                    d="M0,0L0,100 "
                                                />
                                                <path id="line" style="fill: #ffffff" transform="translate(30 0)  rotate(0 0.0005 50)" opacity="1" d="" />
                                                <path
                                                    id="line"
                                                    style="stroke: #ffffff; stroke-width: 2; stroke-opacity: 1; stroke-dasharray: 0 0"
                                                    transform="translate(30 0)  rotate(0 0.0005 50)"
                                                    d="M0,0L0,100 "
                                                />
                                                <path id="line" style="fill: #ffffff" transform="translate(1 0)  rotate(0 0.0005 50)" opacity="1" d="" />
                                                <path
                                                    id="line"
                                                    style="stroke: #ffffff; stroke-width: 3; stroke-opacity: 1; stroke-dasharray: 0 0"
                                                    transform="translate(1 0)  rotate(0 0.0005 50)"
                                                    d="M0,0L0,100 "
                                                />
                                                <path id="line" style="fill: #ffffff" transform="translate(40 0)  rotate(0 0.0005 50)" opacity="1" d="" />
                                                <path
                                                    id="line"
                                                    style="stroke: #ffffff; stroke-width: 3; stroke-opacity: 1; stroke-dasharray: 0 0"
                                                    transform="translate(40 0)  rotate(0 0.0005 50)"
                                                    d="M0,0L0,100 "
                                                />
                                            </g>
                                        </g>
                                    </svg>
                                    </div>
                                </div>
                                <div class="interlude-progress"></div>
                            </div>
                        </div>
                    </div>
                </div>
                </div>
            </div>
        </Transition>
        <Transition name="lyric-placeholder">
            <div v-show="showLyricPlaceholder" class="lyric-nodata" aria-hidden="true">
                <div class="line1"></div>
                <span class="tip">Lyric-Area</span>
                <div class="line2"></div>
            </div>
        </Transition>

        <div class="song-quality" v-if="currentSong">
            <img
                v-if="currentMusic && playerStore.loudnessNormalization && playerStore.loudnessNormalizationActive"
                class="loudness-badge"
                :src="loudnessBadge"
                alt="响度均衡生效中"
                v-delayed-tooltip="'响度均衡生效中'"
                draggable="false"
            />
            <span>
                采样率 {{ audioInfo.sampleRate }} / 位深 {{ audioInfo.bitDepth }} / 码率 {{ audioInfo.bitrate }} / {{ audioInfo.format }}
            </span>
        </div>
        <div class="border border1"></div>
        <div class="border border2"></div>
        <div class="border border3"></div>
        <div class="border border4"></div>
    </div>
</template>

<style scoped lang="scss">
.lyric-container {
    position: relative;
    display: flex;
    justify-content: center;
    align-items: center;
    z-index: 1;
    .lyric-area {
        position: absolute;
        inset: 1.5vh;
        overflow: hidden;
        transition: opacity 0.26s cubic-bezier(0.22, 1, 0.36, 1);
        contain: layout paint;
        transform: translateZ(0);
        &.reveal-animating .lyric-entry-track {
            will-change: transform;
        }
        &.no-flash {
            opacity: 0;
            pointer-events: none;
        }
        &.no-flash * {
            transition: none !important;
        }
        .lyric-scroll-area {
            width: 100%;
            transition: 0.3s;
        }
        .lyric-lines {
            width: 100%;
            transition: transform 0.58s cubic-bezier(0.4, 0, 0.12, 1);
            will-change: transform;
        }
        .lyric-line {
            margin-bottom: 10px;
            width: 100%;
            text-align: left;
            .line {
                padding: 10px min(130px, 16%) 10px min(25px, 5%);
                width: 100%;
                height: 100%;
                position: relative;
                overflow: hidden;
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                transition-property: transform, background-color, filter;
                transition-duration: 0.6s;
                transition-timing-function: cubic-bezier(0.3, 0, 0.12, 1);
                user-select: text;
                &:hover {
                    cursor: pointer;
                    background-color: rgba(0, 0, 0, 0.045);
                }
                &:active {
                    transform: scale(0.9);
                    filter: blur(0) !important;
                }
                .original,
                .trans,
                .roma {
                    font: 20px SourceHanSansCN-Bold;
                    font-weight: bold;
                    color: black;
                    text-align: left;
                    display: inline-block;
                    transition-property: transform, color, font-size;
                    transition-duration: 0.5s;
                    transition-timing-function: cubic-bezier(0.3, 0, 0.12, 1);
                }
                .original ruby {
                    ruby-position: over;
                    rt {
                        font-size: var(--furigana-size, 0.48em);
                        line-height: 1;
                        font-weight: normal;
                        user-select: none;
                    }
                }
                .hilight {
                    width: 100%;
                    height: 100%;
                    background-color: black;
                    position: absolute;
                    z-index: -1;
                    top: 0;
                    left: 0;
                    transform: translateX(-101%);
                    transition: transform 0.55s cubic-bezier(0.3, 0, 0.12, 1), background-color 0.55s cubic-bezier(0.3, 0, 0.12, 1);
                }
                .hilight-active {
                    transform: translateX(0);
                    transition: transform 0.62s cubic-bezier(0.3, 0, 0.12, 1), background-color 0.62s cubic-bezier(0.3, 0, 0.12, 1);
                }
            }
            .lyric-inactive {
                filter: blur(0) !important;
                span {
                    transform: scale(1.05);
                }
            }
            .line-highlight {
                transition-duration: 0.4s;
                .original,
                .trans,
                .roma {
                    transform-origin: left center;
                    transform: scale(1.15) translateX(26px);
                    color: white;
                    transition-duration: 0.4s;
                }
            }
            .music-interlude {
                padding-top: 0;
                padding-left: 25px;
                width: 240px;
                height: 0;
                opacity: 0;
                transform: scale(0);
                transition: 0.8s cubic-bezier(1, -0.49, 0.61, 0.36);
                display: flex;
                flex-direction: row;
                justify-content: center;
                align-items: center;
                position: relative;
                left: 0;
                &.music-interlude-fast-close{
                    transition: none !important;
                    height: 0 !important;
                    opacity: 0 !important;
                    transform: scale(0) !important;
                }
                .interlude-left {
                    .diamond {
                        width: 28px;
                        height: 28px;
                        border: 2px solid black;
                        transform: rotate(45deg);
                        animation: diamond-rotate 1.6s 0.6s cubic-bezier(0.3, 0, 0.12, 1) infinite;
                        position: relative;
                        @keyframes diamond-rotate {
                            0% {
                                transform: rotate(45deg);
                            }
                            50% {
                                transform: rotate(135deg);
                            }
                            100% {
                                transform: rotate(135deg);
                            }
                        }
                        .diamond-inner {
                            width: 85%;
                            height: 85%;
                            background-color: black;
                            position: absolute;
                            top: 50%;
                            left: 50%;
                            transform: translate(-50%, -50%);
                        }
                    }
                }
                .interlude-right {
                    margin-left: 15px;
                    width: 100%;
                    display: flex;
                    flex-direction: column;
                    overflow: hidden;
                    position: relative;
                    .triangle {
                        width: 0;
                        height: 0;
                        border-top: 6px solid black;
                        border-left: 6px solid transparent;
                        position: absolute;
                        top: 1px;
                        right: 0;
                    }
                    .remaining {
                        font: 8px SourceHanSansCN-Bold;
                        color: black;
                        white-space: nowrap;
                    }
                    .interlude-title {
                        padding: 0 4px;
                        width: 100%;
                        background-color: black;
                        display: flex;
                        flex-direction: row;
                        align-items: center;
                        justify-content: space-between;
                        white-space: nowrap;
                        .title {
                            font: 10px SourceHanSansCN-Bold;
                            color: white;
                        }
                        .title-style {
                            width: 15%;
                            height: 8px;
                            overflow: hidden;
                        }
                    }
                    .interlude-progress {
                        margin-top: 3px;
                        width: 100%;
                        height: 4px;
                        background-color: black;
                    }
                }
            }
            .music-interlude-in {
                padding-top: 10px;
                height: 80px;
                opacity: 1;
                transform: scale(1);
                transition: 0.8s cubic-bezier(0.3, 0, 0.12, 1);
            }
        }
    }

    /* 开启歌词模糊后的样式：默认行模糊，当前高亮行清晰 */
    &.blur-enabled {
        .lyric-line {
            .line {
                filter: blur(2px) !important;
                transition: filter 0.25s ease;
            }
            .line.line-highlight {
                filter: none !important;
            }
        }
    }
    .lyric-area-hidden {
        transition: 0.2s cubic-bezier(0.3, 0, 0.12, 1);
        transform: scale(0.85);
        opacity: 0;
    }
    .lyric-nodata {
        position: absolute;
        inset: 0;
        display: flex;
        flex-direction: row;
        justify-content: center;
        align-items: center;
        pointer-events: none;
        .line1,
        .line2 {
            width: 0;
            height: 0;
            position: absolute;
            background: linear-gradient(to bottom right, rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 0) calc(50% - 0.5px), rgba(0, 0, 0, 0.8) 50%, rgba(0, 0, 0, 0) calc(50% + 0.5px), rgba(0, 0, 0, 0) 100%);
            animation: nodata-open1 0.8s 0.5s cubic-bezier(0.32, 0.81, 0.56, 0.98) forwards;
            @keyframes nodata-open1 {
                0% {
                    width: 0;
                    height: 0;
                }
                100% {
                    width: 38%;
                    height: 38%;
                }
            }
        }
        .tip {
            font: 16px Bender-Bold;
            color: black;
            white-space: nowrap;
            opacity: 0;
            animation: nodata-open2 0.1s 1.3s forwards;
            @keyframes nodata-open2 {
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
        }
        .line1 {
            left: 4%;
            bottom: 4%;
        }
        .line2 {
            top: 4%;
            right: 4%;
        }
    }
    .song-quality {
        display: flex;
        align-items: center;
        gap: 0.5em;
        white-space: nowrap;
        max-width: calc(100% - 3vh);
        font: max(11px, 1.5vh)/1 Bender-Bold, SourceHanSansCN-Bold, sans-serif;
        color: black;
        position: absolute;
        bottom: 0;
        right: 1.5vh;
        transform: translateY(50%);
        .loudness-badge {
            height: 1.35em;
            width: auto;
            aspect-ratio: 1823 / 443;
            object-fit: contain;
            display: block;
        }
        span {
            display: inline-block;
            line-height: 1;
            overflow: hidden;
            text-overflow: ellipsis;
        }
    }

    $boderPosition: -0.75 + vh;
    .border {
        width: 1.5vh;
        height: 1.5vh;
        border: 1px solid black;
        position: absolute;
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
        &::after {
            content: '';
            width: 0.5vh;
            height: 0.5vh;
            background-color: black;
            position: absolute;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
        }
    }
    .border4 {
        bottom: $boderPosition;
        left: $boderPosition;
    }
}
.lyric-content-enter-active,
.lyric-placeholder-enter-active {
    transition: opacity 0.26s cubic-bezier(0.22, 1, 0.36, 1) !important;
}
.lyric-content-leave-active {
    transition: opacity 0.16s cubic-bezier(0.4, 0, 1, 1) !important;
}
.lyric-container .lyric-placeholder-leave-active {
    animation: lyric-placeholder-exit 0.24s cubic-bezier(0.4, 0, 1, 1) both;
    .tip {
        animation: lyric-placeholder-tip-exit 0.16s steps(3, end) both;
    }
    .line1 {
        transform-origin: left bottom;
        animation: lyric-placeholder-line1-exit 0.24s cubic-bezier(0.4, 0, 1, 1) both;
    }
    .line2 {
        transform-origin: right top;
        animation: lyric-placeholder-line2-exit 0.24s cubic-bezier(0.4, 0, 1, 1) both;
    }
}
.lyric-content-enter-from,
.lyric-content-leave-to,
.lyric-placeholder-enter-from {
    opacity: 0;
}

@keyframes lyric-placeholder-exit {
    0%,
    60% {
        opacity: 1;
    }
    100% {
        opacity: 0;
    }
}

@keyframes lyric-placeholder-tip-exit {
    0% {
        opacity: 1;
        transform: translate3d(0, 0, 0);
    }
    34% {
        opacity: 0;
    }
    67% {
        opacity: 0.8;
    }
    100% {
        opacity: 0;
        transform: translate3d(-8px, 0, 0);
    }
}

@keyframes lyric-placeholder-line1-exit {
    from {
        opacity: 1;
        transform: translate3d(0, 0, 0) scale(1);
    }
    to {
        opacity: 0;
        transform: translate3d(12px, -12px, 0) scale(0.35);
    }
}

@keyframes lyric-placeholder-line2-exit {
    from {
        opacity: 1;
        transform: translate3d(0, 0, 0) scale(1);
    }
    to {
        opacity: 0;
        transform: translate3d(-12px, 12px, 0) scale(0.35);
    }
}

@media (prefers-reduced-motion: reduce) {
    .lyric-area,
    .lyric-area.reveal-animating,
    .lyric-lines,
    .lyric-content-enter-active,
    .lyric-content-leave-active,
    .lyric-placeholder-enter-active,
    .lyric-placeholder-leave-active,
    .lyric-placeholder-leave-active .tip,
    .lyric-placeholder-leave-active .line1,
    .lyric-placeholder-leave-active .line2 {
        animation: none !important;
        transition-duration: 0.01ms !important;
    }
    .lyric-container .lyric-area.reveal-animating {
        will-change: auto;
        clip-path: none;
        transform: none;
    }
    .lyric-container .lyric-area .lyric-entry-track {
        will-change: auto;
    }
}
</style>
