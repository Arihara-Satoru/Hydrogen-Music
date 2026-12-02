import { computed, onScopeDispose, shallowRef, watch } from 'vue';
import { getFuriganaLines } from '../utils/lyricFurigana.js';

const CACHE_LIMIT = 20;
const WORKER_TIMEOUT_MS = 30000;
const WORKER_IDLE_MS = 10000;
const cache = new Map();

export function useLyricFurigana(rows, enabled, visible) {
    const result = shallowRef(null);
    let worker;
    let timer;
    let requestId = 0;
    let pending;

    function stopWorker() {
        clearTimeout(timer);
        pending = null;
        worker?.terminate();
        worker = null;
    }

    function getWorker() {
        if (worker) return worker;
        worker = new Worker(new URL('../utils/lyricFurigana.worker.js', import.meta.url), { type: 'module' });
        worker.onerror = stopWorker;
        worker.onmessageerror = stopWorker;
        worker.onmessage = ({ data: { id, annotations, error } }) => {
            if (!pending || id !== pending.id) return;
            if (error) {
                stopWorker();
                return;
            }
            const { key, source } = pending;
            const readings = new Map(annotations);
            cache.set(key, readings);
            if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
            if (rows.value === source) result.value = { source, readings };
            pending = null;
            clearTimeout(timer);
            timer = setTimeout(stopWorker, WORKER_IDLE_MS);
        };
        return worker;
    }

    watch([rows, enabled, visible], ([source, active, shown]) => {
        if (result.value && result.value.source !== source) result.value = null;
        if (!active) {
            stopWorker();
            result.value = null;
            return;
        }
        if (!shown) {
            stopWorker();
            return;
        }
        if (!source?.length || result.value?.source === source || pending?.source === source) return;

        const lines = getFuriganaLines(source);
        if (!lines.length) return;
        const key = JSON.stringify(lines);
        if (cache.has(key)) {
            const readings = cache.get(key);
            cache.delete(key);
            cache.set(key, readings);
            result.value = { source, readings };
            pending = null;
            if (worker) {
                clearTimeout(timer);
                timer = setTimeout(stopWorker, WORKER_IDLE_MS);
            }
            return;
        }

        try {
            const id = ++requestId;
            pending = { id, key, source };
            getWorker().postMessage({ id, lines });
            clearTimeout(timer);
            timer = setTimeout(stopWorker, WORKER_TIMEOUT_MS);
        } catch {
            stopWorker();
        }
    }, { immediate: true });

    onScopeDispose(stopWorker);

    return computed(() => {
        const current = result.value;
        if (!enabled.value || !current || current.source !== rows.value) return null;
        return current.readings.size ? current.readings : null;
    });
}
