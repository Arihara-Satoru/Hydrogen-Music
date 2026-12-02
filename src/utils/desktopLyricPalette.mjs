function luminance([red, green, blue]) {
    const linear = [red, green, blue].map(value => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

function contrast(first, second) {
    const a = luminance(first);
    const b = luminance(second);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function softContrast(color) {
    const dark = [24, 24, 26];
    const light = [248, 248, 244];
    const soft = contrast(color, dark) >= contrast(color, light) ? dark : light;
    if (contrast(color, soft) >= 4.5) return soft;
    return contrast(color, [0, 0, 0]) >= 4.5 ? [0, 0, 0] : [255, 255, 255];
}

const cssColor = rgb => `#${rgb.map(channel => channel.toString(16).padStart(2, '0')).join('')}`;

export function getDesktopLyricPalette(pixels) {
    const buckets = new Map();
    let opaqueCount = 0;
    for (let index = 0; index + 3 < pixels.length; index += 4) {
        if (pixels[index + 3] < 192) continue;
        const red = pixels[index];
        const green = pixels[index + 1];
        const blue = pixels[index + 2];
        const key = (red >> 5) * 64 + (green >> 5) * 8 + (blue >> 5);
        let bucket = buckets.get(key);
        if (!bucket) {
            bucket = { count: 0, red: 0, green: 0, blue: 0 };
            buckets.set(key, bucket);
        }
        bucket.count += 1;
        bucket.red += red;
        bucket.green += green;
        bucket.blue += blue;
        opaqueCount += 1;
    }
    if (!opaqueCount) return null;

    const ranked = [...buckets.values()].sort((a, b) => b.count - a.count);
    const colors = ranked.slice(0, 16)
        .filter(bucket => bucket.count >= Math.min(opaqueCount * 0.02, ranked[0].count))
        .map(({ red, green, blue, count }) => [red, green, blue].map(value => Math.round(value / count)));

    // Choose the strongest readable contrast among representative colors, not stray pixels.
    let highlight = colors[0];
    let background = softContrast(highlight);
    let best = 0;
    for (let first = 0; first < colors.length; first += 1) {
        for (let second = first + 1; second < colors.length; second += 1) {
            const ratio = contrast(colors[first], colors[second]);
            if (ratio >= 4.5 && ratio > best) {
                best = ratio;
                highlight = colors[first];
                background = colors[second];
            }
        }
    }

    const text = softContrast(background);
    const muted = text.map((channel, index) => Math.round(channel * 0.75 + background[index] * 0.25));
    return {
        highlight: cssColor(highlight),
        background: cssColor(background),
        text: cssColor(contrast(muted, background) >= 4.5 ? muted : text),
    };
}

export async function extractDesktopLyricPalette(source, signal) {
    const image = new Image();
    image.src = source;
    const cancel = () => image.removeAttribute('src');
    signal.addEventListener('abort', cancel, { once: true });
    try {
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 48;
        const context = canvas.getContext('2d');
        if (!context) return null;
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return getDesktopLyricPalette(context.getImageData(0, 0, canvas.width, canvas.height).data);
    } finally {
        signal.removeEventListener('abort', cancel);
    }
}
