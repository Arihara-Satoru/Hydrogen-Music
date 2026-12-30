<script setup>
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, watch } from 'vue';
import { useMediaQuery } from '@vueuse/core';
import Home from './views/Home.vue';
import Title from './components/Title.vue';
import SearchInput from './components/SearchInput.vue';
import AudioVisualizer from './components/AudioVisualizer.vue';
import WindowControl from './components/WindowControl.vue';
import MusicWidget from './components/MusicWidget.vue';
import { destroyDesktopLyric, initDesktopLyric } from './utils/desktopLyric';
import { destroyLyricRuntime, initLyricRuntime } from './composables/usePlayerRuntime';
import { destroyListenTimeReporter, initListenTimeReporter } from './utils/listenTimeReporter';
import { initTogetherSession, destroyTogetherSession } from './utils/listenTogetherSession';
import { installSpacePlaybackShortcut } from './utils/playbackKeyboard.mjs';
import { pauseMusic, startMusic } from './utils/player';
import { ensureDeviceRegistered } from './utils/musicUrlResolver';
import { installAiMusicBridge } from './utils/aiMusicBridge';

import { usePlayerStore } from './store/playerStore';
import { useOtherStore } from './store/otherStore';
import { useUserStore } from './store/userStore';
import { useSirenStore } from './store/sirenStore';
import { applyCustomTheme, applyDynamicTheme, clearDynamicTheme } from './utils/dynamicTheme';
import { resolveImageUrl } from './utils/imageUtils';
import { useRoute } from 'vue-router';
import { resolveAppShellLayout } from './utils/appShellLayout.mjs';
import './assets/css/appShell.css';

const MusicPlayer = defineAsyncComponent(() => import('./views/MusicPlayer.vue'));
const VideoPlayer = defineAsyncComponent(() => import('./components/VideoPlayer.vue'));
const ContextMenu = defineAsyncComponent(() => import('./components/ContextMenu.vue'));
const GlobalDialog = defineAsyncComponent(() => import('./components/GlobalDialog.vue'));
const GlobalNotice = defineAsyncComponent(() => import('./components/GlobalNotice.vue'));
const Update = defineAsyncComponent(() => import('./components/Update.vue'));
const OnboardingTour = defineAsyncComponent(() => import('./components/OnboardingTour.vue'));
const AudioRecognition = defineAsyncComponent(() => import('./components/AudioRecognition.vue'));
const recognitionOpen = ref(false);

const playerStore = usePlayerStore();
const otherStore = useOtherStore();
const userStore = useUserStore();
const sirenStore = useSirenStore();
const route = useRoute();
const compact = useMediaQuery('(width < 700px), (height < 480px)');
const bar = useMediaQuery('(height <= 160px)');
const compactPlayback = computed(() => compact.value && !!playerStore.songList?.length);
const setMiniPlayer = mini => windowApi.setMiniPlayer?.(mini);
// 缩小音乐库时临时切到正在播放，放大后回到原来的页面。
let returnToLibrary = false;
watch(compactPlayback, active => {
    if (active) {
        returnToLibrary = playerStore.widgetState;
        if (returnToLibrary) {
            playerStore.widgetState = false;
            playerStore.lyricShow = true;
        }
        playerStore.playlistWidgetShow = false;
        recognitionOpen.value = false;
    } else if (returnToLibrary) {
        playerStore.widgetState = true;
        playerStore.lyricShow = false;
        returnToLibrary = false;
    }
}, { immediate: true });
watch(() => playerStore.widgetState, home => {
    if (home && compactPlayback.value) setMiniPlayer(false);
});
const shellLayout = computed(() => resolveAppShellLayout(route.name, playerStore.widgetState));
const visualizerActive = computed(() => {
    return playerStore.audioVisualizer && playerStore.playerShow && !playerStore.widgetState && !!playerStore.currentMusic;
});
const currentCoverUrl = computed(() => {
    const song = playerStore.songList?.[playerStore.currentIndex];
    if (!song) return '';
    if (song.type === 'local') return playerStore.localBase64Img || '';

    const url = song.coverUrl || song.al?.picUrl || song.blurPicUrl || song.img1v1Url;
    return url ? resolveImageUrl(url) : '';
});
const onboardingScope = computed(() => playerStore.widgetState ? '' : 'player');
let disposeCheckUpdate = null;
let disposeManualUpdateAvailable = null;
let disposeSpaceShortcut = null;
let disposeAnimationRecorder = null;
let disposeAiMusicBridge = null;

watch([() => playerStore.dynamicTheme, () => playerStore.customThemeColor, currentCoverUrl], ([enabled, customColor, coverUrl]) => {
    if (customColor) {
        applyCustomTheme(customColor);
    } else if (enabled) {
        if (coverUrl) {
            applyDynamicTheme(coverUrl);
        }
    } else {
        clearDynamicTheme();
    }
}, { immediate: true });

watch(() => playerStore.currentMusic, currentMusic => {
    if (currentMusic) window.dispatchEvent(new Event('hydrogen:refresh-onboarding'));
});

onMounted(() => {
    disposeAiMusicBridge = installAiMusicBridge();
    if (import.meta.env.VITE_ANIMATION_DIAGNOSTICS === '1' && window.windowApi?.animationDiagnosticsEnabled) {
        void import('./utils/playerAnimationRecorder').then(({ installPlayerAnimationRecorder }) => {
            disposeAnimationRecorder = installPlayerAnimationRecorder(playerStore);
        });
    }
    disposeSpaceShortcut = installSpacePlaybackShortcut(window, () => {
        if (playerStore.playing) pauseMusic();
        else startMusic({ userInitiated: true });
    });
    initLyricRuntime();
    initDesktopLyric();
    initListenTimeReporter();
    initTogetherSession();
    void ensureDeviceRegistered().catch(() => {});

    // 塞壬唱片开启时，空闲预加载所有专辑歌曲时长
    if (userStore.sirenPage) {
        const startPreload = () => sirenStore.preloadAllDurations()
        if (typeof requestIdleCallback === 'function') {
            requestIdleCallback(startPreload, { timeout: 10000 })
        } else {
            setTimeout(startPreload, 5000)
        }
    }
});

onUnmounted(() => {
    disposeAiMusicBridge?.();
    disposeAnimationRecorder?.();
    disposeSpaceShortcut?.();
    disposeSpaceShortcut = null;
    clearDynamicTheme();
    destroyDesktopLyric();
    destroyLyricRuntime();
    destroyListenTimeReporter();
    destroyTogetherSession();
    disposeCheckUpdate?.();
    disposeCheckUpdate = null;
    disposeManualUpdateAvailable?.();
    disposeManualUpdateAvailable = null;
});

disposeCheckUpdate = windowApi.checkUpdate((updateInfo) => {
    const info = typeof updateInfo === 'string'
        ? { version: updateInfo }
        : updateInfo;
    if (!info?.version || info.version === otherStore.ignoredUpdateVersion) return;
    otherStore.updateInfo = info;
    otherStore.toUpdate = true;
});

// 用户主动检查时仍显示之前忽略的版本，并复用启动更新的完整界面。
disposeManualUpdateAvailable = windowApi.manualUpdateAvailable((version, _url, updateInfo) => {
    if (!version) return;
    otherStore.updateInfo = { ...updateInfo, version };
    otherStore.toUpdate = true;
});

// 双击标题栏最大化窗口的处理函数
const handleTitleBarDoubleClick = () => {
    windowApi.windowMax('window-max');
};
</script>

<template>
    <div class="mainWindow" :class="{ 'shell-siren': shellLayout.siren, 'shell-full-window': shellLayout.fullWindow, 'empty-player': compact && !compactPlayback }">
        <Transition name="home">
            <Home class="home" v-show="playerStore.widgetState && !compact"></Home>
        </Transition>
        <button v-if="compact && !compactPlayback" class="open-library" @click="setMiniPlayer(false)">打开音乐库</button>
    </div>
    <div v-show="!bar" class="globalWidget" :class="{ 'visualizer-active': visualizerActive, 'shell-siren': shellLayout.siren, compact }">
        <Title class="widget-title"></Title>
        <AudioVisualizer v-if="!bar" class="widget-visualizer"></AudioVisualizer>
        <div class="widget-search" data-tour="search">
            <SearchInput></SearchInput>
            <button
                v-show="playerStore.playerShow"
                class="recognition-launcher"
                type="button"
                title="听歌识曲"
                aria-label="听歌识曲"
                aria-haspopup="dialog"
                :aria-expanded="recognitionOpen"
                @click="recognitionOpen = !recognitionOpen"
            >
                <div class="search-border search-border1"></div>
                <div class="search-border search-border2"></div>
                <div class="search-border search-border3"></div>
                <div class="search-border search-border4"></div>
                <div class="search-border-2 search-border5"></div>
                <div class="search-border-2 search-border6"></div>
                <div class="search-border-2 search-border7"></div>
                <div class="search-border-2 search-border8"></div>
                <span class="recognition-launcher-wave" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
                <span class="recognition-launcher-text">识曲</span>
            </button>
        </div>
    </div>
    <div class="dragBar" :class="{ compact, bar }" @dblclick="handleTitleBarDoubleClick">
        <button
            v-if="playerStore.songList?.length && (!playerStore.widgetState || bar)"
            class="player-size"
            :title="bar ? '展开窗口' : '迷你播放器'"
            :aria-label="bar ? '展开窗口' : '迷你播放器'"
            @click="setMiniPlayer(!bar)"
            @dblclick.stop
        ></button>
        <WindowControl></WindowControl>
    </div>
    <Transition name="widget" :css="!compact">
        <div class="musicWidget" v-if="playerStore.songList" v-show="playerStore.widgetState && !compact">
            <MusicWidget></MusicWidget>
        </div>
    </Transition>
    <Transition name="player" :css="!compact">
        <div class="musicPlayer" v-if="playerStore.songList?.length" v-show="!playerStore.widgetState">
            <MusicPlayer :compact="compact" :bar="bar"></MusicPlayer>
        </div>
    </Transition>
    <Transition name="video">
        <div class="videoPlayer" v-if="otherStore.videoPlayerShow">
            <VideoPlayer></VideoPlayer>
        </div>
    </Transition>
    <div class="contextMune">
        <ContextMenu></ContextMenu>
    </div>
    <div class="globalDialog">
        <GlobalDialog></GlobalDialog>
    </div>
    <div class="globalNotice">
        <GlobalNotice v-if="otherStore.noticeShow"></GlobalNotice>
    </div>
    <Transition name="fade">
        <div class="update" v-if="otherStore.toUpdate">
            <Update></Update>
        </div>
    </Transition>
    <OnboardingTour v-if="!recognitionOpen && !compact" :scope="onboardingScope"></OnboardingTour>
    <AudioRecognition v-if="recognitionOpen" @close="recognitionOpen = false"></AudioRecognition>
</template>

<style lang="scss">
#app {
    user-select: none;
    margin: 0;
    padding: 0;
    max-width: 100%;
    position: fixed;
    left: 0;
    right: 0;
    top: 0;
    bottom: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
}
.mainWindow {
    width: 100%;
    height: 100%;
    background: linear-gradient(rgba(176, 209, 217, 0.9) -20%, rgba(176, 209, 217, 0.4) 50%, rgba(176, 209, 217, 0.9) 120%);
    position: relative;
    overflow: hidden;

    .home {
        height: calc(100% - 78px);
    }
    &.shell-full-window .home {
        display: flow-root;
        height: 100%;
    }
}
.globalWidget {
    --visualizer-width: clamp(260px, 28vw, 340px);
    --visualizer-gap: 24px;
    --visualizer-shift: calc(var(--visualizer-width) + var(--visualizer-gap));

    display: flex;
    flex-direction: row;
    align-items: center;
    position: absolute;
    top: 22px;
    z-index: 1000;
    left: 45px; // 所有平台保持统一的布局位置
    pointer-events: none;

    .widget-title {
        pointer-events: auto;
        -webkit-app-region: no-drag;

        &:hover {
            cursor: pointer;
        }
    }
    .widget-search {
        display: flex;
        align-items: center;
        gap: 16px;
        margin-left: 30px;
        transform: translate3d(calc(-1 * var(--visualizer-shift)), 0, 0);
        transition: transform 0.72s cubic-bezier(0.16, 1, 0.3, 1);
        pointer-events: auto;
        -webkit-app-region: no-drag;
    }
    .recognition-launcher {
        height: 20px;
        position: relative;
        bottom: -3px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        padding: 0 10px;
        border: none;
        background: transparent;
        color: var(--text);
        font: 12px SourceHanSansCN-Bold, sans-serif;
        line-height: 20px;
        white-space: nowrap;
        cursor: pointer;
        -webkit-app-region: no-drag;
        box-sizing: border-box;
        transition: opacity 0.2s cubic-bezier(0.24, 0.97, 0.59, 1), color 0.2s cubic-bezier(0.24, 0.97, 0.59, 1);

        &:focus-visible { outline: 2px solid currentColor !important; outline-offset: 4px; }
        &:hover { opacity: .75; }
        &[aria-expanded="true"] { opacity: 1; }

        .recognition-launcher-text {
            font: 12px SourceHanSansCN-Bold, sans-serif;
            line-height: 20px;
            color: currentColor;
            letter-spacing: 0.5px;
        }

        .recognition-launcher-wave {
            display: flex;
            align-items: center;
            height: 12px;
            gap: 2px;
            margin-right: 1px;
            i {
                display: block;
                width: 2px;
                height: 4px;
                background: currentColor;
                transition: height 0.18s ease;
            }
            i:nth-child(1) { height: 4px; }
            i:nth-child(2) { height: 10px; }
            i:nth-child(3) { height: 12px; }
            i:nth-child(4) { height: 6px; }
        }

        &:hover .recognition-launcher-wave {
            i:nth-child(1) { height: 8px; }
            i:nth-child(2) { height: 12px; }
            i:nth-child(3) { height: 6px; }
            i:nth-child(4) { height: 10px; }
        }

        .search-border {
            width: 7px;
            height: 7px;
            position: absolute;
            pointer-events: none;
            box-sizing: border-box;
        }
        .search-border-2 {
            width: 1.5px;
            height: 1.5px;
            position: absolute;
            pointer-events: none;
            box-sizing: border-box;
        }
        .search-border1 {
            left: -1px;
            top: -1px;
            border-left: 2px solid currentColor;
            border-top: 2px solid currentColor;
        }
        .search-border2 {
            right: -1px;
            top: -1px;
            border-right: 2px solid currentColor;
            border-top: 2px solid currentColor;
        }
        .search-border3 {
            left: -1px;
            bottom: -1px;
            border-left: 2px solid currentColor;
            border-bottom: 2px solid currentColor;
        }
        .search-border4 {
            right: -1px;
            bottom: -1px;
            border-right: 2px solid currentColor;
            border-bottom: 2px solid currentColor;
        }
        .search-border5 {
            left: 7px;
            top: -1px;
            background-color: currentColor;
        }
        .search-border6 {
            right: 7px;
            top: -1px;
            background-color: currentColor;
        }
        .search-border7 {
            left: 7px;
            bottom: -1px;
            background-color: currentColor;
        }
        .search-border8 {
            right: 7px;
            bottom: -1px;
            background-color: currentColor;
        }
    }
    .widget-visualizer {
        flex-shrink: 0;
    }
    &.visualizer-active {
        .widget-search {
            transform: translate3d(0, 0, 0);
        }
    }
}
html.dynamic-theme .globalWidget .recognition-launcher {
    &:hover, &[aria-expanded="true"] {
        color: hsl(var(--ambient-hue) var(--ambient-saturation) 40%);
    }
}
html.dark.dynamic-theme .globalWidget .recognition-launcher {
    &:hover, &[aria-expanded="true"] {
        color: hsl(var(--ambient-hue) var(--ambient-saturation) 65%);
    }
}
@media (max-width: 1300px) {
    .globalWidget .widget-search {
        gap: 10px;
        .search-container { width: 100px; }
        .search-container-foucs { width: 130px; }
        .recognition-launcher .recognition-launcher-text { display: none; }
    }
}
.dragBar {
    width: 100%;
    height: 35px;
    background: transparent;
    position: fixed;
    top: 0;
    z-index: 1001;
    -webkit-app-region: drag;
    .window-control {
        position: fixed;
        top: 13px;
        -webkit-app-region: no-drag;
        z-index: 1002;

        // macOS 按钮在左侧
        &.macos {
            left: 15px;
            top: 11px; // 稍微调整高度使其更居中
        }

        // Windows/Linux 按钮在右侧
        &.windows {
            right: 15px;
        }
    }
}
.musicWidget {
    width: 680px;
    height: 65px;
    position: fixed;
    left: 50%;
    bottom: 35px;
    transform: translate3d(-50%, 0, 0);
    box-shadow: 0 0 15px 2px rgba(189, 189, 189, 0.1);
}
.empty-player { -webkit-app-region: drag; }
// 背景留在原处，控件沿吸附方向滑入工作区边缘。
.music-player.bar .player-container, .dragBar.bar, .open-library {
    translate: var(--player-slide, none);
    transition: translate var(--player-slide-duration, 0ms) cubic-bezier(.333, 0, .667, 1);
}
.open-library {
    position: absolute;
    inset: 0;
    margin: auto;
    width: fit-content;
    height: fit-content;
    padding: 6px 12px;
    font: 14px SourceHanSansCN-Bold;
    border-radius: 0;
    -webkit-app-region: no-drag;
}
.dragBar .player-size {
    position: absolute;
    top: 13px;
    right: 145px;
    display: grid;
    place-items: center;
    width: 38px;
    height: 38px;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: transparent !important;
    opacity: .56;
    -webkit-app-region: no-drag;
    &::before {
        content: '';
        width: 17px;
        height: 12px;
        border: 1.5px solid;
        box-shadow: inset 0 -3px currentColor;
    }
    &:hover, &:focus-visible { opacity: 1; }
    &:focus-visible { outline: 2px solid currentColor !important; }
}
@media (width < 940px) {
    .globalWidget {
        --visualizer-shift: 0px;
        .widget-visualizer { display: none; }
    }
}
.globalWidget.compact {
    top: 8px;
    left: 18px;
    z-index: 1002;
    .title-logo { font-size: 21px; color: var(--text); }
    .widget-search { display: none; }
    @media (width >= 520px) {
        --visualizer-width: min(32vw, 300px);
        .widget-visualizer { display: inline-flex; }
    }
    @media (width < 265px) { display: none; }
}
// macOS 左上角留给原生窗口按钮。
#app:not(:has(.window-control.windows)) .globalWidget.compact { left: 92px; }
.dragBar.compact {
    height: 42px;
    .window-control.windows {
        top: 7px;
        right: 6px;
        width: 96px;
        div { padding: 7px; }
        svg { width: 15px; height: 15px; }
    }
    .player-size { top: 7px; right: 102px; width: 32px; height: 29px; }
    &:not(:has(.windows)) .player-size { right: 8px; }
    @media (width < 175px) {
        .window-control.windows { display: none; }
        .player-size { right: 6px; }
    }
    &.bar {
        -webkit-app-region: no-drag;
        width: 30px;
        height: min(32px, 100vh);
        top: 50%;
        right: 7px;
        transform: translateY(-50%);
        .window-control { display: none; }
        .player-size {
            inset: 0;
            height: 100%;
            width: 100%;
            &::before {
                width: 15px;
                height: 15px;
                border: 2px solid;
                box-shadow: none;
                mask: linear-gradient(90deg, #000 36%, transparent 36% 64%, #000 64%),
                      linear-gradient(#000 36%, transparent 36% 64%, #000 64%);
                mask-composite: intersect;
            }
        }
    }
}
.musicPlayer {
    width: 100%;
    height: 100%;
    position: absolute;
    top: 0;
    left: 0;
}
.videoPlayer {
    width: 100%;
    height: 100%;
    position: fixed;
    pointer-events: none;
    z-index: 999;
}
.globalNotice {
    bottom: 120px;
    position: fixed;
    z-index: 999;
    @media (height <= 160px) {
        bottom: 50%;
        transform: translateY(50%);
        pointer-events: none;
    }
}
.update {
    width: 100%;
    height: 100%;
    background-color: rgba(0, 0, 0, 0.1);
    position: fixed;
    z-index: 999;
}

.home-enter-active,
.home-leave-active {
    transition: transform 0.4s cubic-bezier(0.14, 0.91, 0.58, 1), opacity 0.4s cubic-bezier(0.14, 0.91, 0.58, 1);
    will-change: transform, opacity;
}

.home-enter-from,
.home-leave-to {
    transform: scale(0.9);
    opacity: 0;
}

.widget-enter-active,
.widget-leave-active {
    transition: transform 0.5s cubic-bezier(0.14, 0.91, 0.58, 1);
    will-change: transform;
}

.widget-enter-from,
.widget-leave-to {
    transform: translate3d(-50%, 105px, 0);
}

.player-enter-active,
.player-leave-active {
    transition: transform 0.5s cubic-bezier(0.14, 0.91, 0.58, 1);
    will-change: transform;
}

.player-enter-from,
.player-leave-to {
    transform: translateY(100%);
}
.video-enter-active,
.video-leave-active {
    transition: transform 0.1s, opacity 0.1s;
    will-change: transform, opacity;
}

.video-enter-from,
.video-leave-to {
    transform: scale(0.8);
    opacity: 0;
}
.fade-enter-active {
    transition: opacity 0.4s;
    will-change: opacity;
}
.fade-leave-active {
    transition: opacity 0.3s;
    will-change: opacity;
}

.fade-enter-from,
.fade-leave-to {
    opacity: 0;
}
</style>
