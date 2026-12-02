<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useOtherStore } from '../store/otherStore';
import { normalizeReleaseNotes, splitReleaseNoteCommit } from '../utils/releaseNotes.mjs';

const RELEASES_URL = 'https://github.com/Arihara-Satoru/Hydrogen-Music/releases';
const STATUS_TEXT = 'NEW RELEASE DETECTED';
const CAPTION_TEXT = 'READY FOR TRANSFER';
const SCRAMBLE_GLYPHS = '0123456789ABCDEF/._-:#';
const SCRAMBLE_DURATION_MS = 400;

const CATEGORY_META = {
  feat: { label: 'FEAT', tone: 'signal' },
  fix: { label: 'FIX', tone: 'amber' },
  perf: { label: 'PERF', tone: 'mint' },
  refactor: { label: 'REFACTOR', tone: 'neutral' },
  chore: { label: 'CHORE', tone: 'neutral' },
  style: { label: 'STYLE', tone: 'neutral' },
  docs: { label: 'DOCS', tone: 'neutral' },
  other: { label: 'UPDATE', tone: 'neutral' },
};

const parseNoteDisplay = (note) => {
  const { text, commitHash } = splitReleaseNoteCommit(note);
  const conventional = text.match(/^(feat|fix|perf|refactor|chore|style|docs)(?:\(([^)]+)\))?:\s*(.+)$/i);
  if (conventional) {
    const rawKind = conventional[1].toLowerCase();
    const meta = CATEGORY_META[rawKind] || CATEGORY_META.other;
    return {
      raw: note,
      kind: rawKind,
      badge: meta.label,
      tone: meta.tone,
      scope: (conventional[2] || '').trim(),
      text: conventional[3].trim(),
      commitHash,
    };
  }
  return {
    raw: note,
    kind: 'other',
    badge: CATEGORY_META.other.label,
    tone: CATEGORY_META.other.tone,
    scope: '',
    text,
    commitHash,
  };
};

const emit = defineEmits(['close']);
const otherStore = useOtherStore();
const show = ref(true);
const primaryAction = ref(null);
const stageRef = ref(null);
const shellRef = ref(null);
const specularRef = ref(null);
const panelRef = ref(null);
const arrowLaunching = ref(false);
const arrowLaunchKey = ref(0);
const pointerActive = ref(false);

const updateInfo = computed(() => otherStore.updateInfo || {});
const version = computed(() => updateInfo.value.version || '--');
const versionLabel = computed(() => `V${version.value}`);
const releaseGroups = computed(() => normalizeReleaseNotes(updateInfo.value.releaseNotes));
const totalChangeCount = computed(() =>
  releaseGroups.value.reduce((total, group) => total + group.notes.length, 0),
);
const formattedChangeCount = computed(() => String(totalChangeCount.value).padStart(2, '0'));
const releaseChannel = computed(() => (/(?:alpha|beta|rc)/i.test(version.value) ? 'PRE-RELEASE' : 'STABLE'));
const displayReleaseGroups = computed(() => {
  let noteOrder = 0;
  return releaseGroups.value.map((group) => ({
    ...group,
    items: group.notes.map((note) => {
      const parsed = parseNoteDisplay(note);
      const index = noteOrder++;
      return {
        ...parsed,
        orderLabel: String(index + 1).padStart(2, '0'),
        delayMs: 140 + Math.min(index, 14) * 30,
      };
    }),
  }));
});
const releaseStats = computed(() => {
  const counts = { feat: 0, fix: 0, other: 0 };
  for (const group of displayReleaseGroups.value) {
    for (const item of group.items) {
      if (item.kind === 'feat') counts.feat += 1;
      else if (item.kind === 'fix') counts.fix += 1;
      else counts.other += 1;
    }
  }
  return [
    { key: 'feat', label: 'FEAT', count: counts.feat, tone: 'signal' },
    { key: 'fix', label: 'FIX', count: counts.fix, tone: 'amber' },
    { key: 'other', label: 'TUNE', count: counts.other, tone: 'neutral' },
  ].filter((entry) => entry.count > 0);
});
const releaseDate = computed(() => {
  const value = updateInfo.value.releaseDate;
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
});

const scrambledVersion = ref(versionLabel.value);
const scrambledStatus = ref(STATUS_TEXT);
const scrambledCaption = ref(CAPTION_TEXT);

let scrambleRafId = 0;
let scrambleDelayTimer = 0;
let arrowLaunchTimer = 0;
let motionRafId = 0;
let motionLastTime = 0;
let stageRect = null;

const motionState = {
  currentTiltX: 0,
  currentTiltY: 0,
  targetTiltX: 0,
  targetTiltY: 0,
  currentGlowX: 0,
  currentGlowY: 0,
  targetGlowX: 0,
  targetGlowY: 0,
  glowInitialized: false,
};

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const cancelScramble = () => {
  if (scrambleDelayTimer) {
    clearTimeout(scrambleDelayTimer);
    scrambleDelayTimer = 0;
  }
  if (scrambleRafId) {
    cancelAnimationFrame(scrambleRafId);
    scrambleRafId = 0;
  }
};

const renderScrambledFrame = (target, progress, frameSeed) => {
  const lockedCount = Math.floor(target.length * progress);
  let output = '';
  for (let i = 0; i < target.length; i += 1) {
    const ch = target[i];
    if (ch === ' ' || ch === '.' || ch === '/' || ch === '-' || i < lockedCount) {
      output += ch;
    } else {
      const glyphIndex = (frameSeed + i * 7 + ch.charCodeAt(0)) % SCRAMBLE_GLYPHS.length;
      output += SCRAMBLE_GLYPHS[glyphIndex];
    }
  }
  return output;
};

const runHudScramble = () => {
  cancelScramble();
  const targetVersion = versionLabel.value;
  if (prefersReducedMotion()) {
    scrambledVersion.value = targetVersion;
    scrambledStatus.value = STATUS_TEXT;
    scrambledCaption.value = CAPTION_TEXT;
    return;
  }

  const targets = [
    { out: scrambledVersion, text: targetVersion, offset: 0 },
    { out: scrambledStatus, text: STATUS_TEXT, offset: 40 },
    { out: scrambledCaption, text: CAPTION_TEXT, offset: 70 },
  ];

  // Immediately prime with an encoded frame so there is no plain-text flash on open.
  targets.forEach((item, idx) => {
    item.out.value = renderScrambledFrame(item.text, 0, idx * 5 + 3);
  });

  scrambleDelayTimer = setTimeout(() => {
    scrambleDelayTimer = 0;
    const startedAt = performance.now();
    let lastTick = -1;

    const step = (now) => {
      const elapsed = now - startedAt;
      const frameSeed = Math.floor(elapsed / 32);
      const shouldUpdate = frameSeed !== lastTick;
      let allDone = true;

      for (let i = 0; i < targets.length; i += 1) {
        const item = targets[i];
        const localElapsed = Math.max(0, elapsed - item.offset);
        const progress = Math.min(1, localElapsed / SCRAMBLE_DURATION_MS);
        if (progress < 1) {
          allDone = false;
          if (shouldUpdate) {
            item.out.value = renderScrambledFrame(item.text, progress, frameSeed + i * 11);
          }
        } else if (item.out.value !== item.text) {
          item.out.value = item.text;
        }
      }

      if (shouldUpdate) lastTick = frameSeed;

      if (!allDone) {
        scrambleRafId = requestAnimationFrame(step);
      } else {
        scrambleRafId = 0;
      }
    };

    scrambleRafId = requestAnimationFrame(step);
  }, 90);
};

watch(versionLabel, (nextValue) => {
  if (!scrambleRafId && !scrambleDelayTimer) {
    scrambledVersion.value = nextValue;
  }
});

const triggerArrowLaunch = () => {
  if (prefersReducedMotion()) return;
  if (arrowLaunchTimer) {
    clearTimeout(arrowLaunchTimer);
    arrowLaunchTimer = 0;
  }
  arrowLaunching.value = false;
  arrowLaunchKey.value += 1;
  nextTick(() => {
    arrowLaunching.value = true;
    arrowLaunchTimer = setTimeout(() => {
      arrowLaunching.value = false;
      arrowLaunchTimer = 0;
    }, 520);
  });
};

const stopPanelMotionLoop = () => {
  if (motionRafId) {
    cancelAnimationFrame(motionRafId);
    motionRafId = 0;
  }
  motionLastTime = 0;
  if (shellRef.value) shellRef.value.style.willChange = '';
  if (specularRef.value) specularRef.value.style.willChange = '';
};

const invalidateStageRect = () => {
  stageRect = null;
};

const getStageRect = () => {
  if (!stageRect && stageRef.value) {
    stageRect = stageRef.value.getBoundingClientRect();
  }
  return stageRect;
};

const applyPanelMotionFrame = () => {
  if (shellRef.value) {
    const isFlat =
      Math.abs(motionState.currentTiltX) < 0.005 &&
      Math.abs(motionState.currentTiltY) < 0.005;
    shellRef.value.style.transform = isFlat
      ? ''
      : `perspective(1400px) rotateX(${motionState.currentTiltX.toFixed(3)}deg) rotateY(${motionState.currentTiltY.toFixed(3)}deg)`;
  }
  if (specularRef.value) {
    specularRef.value.style.transform = `translate3d(${motionState.currentGlowX.toFixed(1)}px, ${motionState.currentGlowY.toFixed(1)}px, 0)`;
  }
};

const ensurePanelMotionLoop = () => {
  if (motionRafId) return;
  if (shellRef.value) shellRef.value.style.willChange = 'transform';
  if (specularRef.value) specularRef.value.style.willChange = 'transform';
  motionLastTime = performance.now();

  const tick = (now) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - motionLastTime) / 1000));
    motionLastTime = now;
    // Frame-rate independent exponential damping for 60Hz–240Hz displays.
    const tiltFactor = 1 - Math.exp(-dt * 14);
    const glowFactor = 1 - Math.exp(-dt * 20);

    motionState.currentTiltX += (motionState.targetTiltX - motionState.currentTiltX) * tiltFactor;
    motionState.currentTiltY += (motionState.targetTiltY - motionState.currentTiltY) * tiltFactor;
    motionState.currentGlowX += (motionState.targetGlowX - motionState.currentGlowX) * glowFactor;
    motionState.currentGlowY += (motionState.targetGlowY - motionState.currentGlowY) * glowFactor;

    applyPanelMotionFrame();

    const settled =
      Math.abs(motionState.targetTiltX - motionState.currentTiltX) < 0.008 &&
      Math.abs(motionState.targetTiltY - motionState.currentTiltY) < 0.008 &&
      Math.abs(motionState.targetGlowX - motionState.currentGlowX) < 0.4 &&
      Math.abs(motionState.targetGlowY - motionState.currentGlowY) < 0.4;

    if (settled) {
      motionState.currentTiltX = motionState.targetTiltX;
      motionState.currentTiltY = motionState.targetTiltY;
      motionState.currentGlowX = motionState.targetGlowX;
      motionState.currentGlowY = motionState.targetGlowY;
      applyPanelMotionFrame();
      stopPanelMotionLoop();
      return;
    }

    motionRafId = requestAnimationFrame(tick);
  };

  motionRafId = requestAnimationFrame(tick);
};

const handlePanelPointerEnter = (event) => {
  if (prefersReducedMotion()) return;
  stageRect = stageRef.value?.getBoundingClientRect() || null;
  if (!stageRect || !stageRect.width || !stageRect.height) return;
  const localX = Math.max(0, Math.min(stageRect.width, event.clientX - stageRect.left));
  const localY = Math.max(0, Math.min(stageRect.height, event.clientY - stageRect.top));
  motionState.currentGlowX = localX;
  motionState.currentGlowY = localY;
  motionState.targetGlowX = localX;
  motionState.targetGlowY = localY;
  motionState.glowInitialized = true;
  if (specularRef.value) {
    specularRef.value.style.transform = `translate3d(${localX.toFixed(1)}px, ${localY.toFixed(1)}px, 0)`;
  }
  pointerActive.value = true;
};

const handlePanelPointerMove = (event) => {
  if (prefersReducedMotion()) return;
  const rect = getStageRect();
  if (!rect || !rect.width || !rect.height) return;
  const localX = Math.max(0, Math.min(rect.width, event.clientX - rect.left));
  const localY = Math.max(0, Math.min(rect.height, event.clientY - rect.top));
  const ratioX = localX / rect.width;
  const ratioY = localY / rect.height;

  if (!motionState.glowInitialized) {
    motionState.currentGlowX = localX;
    motionState.currentGlowY = localY;
    motionState.glowInitialized = true;
  }

  motionState.targetGlowX = localX;
  motionState.targetGlowY = localY;
  motionState.targetTiltY = (ratioX - 0.5) * 2.2;
  motionState.targetTiltX = (0.5 - ratioY) * 1.6;
  if (!pointerActive.value) pointerActive.value = true;
  ensurePanelMotionLoop();
};

const handlePanelPointerLeave = () => {
  motionState.targetTiltX = 0;
  motionState.targetTiltY = 0;
  pointerActive.value = false;
  stageRect = null;
  ensurePanelMotionLoop();
};

const toUpdate = () => windowApi.toRegister(RELEASES_URL);

const close = () => {
  if (!show.value) return;
  show.value = false;
  setTimeout(() => emit('close'), 420);
};

const handleKeydown = (event) => {
  if (event.key === 'Escape') close();
};

onMounted(() => {
  document.addEventListener('keydown', handleKeydown);
  window.addEventListener('resize', invalidateStageRect, { passive: true });
  runHudScramble();
  nextTick(() => {
    primaryAction.value?.focus({ preventScroll: true });
    if (panelRef.value) {
      panelRef.value.scrollTop = 0;
    }
  });
});

onBeforeUnmount(() => {
  document.removeEventListener('keydown', handleKeydown);
  window.removeEventListener('resize', invalidateStageRect);
  cancelScramble();
  stopPanelMotionLoop();
  if (arrowLaunchTimer) {
    clearTimeout(arrowLaunchTimer);
    arrowLaunchTimer = 0;
  }
});
</script>

<template>
  <div class="update-page" :class="{ 'update-page-close': !show }">
    <div
      ref="stageRef"
      class="update-panel-stage"
      @pointerenter="handlePanelPointerEnter"
      @pointermove="handlePanelPointerMove"
      @pointerleave="handlePanelPointerLeave"
    >
      <div
        ref="shellRef"
        class="update-panel-shell"
        :class="{ 'is-pointer-active': pointerActive }"
      >
        <section
          ref="panelRef"
          class="update-panel"
          :class="{ 'update-panel-close': !show }"
          role="dialog"
          aria-modal="true"
          aria-labelledby="update-heading"
          aria-describedby="update-summary"
        >
          <div class="stage-grid" aria-hidden="true"></div>
          <div class="stage-sweep" aria-hidden="true"></div>
          <div ref="specularRef" class="panel-specular" aria-hidden="true"></div>

        <header class="update-header">
          <div class="brand-lockup">
            <img src="../assets/icon/icon.ico" alt="" />
            <div>
              <strong>HYDROGEN MUSIC</strong>
              <span>APPLICATION UPDATE</span>
            </div>
          </div>
          <div class="status-lockup" :aria-label="STATUS_TEXT">
            <span class="status-dot" aria-hidden="true"></span>
            <span class="hud-scramble-text">{{ scrambledStatus }}</span>
          </div>
        </header>

        <div class="update-layout">
          <aside class="signal-stage" aria-hidden="true">
            <div class="stage-top-bar">
              <span class="stage-index">UP / 01</span>
              <span class="stage-channel">
                <span class="channel-bar"></span>
                {{ releaseChannel }}
              </span>
            </div>

            <div class="stage-center">
              <div class="uplink-mark" :class="{ 'is-launching': arrowLaunching }">
                <span class="uplink-ripple"></span>
                <span class="uplink-crosshair"></span>
                <div class="uplink-arrow-clip">
                  <div
                    :key="arrowLaunchKey"
                    class="uplink-arrow"
                    :class="{ 'is-launching': arrowLaunching }"
                  >
                    <span class="uplink-shaft"></span>
                    <span class="uplink-head"></span>
                  </div>
                </div>
                <span class="uplink-axis uplink-axis-n">00</span>
                <span class="uplink-axis uplink-axis-s">180</span>
              </div>
            </div>

            <div class="stage-telemetry">
              <div class="telemetry-row">
                <span>TARGET</span>
                <strong>{{ versionLabel }}</strong>
              </div>
              <div class="telemetry-row">
                <span>CHANGES</span>
                <strong>{{ formattedChangeCount }} ITEMS</strong>
              </div>
              <div class="telemetry-row">
                <span>SIGNAL</span>
                <div class="signal-meter">
                  <span></span>
                  <span></span>
                  <span></span>
                  <span></span>
                  <span></span>
                </div>
              </div>
              <div class="transfer-rail">
                <span class="transfer-rail-pulse"></span>
              </div>
              <div class="stage-caption-row">
                <span class="stage-caption hud-scramble-text">{{ scrambledCaption }}</span>
                <span class="stage-cursor"></span>
              </div>
            </div>

            <strong class="stage-watermark">UPDATE</strong>
          </aside>

          <main class="update-information">
            <div class="title-row">
              <div>
                <p class="eyebrow">VERSION INFORMATION</p>
                <h1 id="update-heading">发现新版本</h1>
              </div>
              <div class="version-badge" :aria-label="`新版本号 ${versionLabel}`">
                <span>VERSION</span>
                <strong class="hud-scramble-text">{{ scrambledVersion }}</strong>
              </div>
            </div>

            <div class="summary-bar">
              <p id="update-summary" class="summary">
                Hydrogen Music 有新的可用版本。请先查看本次变化，再决定是否前往下载。
              </p>
              <div v-if="releaseStats.length" class="stat-pills" aria-hidden="true">
                <span
                  v-for="stat in releaseStats"
                  :key="stat.key"
                  class="stat-pill"
                  :class="`tone-${stat.tone}`"
                >
                  <em>{{ stat.label }}</em>
                  <b>{{ String(stat.count).padStart(2, '0') }}</b>
                </span>
              </div>
            </div>

            <section class="release-notes" aria-labelledby="release-notes-heading">
              <header class="notes-header">
                <div class="notes-header-title">
                  <span>RELEASE NOTES</span>
                  <h2 id="release-notes-heading">更新日志</h2>
                </div>
                <div class="notes-header-meta">
                  <span v-if="totalChangeCount" class="notes-count-chip">{{ formattedChangeCount }} COMMITS</span>
                  <time v-if="releaseDate" :datetime="updateInfo.releaseDate">{{ releaseDate }}</time>
                </div>
              </header>

              <div v-if="displayReleaseGroups.length" class="notes-scroll" tabindex="0">
                <section
                  v-for="(group, groupIndex) in displayReleaseGroups"
                  :key="`${group.version}-${groupIndex}`"
                  class="notes-group"
                >
                  <h3 v-if="group.version">V{{ group.version }}</h3>
                  <ul>
                    <li
                      v-for="(item, noteIndex) in group.items"
                      :key="`${noteIndex}-${item.raw}`"
                      class="note-item"
                      :style="{ '--note-delay': `${item.delayMs}ms` }"
                    >
                      <span class="note-index" aria-hidden="true">{{ item.orderLabel }}</span>
                      <span class="note-body">
                        <span class="note-kind" :class="`tone-${item.tone}`">{{ item.badge }}</span>
                        <span v-if="item.scope" class="note-scope">{{ item.scope }}</span>
                        <span class="note-text">{{ item.text }}</span>
                      </span>
                      <code v-if="item.commitHash" class="commit-tag">{{ item.commitHash }}</code>
                    </li>
                  </ul>
                </section>
              </div>
              <p v-else class="notes-empty">该版本暂未提供详细更新日志，可前往发布页面查看完整信息。</p>
            </section>

            <footer class="update-actions">
              <div class="action-buttons">
                <button
                  ref="primaryAction"
                  type="button"
                  class="primary-action"
                  @mouseenter="triggerArrowLaunch"
                  @click="toUpdate"
                >
                  <span class="primary-action-label">查看并下载更新</span>
                  <span class="primary-action-arrow" aria-hidden="true">↗</span>
                </button>
                <button type="button" class="secondary-action" @click="close">返回</button>
              </div>
              <span class="action-hint" aria-hidden="true">ESC CLOSE // GITHUB RELEASES</span>
            </footer>
          </main>
        </div>
      </section>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.update-page {
  --ark-ink: #080a0b;
  --ark-surface: #0d1013;
  --ark-paper: #f4f6f6;
  --ark-signal: #18d1ff;
  --ark-amber: #ffbe4f;
  --ark-mint: #4de2b4;
  --ark-muted: rgba(244, 246, 246, 0.58);
  --ark-rule: rgba(244, 246, 246, 0.18);
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: grid;
  place-items: center;
  padding: 32px;
  color: var(--ark-paper);
  background:
    radial-gradient(circle at 50% 42%, rgba(24, 209, 255, 0.08), transparent 52%),
    rgba(6, 8, 10, 0.72);
  -webkit-backdrop-filter: blur(12px);
  backdrop-filter: blur(12px);
  animation: backdrop-fade-in 260ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.update-page-close {
  animation: backdrop-fade-out 360ms cubic-bezier(0.4, 0, 0.2, 1) forwards;
}

.update-panel-stage {
  width: min(940px, 100%);
  height: min(656px, calc(100vh - 64px));
  max-height: calc(100vh - 64px);
  min-height: min(460px, calc(100vh - 64px));
}

.update-panel-shell {
  width: 100%;
  height: 100%;
  transform-origin: center;
}

.update-panel {
  position: relative;
  width: 100%;
  height: 100%;
  max-height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  overscroll-behavior: none;
  background:
    radial-gradient(circle at 14% 0%, rgba(24, 209, 255, 0.08), transparent 42%),
    linear-gradient(180deg, rgba(255, 255, 255, 0.055) 0%, rgba(255, 255, 255, 0.012) 14%, transparent 36%),
    linear-gradient(112deg, rgba(255, 255, 255, 0.03), transparent 44%),
    linear-gradient(180deg, #101418 0%, #090b0d 100%);
  border-top: 1px solid rgba(244, 246, 246, 0.76);
  border-bottom: 1px solid rgba(244, 246, 246, 0.44);
  border-inline: 1px solid rgba(244, 246, 246, 0.14);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.22),
    inset 0 -1px 0 rgba(255, 255, 255, 0.06),
    inset 1px 0 0 rgba(255, 255, 255, 0.05),
    inset -1px 0 0 rgba(255, 255, 255, 0.05),
    0 1px 0 rgba(0, 0, 0, 0.9),
    0 24px 64px rgba(0, 0, 0, 0.64),
    0 46px 110px rgba(0, 0, 0, 0.58),
    0 0 0 1px rgba(0, 0, 0, 0.52);
  transform-origin: center;
  animation: panel-reveal 620ms cubic-bezier(0.16, 1, 0.3, 1) both;
}

.panel-specular {
  position: absolute;
  top: -220px;
  left: -220px;
  width: 440px;
  height: 440px;
  z-index: 2;
  pointer-events: none;
  opacity: 0;
  border-radius: 50%;
  background: radial-gradient(
    circle,
    rgba(24, 209, 255, 0.085) 0%,
    rgba(255, 255, 255, 0.03) 34%,
    transparent 68%
  );
  transition: opacity 220ms ease;
}

.update-panel-shell.is-pointer-active .panel-specular {
  opacity: 1;
}

.update-panel::before,
.update-panel::after {
  content: '';
  position: absolute;
  z-index: 3;
  width: 48px;
  height: 4px;
  background: var(--ark-signal);
}

.update-panel::before { top: -1px; left: 0; }
.update-panel::after { right: 0; bottom: -1px; }

.update-panel-close {
  pointer-events: none;
  animation: panel-close 420ms cubic-bezier(0.5, 0, 0.15, 1) forwards;
}

.stage-grid {
  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0.38;
  background-image:
    linear-gradient(rgba(244, 246, 246, 0.06) 1px, transparent 1px),
    linear-gradient(90deg, rgba(244, 246, 246, 0.06) 1px, transparent 1px),
    url('../assets/img/halftone.png');
  background-size: 64px 64px, 64px 64px, 320px 320px;
  mask-image: linear-gradient(90deg, #000, rgba(0, 0, 0, 0.12) 66%, transparent);
}

.stage-sweep {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
  mask-image: linear-gradient(90deg, #000, rgba(0, 0, 0, 0.45) 36%, transparent 56%);
}

.stage-sweep::before {
  content: '';
  position: absolute;
  top: -35%;
  left: -45%;
  width: 65%;
  height: 170%;
  background: linear-gradient(
    115deg,
    transparent 22%,
    rgba(24, 209, 255, 0.045) 40%,
    rgba(244, 246, 246, 0.085) 50%,
    rgba(24, 209, 255, 0.045) 60%,
    transparent 78%
  );
  transform: translate3d(-60%, 0, 0);
  animation: stage-glow-sweep 7.6s cubic-bezier(0.37, 0, 0.63, 1) infinite;
}

.update-header {
  position: relative;
  z-index: 1;
  flex-shrink: 0;
  height: 68px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-inline: clamp(22px, 2.8vw, 34px);
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.03), rgba(255, 255, 255, 0));
  border-bottom: 1px solid var(--ark-rule);
  box-shadow: 0 1px 0 rgba(0, 0, 0, 0.45);
}

.brand-lockup,
.status-lockup { display: flex; align-items: center; }
.brand-lockup img { width: 38px; height: 38px; margin-right: 12px; }
.brand-lockup div { display: grid; gap: 3px; text-align: left; }

.brand-lockup strong,
.brand-lockup span,
.status-lockup,
.eyebrow,
.version-badge span,
.notes-header span,
.stage-index,
.stage-channel,
.stage-caption,
.telemetry-row,
.uplink-axis {
  font-family: Bender-Bold, Consolas, monospace;
  letter-spacing: 0.12em;
}

.hud-scramble-text {
  font-variant-numeric: tabular-nums;
  white-space: pre;
}

.brand-lockup strong { font-size: 12px; }
.brand-lockup span,
.status-lockup { color: var(--ark-muted); font-size: 9px; }

.status-dot {
  position: relative;
  width: 7px;
  height: 7px;
  margin-right: 9px;
  background: var(--ark-signal);
  box-shadow: 0 0 0 4px rgba(24, 209, 255, 0.12);
}

.status-dot::after {
  content: '';
  position: absolute;
  inset: -4px;
  border: 1px solid rgba(24, 209, 255, 0.52);
  opacity: 0;
  animation: status-beacon 3.6s cubic-bezier(0.22, 1, 0.36, 1) infinite;
}

.update-layout {
  position: relative;
  z-index: 1;
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: clamp(220px, 26%, 252px) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  overflow: hidden;
}

.signal-stage {
  position: relative;
  height: 100%;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  gap: 16px;
  padding: 22px 22px 24px;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.018), rgba(0, 0, 0, 0.2));
  border-right: 1px solid var(--ark-rule);
  box-shadow: inset -1px 0 0 rgba(0, 0, 0, 0.52);
}

.signal-stage::after {
  content: '';
  position: absolute;
  right: -1px;
  bottom: 64px;
  width: 24px;
  height: 1px;
  background: var(--ark-signal);
}

.stage-top-bar {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.stage-index,
.stage-channel,
.stage-caption {
  color: var(--ark-muted);
  font-size: 10px;
}

.stage-channel {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 6px;
  border: 1px solid rgba(244, 246, 246, 0.14);
  background: rgba(244, 246, 246, 0.03);
  color: rgba(244, 246, 246, 0.72);
  font-size: 9px;
}

.channel-bar {
  width: 5px;
  height: 5px;
  background: var(--ark-signal);
  opacity: 0.9;
}

.stage-center {
  position: relative;
  z-index: 1;
  min-height: 0;
  display: grid;
  place-items: center;
}

.stage-watermark {
  position: absolute;
  left: 14px;
  bottom: 122px;
  z-index: 0;
  font: clamp(48px, 5.5vw, 76px) / 0.78 Bender-Bold, SourceHanSansCN-Heavy, sans-serif;
  letter-spacing: -0.07em;
  color: rgba(244, 246, 246, 0.055);
  transform: rotate(-90deg) translateY(100%);
  transform-origin: left bottom;
  pointer-events: none;
}

.uplink-mark {
  position: relative;
  width: clamp(134px, 14vw, 152px);
  aspect-ratio: 1;
  border-radius: 50%;
  background: radial-gradient(circle at 50% 34%, rgba(255, 255, 255, 0.045), rgba(0, 0, 0, 0.34) 70%);
  box-shadow:
    inset 0 8px 18px rgba(0, 0, 0, 0.52),
    inset 0 1px 0 rgba(255, 255, 255, 0.12),
    0 12px 26px rgba(0, 0, 0, 0.38);
}

.uplink-mark::before,
.uplink-mark::after {
  content: '';
  position: absolute;
  inset: 0;
  border: 1px solid rgba(244, 246, 246, 0.18);
  border-radius: 50%;
  transition: border-color 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

.uplink-mark::after {
  inset: 19%;
  border-style: dashed;
  border-color: rgba(244, 246, 246, 0.14);
}

.uplink-mark.is-launching::before {
  border-color: rgba(24, 209, 255, 0.38);
}

.uplink-mark.is-launching::after {
  border-color: rgba(244, 246, 246, 0.3);
}

.uplink-ripple {
  position: absolute;
  inset: 12%;
  border: 1px solid rgba(24, 209, 255, 0.32);
  border-radius: 50%;
  opacity: 0;
  pointer-events: none;
  animation: uplink-radar-pulse 4.8s cubic-bezier(0.16, 1, 0.3, 1) infinite;
}

.uplink-crosshair {
  position: absolute;
  inset: -7px;
  pointer-events: none;
}

.uplink-crosshair::before,
.uplink-crosshair::after {
  content: '';
  position: absolute;
  background: rgba(244, 246, 246, 0.24);
}

.uplink-crosshair::before {
  top: 50%;
  left: 0;
  right: 0;
  height: 1px;
  background: linear-gradient(
    90deg,
    rgba(244, 246, 246, 0.28) 0 6px,
    transparent 6px calc(100% - 6px),
    rgba(244, 246, 246, 0.28) calc(100% - 6px) 100%
  );
  transform: translateY(-50%);
}

.uplink-crosshair::after {
  left: 50%;
  top: 0;
  bottom: 0;
  width: 1px;
  background: linear-gradient(
    180deg,
    rgba(244, 246, 246, 0.28) 0 6px,
    transparent 6px calc(100% - 6px),
    rgba(244, 246, 246, 0.28) calc(100% - 6px) 100%
  );
  transform: translateX(-50%);
}

.uplink-axis {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  color: rgba(244, 246, 246, 0.28);
  font-size: 8px;
  font-variant-numeric: tabular-nums;
}

.uplink-axis-n { top: -18px; }
.uplink-axis-s { bottom: -18px; }

.uplink-arrow-clip {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  overflow: hidden;
}

.uplink-arrow {
  position: absolute;
  inset: 0;
  animation:
    uplink-enter 560ms 180ms cubic-bezier(0.16, 1, 0.3, 1) both,
    uplink-idle 4.2s 900ms cubic-bezier(0.45, 0.05, 0.55, 0.95) infinite;
}

.uplink-arrow.is-launching {
  animation: uplink-launch 500ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.uplink-shaft {
  position: absolute;
  left: calc(50% - 2px);
  top: 28%;
  width: 4px;
  height: 52%;
  background: var(--ark-paper);
}

.uplink-head {
  position: absolute;
  left: 50%;
  top: 20%;
  width: 36%;
  aspect-ratio: 1;
  border-top: 4px solid var(--ark-paper);
  border-left: 4px solid var(--ark-paper);
  transform: translateX(-50%) rotate(45deg);
}

.stage-telemetry {
  position: relative;
  z-index: 1;
  display: grid;
  gap: 8px;
  padding-top: 14px;
  border-top: 1px solid rgba(244, 246, 246, 0.14);
}

.telemetry-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 9px;
}

.telemetry-row span {
  color: rgba(244, 246, 246, 0.42);
}

.telemetry-row strong {
  color: rgba(244, 246, 246, 0.84);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.signal-meter {
  display: flex;
  align-items: flex-end;
  gap: 3px;
  height: 11px;
}

.signal-meter span {
  width: 3px;
  height: 100%;
  background: var(--ark-signal);
  transform-origin: center bottom;
  opacity: 0.65;
  animation: signal-bar-idle 3.2s cubic-bezier(0.4, 0, 0.2, 1) infinite;
}

.signal-meter span:nth-child(1) { animation-delay: 0s; --bar-min: 0.32; --bar-max: 0.72; }
.signal-meter span:nth-child(2) { animation-delay: -0.6s; --bar-min: 0.48; --bar-max: 0.96; }
.signal-meter span:nth-child(3) { animation-delay: -1.3s; --bar-min: 0.36; --bar-max: 0.84; }
.signal-meter span:nth-child(4) { animation-delay: -2.0s; --bar-min: 0.54; --bar-max: 1; }
.signal-meter span:nth-child(5) { animation-delay: -2.6s; --bar-min: 0.28; --bar-max: 0.68; }

.transfer-rail {
  position: relative;
  height: 2px;
  margin-top: 2px;
  overflow: hidden;
  background: rgba(244, 246, 246, 0.12);
}

.transfer-rail-pulse {
  position: absolute;
  inset: 0 auto 0 0;
  width: 38%;
  background: linear-gradient(90deg, transparent, rgba(24, 209, 255, 0.85), transparent);
  transform: translate3d(-120%, 0, 0);
  animation: transfer-rail-scan 3.4s cubic-bezier(0.37, 0, 0.63, 1) infinite;
}

.stage-caption-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 2px;
}

.stage-cursor {
  width: 6px;
  height: 10px;
  background: var(--ark-signal);
  animation: hud-cursor-step 1.6s steps(2, end) infinite;
}

.update-information {
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: hidden;
  display: grid;
  grid-template-rows: auto auto minmax(0, 1fr) auto;
  gap: clamp(12px, 1.6vw, 16px);
  padding: clamp(20px, 2.6vw, 32px) clamp(22px, 2.8vw, 34px);
}

.title-row {
  flex-shrink: 0;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
}

.eyebrow { margin: 0 0 6px; color: var(--ark-signal); font-size: 10px; }
h1, h2, h3, p { margin-block: 0; }

h1 {
  font: clamp(30px, 3.6vw, 48px) / 1.05 SourceHanSansCN-Heavy, sans-serif;
  letter-spacing: -0.04em;
  text-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
}

.version-badge {
  flex: 0 0 auto;
  min-width: 128px;
  padding: 10px 14px;
  color: var(--ark-ink);
  background: linear-gradient(180deg, #ffffff 0%, #e7ecee 100%);
  text-align: left;
  clip-path: polygon(0 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.9),
    0 10px 24px rgba(0, 0, 0, 0.42);
}

.version-badge span { display: block; margin-bottom: 3px; font-size: 9px; color: rgba(8, 10, 11, 0.65); }
.version-badge strong { font: 24px/1 Bender-Bold, Consolas, monospace; font-variant-numeric: tabular-nums; }

.summary-bar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
}

.summary {
  flex: 1 1 320px;
  color: var(--ark-muted);
  font: 13px/1.6 SourceHanSansCN-Regular, sans-serif;
  text-align: left;
}

.stat-pills {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.stat-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border: 1px solid rgba(244, 246, 246, 0.14);
  background: rgba(255, 255, 255, 0.03);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
  font-family: Bender-Bold, Consolas, monospace;
  font-size: 9px;
  letter-spacing: 0.1em;
}

.stat-pill em {
  font-style: normal;
  color: rgba(244, 246, 246, 0.56);
}

.stat-pill b {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--ark-paper);
}

.stat-pill.tone-signal {
  border-color: rgba(24, 209, 255, 0.28);
  background: rgba(24, 209, 255, 0.06);
}

.stat-pill.tone-signal em { color: var(--ark-signal); }

.stat-pill.tone-amber {
  border-color: rgba(255, 190, 79, 0.26);
  background: rgba(255, 190, 79, 0.06);
}

.stat-pill.tone-amber em { color: var(--ark-amber); }

.release-notes {
  min-height: 0;
  height: 100%;
  overflow: hidden;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  background: linear-gradient(180deg, rgba(2, 4, 6, 0.62) 0%, rgba(5, 7, 9, 0.44) 100%);
  border: 1px solid rgba(244, 246, 246, 0.13);
  box-shadow:
    inset 0 10px 24px rgba(0, 0, 0, 0.46),
    inset 0 1px 0 rgba(0, 0, 0, 0.72),
    0 1px 0 rgba(255, 255, 255, 0.06);
}

.notes-header {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 48px;
  padding: 9px 14px;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.04), rgba(255, 255, 255, 0.012));
  border-bottom: 1px solid rgba(244, 246, 246, 0.12);
}

.notes-header-title {
  display: flex;
  align-items: baseline;
  gap: 10px;
}

.notes-header span { display: block; color: var(--ark-signal); font-size: 8px; }
.notes-header h2 { margin-top: 0; font: 15px SourceHanSansCN-Bold, sans-serif; }

.notes-header-meta {
  display: flex;
  align-items: center;
  gap: 10px;
}

.notes-count-chip {
  padding: 2px 6px;
  border: 1px solid rgba(24, 209, 255, 0.24);
  background: rgba(24, 209, 255, 0.07);
  color: var(--ark-signal) !important;
  font-size: 9px !important;
  font-variant-numeric: tabular-nums;
}

.notes-header time {
  color: var(--ark-muted);
  font: 10px Bender-Bold, Consolas, monospace;
  font-variant-numeric: tabular-nums;
}

.notes-scroll {
  min-height: 0;
  height: 100%;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  padding: 10px 12px 12px;
  scrollbar-width: thin;
  scrollbar-color: var(--ark-signal) rgba(244, 246, 246, 0.08);
}

.notes-scroll:focus-visible,
.primary-action:focus-visible,
.secondary-action:focus-visible { outline: 2px solid var(--ark-signal); outline-offset: 3px; }
.notes-group + .notes-group { margin-top: 14px; }
.notes-group h3 { margin-bottom: 8px; color: var(--ark-signal); font: 11px Bender-Bold, Consolas, monospace; }
.notes-group ul { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; }

.notes-group li {
  position: relative;
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  padding: 9px 12px 9px 18px;
  background: linear-gradient(90deg, rgba(255, 255, 255, 0.036) 0%, rgba(255, 255, 255, 0.014) 100%);
  border: 1px solid rgba(244, 246, 246, 0.075);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04);
  color: rgba(244, 246, 246, 0.88);
  font: 13px/1.45 SourceHanSansCN-Regular, sans-serif;
  text-align: left;
  user-select: text;
  transition:
    color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    background-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    border-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 180ms cubic-bezier(0.22, 1, 0.36, 1),
    box-shadow 180ms cubic-bezier(0.22, 1, 0.36, 1);
  animation: note-slide-in 340ms var(--note-delay, 140ms) cubic-bezier(0.16, 1, 0.3, 1) both;
}

.notes-group li::before {
  content: '';
  position: absolute;
  top: 50%;
  left: 6px;
  width: 6px;
  height: 2px;
  background: var(--ark-signal);
  transform: translateY(-50%);
  transform-origin: left center;
  transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease;
}

.notes-group li:hover {
  color: var(--ark-paper);
  background: linear-gradient(90deg, rgba(24, 209, 255, 0.09) 0%, rgba(255, 255, 255, 0.035) 100%);
  border-color: rgba(24, 209, 255, 0.28);
  transform: translate3d(2px, 0, 0);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.09),
    0 6px 16px rgba(0, 0, 0, 0.26);
}

.notes-group li:hover::before {
  transform: translateY(-50%) scaleX(1.8);
}

.note-index {
  color: rgba(244, 246, 246, 0.28);
  font: 10px/1 Bender-Bold, Consolas, monospace;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.08em;
}

.notes-group li:hover .note-index {
  color: rgba(24, 209, 255, 0.72);
}

.note-body {
  min-width: 0;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.note-kind {
  flex: 0 0 auto;
  padding: 2px 5px;
  border: 1px solid rgba(244, 246, 246, 0.14);
  background: rgba(244, 246, 246, 0.05);
  color: rgba(244, 246, 246, 0.66);
  font: 9px/1.1 Bender-Bold, Consolas, monospace;
  letter-spacing: 0.08em;
}

.note-kind.tone-signal {
  border-color: rgba(24, 209, 255, 0.32);
  background: rgba(24, 209, 255, 0.11);
  color: var(--ark-signal);
}

.note-kind.tone-amber {
  border-color: rgba(255, 190, 79, 0.32);
  background: rgba(255, 190, 79, 0.11);
  color: var(--ark-amber);
}

.note-kind.tone-mint {
  border-color: rgba(77, 226, 180, 0.32);
  background: rgba(77, 226, 180, 0.11);
  color: var(--ark-mint);
}

.note-scope {
  flex: 0 0 auto;
  padding: 1px 5px;
  background: rgba(244, 246, 246, 0.06);
  color: rgba(244, 246, 246, 0.74);
  font: 11px/1.35 SourceHanSansCN-Bold, sans-serif;
}

.note-text {
  min-width: 0;
  overflow-wrap: anywhere;
}

.commit-tag {
  flex: 0 0 auto;
  justify-self: end;
  display: inline-block;
  padding: 2px 6px;
  border: 1px solid rgba(244, 246, 246, 0.11);
  background: rgba(8, 10, 11, 0.55);
  color: rgba(244, 246, 246, 0.4);
  font: 10.5px/1.3 Consolas, 'JetBrains Mono', 'Courier New', monospace;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.05em;
  transition: color 180ms ease, border-color 180ms ease, background-color 180ms ease;
}

.notes-group li:hover .commit-tag {
  color: rgba(244, 246, 246, 0.72);
  border-color: rgba(24, 209, 255, 0.32);
  background: rgba(24, 209, 255, 0.08);
}

.notes-empty { align-self: start; padding: 14px; color: var(--ark-muted); font: 13px/1.6 SourceHanSansCN-Regular, sans-serif; text-align: left; }
.update-actions {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.action-buttons {
  display: flex;
  align-items: center;
  gap: 12px;
}

.action-hint {
  color: rgba(244, 246, 246, 0.3);
  font: 9px/1 Bender-Bold, Consolas, monospace;
  letter-spacing: 0.14em;
}

.update-actions button {
  position: relative;
  overflow: hidden;
  min-height: 42px;
  padding: 0 18px;
  border-radius: 0;
  font: 13px SourceHanSansCN-Bold, sans-serif;
  cursor: pointer;
  transition:
    transform 150ms cubic-bezier(0.22, 1, 0.36, 1),
    background-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    border-color 180ms ease,
    box-shadow 200ms cubic-bezier(0.22, 1, 0.36, 1);
}

.update-actions button:hover { transform: translateY(-1px); }
.update-actions button:active { transform: scale(0.97); }

.update-page .primary-action {
  min-width: 188px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 28px;
  color: var(--ark-ink) !important;
  background: var(--ark-signal) !important;
  border: 1px solid var(--ark-signal) !important;
  clip-path: polygon(0 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.36);
}

.update-page .primary-action::after {
  content: '';
  position: absolute;
  inset: -40% auto -40% -55%;
  width: 44%;
  pointer-events: none;
  background: linear-gradient(
    110deg,
    transparent 0%,
    rgba(255, 255, 255, 0.14) 36%,
    rgba(255, 255, 255, 0.42) 50%,
    rgba(255, 255, 255, 0.14) 64%,
    transparent 100%
  );
  transform: translate3d(-120%, 0, 0) skewX(-18deg);
  transition: transform 480ms cubic-bezier(0.16, 1, 0.3, 1);
}

.update-page .primary-action:hover {
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.52),
    0 8px 24px rgba(24, 209, 255, 0.22);
}

.update-page .primary-action:hover::after {
  transform: translate3d(420%, 0, 0) skewX(-18deg);
}

.update-page .primary-action:active {
  transform: scale(0.97);
}

.primary-action-label,
.primary-action-arrow {
  position: relative;
  z-index: 1;
}

.primary-action-arrow {
  display: inline-block;
  transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1);
}

.update-page .primary-action:hover .primary-action-arrow {
  transform: translate3d(2px, -2px, 0);
}

.update-page .primary-action:active .primary-action-arrow {
  transform: translate3d(1px, -1px, 0);
}

.update-page .secondary-action {
  color: var(--ark-paper) !important;
  background: transparent !important;
  border: 1px solid rgba(244, 246, 246, 0.5) !important;
}

.update-page .secondary-action:hover { color: var(--ark-ink) !important; background: var(--ark-paper) !important; }

@keyframes backdrop-fade-in {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes backdrop-fade-out {
  to { opacity: 0; }
}

@keyframes panel-reveal {
  from { opacity: 0; transform: translateY(12px) scaleY(0.02); }
  to { opacity: 1; transform: none; }
}

@keyframes panel-close { to { opacity: 0; transform: scaleY(0.02); } }

@keyframes stage-glow-sweep {
  0% { transform: translate3d(-65%, 0, 0); opacity: 0; }
  12% { opacity: 1; }
  88% { opacity: 1; }
  100% { transform: translate3d(165%, 0, 0); opacity: 0; }
}

@keyframes status-beacon {
  0% { transform: scale(0.85); opacity: 0; }
  14% { opacity: 0.65; }
  62% { transform: scale(1.9); opacity: 0; }
  100% { transform: scale(1.9); opacity: 0; }
}

@keyframes uplink-radar-pulse {
  0% { transform: scale(0.76); opacity: 0; }
  14% { opacity: 0.42; }
  68% { transform: scale(1.16); opacity: 0; }
  100% { transform: scale(1.16); opacity: 0; }
}

@keyframes uplink-enter {
  from { opacity: 0; transform: translate3d(0, 26%, 0); }
  to { opacity: 1; transform: translate3d(0, 0, 0); }
}

@keyframes uplink-idle {
  0%, 100% { transform: translate3d(0, 0, 0); }
  50% { transform: translate3d(0, -3px, 0); }
}

@keyframes uplink-launch {
  0% { opacity: 1; transform: translate3d(0, 0, 0); }
  44% { opacity: 0; transform: translate3d(0, -105%, 0); }
  45% { opacity: 0; transform: translate3d(0, 105%, 0); }
  100% { opacity: 1; transform: translate3d(0, 0, 0); }
}

@keyframes signal-bar-idle {
  0%, 100% { transform: scaleY(var(--bar-min, 0.35)); opacity: 0.45; }
  50% { transform: scaleY(var(--bar-max, 0.9)); opacity: 0.92; }
}

@keyframes transfer-rail-scan {
  0% { transform: translate3d(-120%, 0, 0); opacity: 0; }
  15% { opacity: 1; }
  80% { opacity: 1; }
  100% { transform: translate3d(340%, 0, 0); opacity: 0; }
}

@keyframes hud-cursor-step {
  0%, 49% { opacity: 0.9; }
  50%, 100% { opacity: 0.14; }
}

@keyframes note-slide-in {
  from { opacity: 0; transform: translate3d(-10px, 0, 0); }
  to { opacity: 1; transform: translate3d(0, 0, 0); }
}

@media (max-width: 760px), (orientation: portrait) {
  .update-page { padding: 16px; }
  .update-panel-stage { height: calc(100vh - 32px); min-height: 0; }
  .update-panel-shell { transform: none !important; }
  .update-panel { height: 100%; min-height: 0; }
  .update-header { height: 60px; }
  .status-lockup { display: none; }
  .update-layout {
    grid-template-columns: 1fr;
    grid-template-rows: 72px minmax(0, 1fr);
  }
  .signal-stage {
    display: flex;
    align-items: center;
    border-right: 0;
    border-bottom: 1px solid var(--ark-rule);
    padding: 0 22px;
  }
  .stage-channel,
  .stage-center,
  .stage-telemetry,
  .stage-watermark { display: none; }
  .signal-stage::before { content: 'UPDATE CHANNEL'; position: absolute; top: 50%; right: 22px; color: rgba(244, 246, 246, 0.26); font: 22px Bender-Bold, Consolas, monospace; transform: translateY(-50%); }
  .update-information { gap: 14px; padding: 20px; }
  .title-row { align-items: start; }
  h1 { font-size: clamp(28px, 8vw, 40px); }
  .version-badge { min-width: 104px; }
  .summary-bar { display: none; }
  .notes-group li { grid-template-columns: 20px minmax(0, 1fr); }
  .commit-tag { grid-column: 2; justify-self: start; }
  .action-hint { display: none; }
}

@media (max-width: 480px) {
  .brand-lockup img { width: 32px; height: 32px; }
  .version-badge { min-width: 90px; padding: 9px 10px; }
  .version-badge strong { font-size: 19px; }
  .update-actions { align-items: stretch; flex-direction: column; }
  .action-buttons { width: 100%; flex-direction: column; align-items: stretch; }
  .update-actions button { width: 100%; }
}

@media (max-height: 640px) {
  .update-page { padding: 16px; }
  .update-panel-stage { height: calc(100vh - 32px); min-height: 0; }
  .update-panel { height: 100%; min-height: 0; }
  .update-header { height: 56px; }
  .signal-stage { padding: 16px 18px 18px; gap: 10px; }
  .uplink-mark { width: 120px; }
  .update-information { gap: 10px; padding: 16px 22px; }
  .notes-header { min-height: 42px; padding: 7px 12px; }
  .summary-bar { display: none; }
}

@media (prefers-reduced-motion: reduce) {
  .update-panel-shell { transform: none; transition: none; }
  .panel-specular { display: none; }
  .update-page,
  .update-page-close,
  .update-panel,
  .update-panel-close,
  .uplink-arrow,
  .notes-group li { animation-duration: 1ms; animation-delay: 0ms; }
  .stage-sweep::before,
  .status-dot::after,
  .uplink-ripple,
  .signal-meter span,
  .transfer-rail-pulse,
  .stage-cursor { animation: none; }
  .stage-sweep::before,
  .status-dot::after,
  .uplink-ripple { opacity: 0; }
  .update-actions button,
  .update-page .primary-action::after,
  .primary-action-arrow,
  .notes-group li,
  .notes-group li::before,
  .commit-tag { transition: none; }
  .update-actions button:hover,
  .update-actions button:active,
  .notes-group li:hover,
  .update-page .primary-action:hover .primary-action-arrow { transform: none; }
}
</style>
