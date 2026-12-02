const hasKanji = /[\p{Script=Han}々]/u;
const kanaGroup = /^[ぁ-ゖゝゞー]+$/u;

export const FURIGANA_SIZE = { min: 10, max: 32, default: 14 };

export function normalizeFuriganaSize(value) {
    const size = typeof value === 'number' || (typeof value === 'string' && value.trim())
        ? Number(value)
        : NaN;
    if (!Number.isFinite(size)) return FURIGANA_SIZE.default;
    return Math.max(FURIGANA_SIZE.min, Math.min(FURIGANA_SIZE.max, Math.round(size)));
}

export function getFuriganaLines(rows) {
    const lines = [...new Set(rows.map(row => row.lyric).filter(Boolean))];
    // Han alone cannot distinguish Chinese from Japanese. Look for kana in the original track.
    if (!lines.some(line => /[ぁ-ゖ]/.test(line) || (hasKanji.test(line) && /[ァ-ヺｦ-ﾟ]{2}/.test(line)))) {
        return [];
    }
    return lines.filter(line => hasKanji.test(line));
}

function toHiragana(text) {
    return text.normalize('NFKC').replace(/[ァ-ヶヽヾ]/g, char => String.fromCharCode(char.charCodeAt(0) - 0x60));
}

function alignReading(surface, reading) {
    if (!reading || !hasKanji.test(surface)) return null;
    const kanaReading = toHiragana(reading);
    if (!kanaGroup.test(kanaReading)) return null;

    // Use the kana already printed in the word as alignment anchors (e.g. 映っ: ウツッ → 映[うつ]っ).
    const parts = surface.split(/([\p{Script=Han}々]+)/u).filter(Boolean);
    const groups = parts.map(text => hasKanji.test(text));
    const anchors = parts.map((text, i) => groups[i] ? '' : toHiragana(text));
    if (anchors.some((text, i) => !groups[i] && !kanaGroup.test(text))) return null;
    if (parts.length > 7 || kanaReading.length > 48) return null;

    const match = quantifier => new RegExp(`^${anchors.map((anchor, i) => groups[i] ? `(.${quantifier})` : anchor).join('')}$`).exec(kanaReading);
    const shortest = match('+?');
    if (!shortest) return null;
    const longest = match('+');
    if (shortest.some((text, i) => text !== longest[i])) return null;

    let groupIndex = 1;
    return parts.map((text, i) => groups[i] ? { text, reading: shortest[groupIndex++] } : { text });
}

export function annotateLyricLine(line, tokens) {
    if (tokens.map(token => token.surface_form).join('') !== line) return null;
    const segments = [];
    let annotated = false;
    for (const { surface_form: surface, reading } of tokens) {
        const parts = alignReading(surface, reading);
        if (parts) annotated = true;
        for (const part of parts || [{ text: surface }]) {
            const previous = segments[segments.length - 1];
            if (!part.reading && previous && !previous.reading) previous.text += part.text;
            else segments.push(part);
        }
    }
    return annotated ? segments : null;
}
