export function clampPercentage(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return 0;
    return Math.min(100, Math.max(0, number));
}

export function normalizeLyricWords(words, lyricText) {
    if (!Array.isArray(words) || !words.length) return [];
    const normalized = [];
    for (const word of words) {
        const text = typeof word?.text === 'string' ? word.text : '';
        const startTime = Number(word?.startTime);
        const duration = Number(word?.duration);
        if (!text || !Number.isFinite(startTime) || startTime < 0 || !Number.isFinite(duration) || duration < 0 ||
            (normalized.length && startTime < normalized[normalized.length - 1].startTime)) return [];
        normalized.push({ text, startTime, duration });
    }
    return normalized.map(word => word.text).join('') === String(lyricText || '').trim() ? normalized : [];
}

export function resolveDesktopLyricLine(row, type = 'auto') {
    if (!row) return { text: '—', words: [] };
    const words = normalizeLyricWords(row.words, row.lyric);
    const fields = type === 'original' || (type === 'auto' && words.length)
        ? ['lyric', 'tlyric', 'rlyric']
        : type === 'roma' ? ['rlyric', 'lyric', 'tlyric'] : ['tlyric', 'lyric', 'rlyric'];
    const field = fields.find(key => String(row[key] || '').trim());
    return { text: field ? String(row[field]).trim() : '—', words: field === 'lyric' ? words : [] };
}

export function calculateLyricWordProgress(word, currentTime) {
    const start = Number(word?.startTime);
    const duration = Number(word?.duration);
    const now = Number(currentTime);
    if (!Number.isFinite(start) || !Number.isFinite(duration) || !Number.isFinite(now) || now < start) return 0;
    return duration > 0 ? clampPercentage(((now - start) / duration) * 100) : 100;
}

const cjkCharacter = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function buildDesktopLyricGlyphs(words) {
    const ends = words.map(word => word.startTime + word.duration);
    const floatStarts = [...ends];
    const floatDurations = ends.map((end, i) => {
        const previousGap = i > 0 ? Math.abs(end - ends[i - 1]) : Infinity;
        const nextGap = i + 1 < words.length ? Math.abs(ends[i + 1] - end) : Infinity;
        const cadence = words.length > 1 ? Math.min(previousGap, nextGap) : words[i].duration;
        return Math.min(0.34, 0.13 + cadence * 0.27);
    });
    const canPair = word => word.duration <= 0.22 && word.text.trim().length > 0;
    for (let i = 0; i + 1 < words.length; i += 1) {
        const gapMs = Math.round((ends[i + 1] - ends[i]) * 1000);
        if (gapMs < 0 || gapMs > 120 || !canPair(words[i]) || !canPair(words[i + 1])) continue;
        // Let both words finish before they lift. Never chain more than two.
        floatStarts[i] = floatStarts[i + 1] = Math.max(ends[i], ends[i + 1]);
        floatDurations[i] = floatDurations[i + 1] = Math.min(floatDurations[i], floatDurations[i + 1]);
        i += 1;
    }

    let index = 0;
    return words.flatMap((word, wordIndex) => {
        // Keep untimed letters inside a Latin word together for shaping and wrapping.
        const pieces = cjkCharacter.test(word.text)
            ? Array.from(graphemes.segment(word.text), part => part.segment)
            : [word.text];
        return pieces.map((text, part) => {
            const i = index++;
            const direction = i % 2 ? 1 : -1;
            return {
                text, word, part, parts: pieces.length,
                end: ends[wordIndex],
                floatStart: floatStarts[wordIndex],
                floatDuration: floatDurations[wordIndex],
                x: direction * (2 + (i * 5 % 7)),
                y: -(9 + Math.random() * 17),
                angle: direction * (1 + Math.random() * 11),
            };
        });
    });
}

export function calculateDesktopLyricFloat(glyph, time, motionStart) {
    if (time < glyph.end) return 0;
    if (glyph.end <= motionStart) return 1;
    return Math.min(1, Math.max(0, (time - glyph.floatStart) / glyph.floatDuration));
}

export function interpolateLyricTime(snapshot, timestamp, playing, duration = 0) {
    const base = Math.max(0, Number(snapshot?.currentTime) || 0);
    const elapsed = playing && snapshot?.advancing !== false
        ? Math.min(0.6, Math.max(0, (timestamp - snapshot.receivedAt) / 1000))
        : 0;
    const rate = Number(snapshot?.playbackRate);
    const time = base + elapsed * (Number.isFinite(rate) && rate > 0 ? rate : 1);
    return duration > 0 ? Math.min(duration, time) : time;
}

export function calculateLyricLineProgress(lines, index, currentTime, duration = 0) {
    if (!Array.isArray(lines) || !Number.isInteger(index) || index < 0 || index >= lines.length) {
        return 0;
    }

    const start = Number(lines[index]?.time);
    const now = Number(currentTime);
    if (!Number.isFinite(start) || !Number.isFinite(now) || now <= start) return 0;

    let end = 0;
    for (let nextIndex = index + 1; nextIndex < lines.length; nextIndex += 1) {
        const candidate = Number(lines[nextIndex]?.time);
        if (Number.isFinite(candidate) && candidate > start) {
            end = candidate;
            break;
        }
    }

    const trackEnd = Number(duration);
    if (!end && Number.isFinite(trackEnd) && trackEnd > start) end = trackEnd;

    // ponytail: a four-second tail is only a missing-duration fallback; remove it once every sender guarantees duration.
    if (!end) end = start + 4;

    return clampPercentage(((now - start) / (end - start)) * 100);
}

if (globalThis.process?.argv?.[1]?.replaceAll('\\', '/').endsWith('/desktopLyricTiming.mjs')) {
    const rows = [{ time: 10 }, { time: 10 }, { time: 14 }];
    const checks = [
        [calculateLyricLineProgress(rows, 0, 12, 30), 50, 'skips duplicate timestamps'],
        [calculateLyricLineProgress(rows, 2, 16, 18), 50, 'uses duration for the final line'],
        [calculateLyricLineProgress(rows, -1, 12, 30), 0, 'rejects invalid indices'],
        [clampPercentage(140), 100, 'clamps percentages'],
    ];

    for (const [actual, expected, label] of checks) {
        if (actual !== expected) throw new Error(`${label}: expected ${expected}, received ${actual}`);
    }

    console.log('desktop lyric timing self-check passed');
}
