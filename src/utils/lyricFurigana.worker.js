import DictionaryLoader from '@sglkc/kuromoji/src/loader/DictionaryLoader.js';
import Tokenizer from '@sglkc/kuromoji/src/Tokenizer.js';
import base from '@sglkc/kuromoji/dict/base.dat.gz?url&no-inline';
import check from '@sglkc/kuromoji/dict/check.dat.gz?url&no-inline';
import costs from '@sglkc/kuromoji/dict/cc.dat.gz?url&no-inline';
import tokenInfo from '@sglkc/kuromoji/dict/tid.dat.gz?url&no-inline';
import tokenMap from '@sglkc/kuromoji/dict/tid_map.dat.gz?url&no-inline';
import tokenPos from '@sglkc/kuromoji/dict/tid_pos.dat.gz?url&no-inline';
import unknown from '@sglkc/kuromoji/dict/unk.dat.gz?url&no-inline';
import unknownChar from '@sglkc/kuromoji/dict/unk_char.dat.gz?url&no-inline';
import unknownCompat from '@sglkc/kuromoji/dict/unk_compat.dat.gz?url&no-inline';
import unknownInvoke from '@sglkc/kuromoji/dict/unk_invoke.dat.gz?url&no-inline';
import unknownMap from '@sglkc/kuromoji/dict/unk_map.dat.gz?url&no-inline';
import unknownPos from '@sglkc/kuromoji/dict/unk_pos.dat.gz?url&no-inline';
import { annotateLyricLine } from './lyricFurigana.js';

const dictionaryUrls = {
    'base.dat.gz': base,
    'check.dat.gz': check,
    'cc.dat.gz': costs,
    'tid.dat.gz': tokenInfo,
    'tid_map.dat.gz': tokenMap,
    'tid_pos.dat.gz': tokenPos,
    'unk.dat.gz': unknown,
    'unk_char.dat.gz': unknownChar,
    'unk_compat.dat.gz': unknownCompat,
    'unk_invoke.dat.gz': unknownInvoke,
    'unk_map.dat.gz': unknownMap,
    'unk_pos.dat.gz': unknownPos,
};

async function unpackDictionary(url) {
    // XHR supports both the Vite server and Electron's bundled file:// assets.
    const dictionary = await new Promise((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open('GET', url);
        request.responseType = 'blob';
        request.onload = () => {
            if (request.response?.size && (request.status === 200 || request.status === 0)) resolve(request.response);
            else reject(new Error(`Dictionary unavailable: ${url}`));
        };
        request.onerror = () => reject(new Error(`Dictionary unavailable: ${url}`));
        request.send();
    });
    // Vite can serve .gz files with Content-Encoding: gzip; Chromium has already decoded those.
    const header = new Uint8Array(await dictionary.slice(0, 2).arrayBuffer());
    if (header[0] !== 0x1f || header[1] !== 0x8b) return dictionary.arrayBuffer();
    const stream = dictionary.stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).arrayBuffer();
}

function loadTokenizer() {
    const loader = new DictionaryLoader('');
    loader.loadArrayBuffer = (file, callback) => {
        unpackDictionary(dictionaryUrls[file.slice(1)]).then(buffer => callback(null, buffer), callback);
    };
    return new Promise((resolve, reject) => {
        loader.load((error, dictionary) => {
            if (error) reject(error);
            else resolve(new Tokenizer(dictionary));
        });
    });
}

let tokenizerPromise;
let latestId;
self.onmessage = async ({ data: { id, lines } }) => {
    latestId = id;
    try {
        tokenizerPromise ||= loadTokenizer();
        const tokenizer = await tokenizerPromise;
        if (latestId !== id) return;
        const annotations = [];
        for (const line of lines) {
            const segments = annotateLyricLine(line, tokenizer.tokenize(line));
            if (segments) annotations.push([line, segments]);
        }
        self.postMessage({ id, annotations });
    } catch (error) {
        if (latestId === id) self.postMessage({ id, error: String(error) });
    }
};
