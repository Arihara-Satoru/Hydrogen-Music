// Verify the actual lyric component/worker in Vite dev and in a production file:// window.
const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const root = path.resolve(__dirname, '..');
const fixturePath = 'scripts/fixtures/lyric-furigana.html';
app.on('window-all-closed', () => {});

async function checkWindow(load) {
    const win = new BrowserWindow({ show: false, width: 900, height: 720,
        webPreferences: { offscreen: true, backgroundThrottling: false, webSecurity: false } });
    win.webContents.on('console-message', ({ level, message }) => {
        if (level === 'error') console.error(message);
    });
    try {
        await load(win);
        const result = await win.webContents.executeJavaScript(`(async () => {
            const waitFor = async (read, label) => {
                const deadline = performance.now() + 12000;
                while (!read()) {
                    if (performance.now() > deadline || window.fixtureError || window.workerErrors?.length) {
                        throw new Error(label + ': ' + (window.fixtureError || JSON.stringify(window.workerErrors)));
                    }
                    await new Promise(resolve => setTimeout(resolve, 20));
                }
            };
            await waitFor(() => window.fixture?.update, 'fixture did not mount');
            await fixture.update({ enabled: false });
            const plain = document.querySelector('.original');
            const plainHeight = plain.offsetHeight;
            const defaultOff = !plain.querySelector('ruby') && workerStarts === 0;
            await fixture.update({ shown: false });
            const hidden = workerStarts === 0;
            await fixture.update({ track: 'chinese' });
            const chineseSkipped = workerStarts === 0 && !plain.querySelector('ruby') && !document.querySelector('.furigana-toggle');
            await fixture.update({ enabled: false });
            const toggle = document.querySelector('.song-control .furigana-toggle');
            const romaToggle = document.querySelector('.song-control [data-tour="player-roma"]');
            const sidebarOrder = toggle.getBoundingClientRect().bottom <= romaToggle.getBoundingClientRect().top;
            const rubyIcon = toggle.querySelector('svg');
            const romaIcon = romaToggle.querySelector('svg');
            const matchingGlyphs = romaIcon.textContent.trim() === '音'
                && romaIcon.querySelector('rect').isEqualNode(rubyIcon.querySelector('rect'))
                && getComputedStyle(romaIcon.querySelector('text')).font === getComputedStyle(rubyIcon.querySelector('text')).font
                && romaIcon.getBoundingClientRect().width === rubyIcon.getBoundingClientRect().width;
            romaToggle.click();
            await waitFor(() => document.querySelector('.roma'), '音译歌词 did not show');
            const romaEnabled = romaToggle.getAttribute('aria-pressed') === 'true';
            romaToggle.click();
            await waitFor(() => !document.querySelector('.roma'), '音译歌词 did not hide');
            const romaToggled = romaEnabled && romaToggle.getAttribute('aria-pressed') === 'false';
            const started = performance.now();
            toggle.click();
            await waitFor(() => plain.querySelectorAll('rt').length === 2, 'worker did not return readings');
            const firstLoadMs = Math.round(performance.now() - started);
            const readings = [...plain.querySelectorAll('ruby')].map(el => [el.firstChild.textContent, el.querySelector('rt').textContent]);
            const rubyHeight = plain.offsetHeight;
            const translated = document.querySelector('.trans').textContent;
            const readingSize = () => getComputedStyle(plain.querySelector('rt')).fontSize;
            const defaultSize = readingSize();
            await fixture.showSettings(true);
            const sizeInput = document.querySelector('#furigana-size');
            await waitFor(() => sizeInput.value === '14', 'default size not shown in Settings');
            const sizeInputBounds = sizeInput.getBoundingClientRect();
            const sharedSizeFields = ['lyricSize', 'tlyricSize', 'rlyricSize', 'furiganaSize'].every(name => {
                const input = document.querySelector('.settings-page input[name="' + name + '"]');
                const bounds = input.getBoundingClientRect();
                return input.type === 'text' && input.labels.length === 1 && bounds.left === sizeInputBounds.left
                    && bounds.width === sizeInputBounds.width && getComputedStyle(input).textAlign === 'center';
            });
            sizeInput.value = '22';
            sizeInput.dispatchEvent(new Event('input', { bubbles: true }));
            document.querySelector('.settings-page .save').click();
            await waitFor(() => readingSize() === '22px', 'saved size not applied to the ruby text');
            const savesSize = fixture.getSavedFuriganaSize() === 22 && plain.offsetHeight > rubyHeight && workerStarts === 1
                && getComputedStyle(plain).fontSize === '24px' && getComputedStyle(document.querySelector('.trans')).fontSize === '16px';
            await fixture.showSettings(false);
            await fixture.showSettings(true);
            await waitFor(() => document.querySelector('#furigana-size')?.value === '22', 'saved size not restored in Settings');
            sizeInput.value = '100';
            sizeInput.dispatchEvent(new Event('input', { bubbles: true }));
            document.querySelector('.settings-page .save').click();
            await waitFor(() => readingSize() === '32px', 'saved size not limited to the maximum');
            const clampsSize = fixture.getSavedFuriganaSize() === 32;
            await fixture.showSettings(false);
            const toggledOn = toggle.getAttribute('aria-pressed') === 'true' && !document.querySelector('.roma');
            toggle.click();
            await waitFor(() => !plain.querySelector('ruby'), 'sidebar toggle did not hide readings');
            const turnedOff = toggle.getAttribute('aria-pressed') === 'false';
            toggle.click();
            await waitFor(() => plain.querySelectorAll('rt').length === 2, 'cached readings did not return');
            const cached = workerStarts === 1;
            await fixture.update({ track: 'japanese-no-roma' });
            const withoutRoma = !!document.querySelector('.furigana-toggle') && !romaToggle.getClientRects().length
                && plain.querySelectorAll('rt').length === 2;
            await fixture.update({ track: 'chinese' });
            const switched = !plain.querySelector('ruby') && plain.textContent === '明天见';
            return { defaultOff, hidden, chineseSkipped, sidebarOrder, matchingGlyphs, romaToggled, switched, toggledOn, turnedOff, cached,
                withoutRoma, sharedSizeFields, savesSize, clampsSize, defaultSize, readings, translated, plainHeight, rubyHeight, firstLoadMs };
        })()`);
        for (const key of ['defaultOff', 'hidden', 'chineseSkipped', 'sidebarOrder', 'matchingGlyphs', 'romaToggled', 'switched', 'toggledOn', 'turnedOff', 'cached', 'withoutRoma', 'sharedSizeFields', 'savesSize', 'clampsSize']) {
            assert.equal(result[key], true, key);
        }
        assert.deepEqual(result.readings, [['目', 'め'], ['映', 'うつ']]);
        assert.equal(result.translated, '映在你眼中的我');
        assert.equal(result.defaultSize, '14px');
        assert.ok(result.rubyHeight > result.plainHeight, 'annotation must reserve vertical space');
        console.log(`Furigana first render: ${result.firstLoadMs} ms`);
    } finally {
        win.destroy();
    }
}

app.whenReady().then(async () => {
    let server;
    let outDir;
    let exitCode = 0;
    try {
        const { build, createServer } = await import('vite');
        server = await createServer({ root, server: { host: '127.0.0.1', port: 0, hmr: false } });
        await server.listen();
        await checkWindow(win => win.loadURL(`http://127.0.0.1:${server.httpServer.address().port}/${fixturePath}`));
        outDir = await mkdtemp(path.join(app.getPath('temp'), 'hydrogen-furigana-'));
        await build({ root, logLevel: 'warn', build: { outDir, emptyOutDir: true,
            rolldownOptions: { input: path.join(root, fixturePath) } } });
        await checkWindow(win => win.loadFile(path.join(outDir, fixturePath)));
    } catch (error) {
        console.error(error);
        exitCode = 1;
    } finally {
        try {
            await server?.close();
            if (outDir) await rm(outDir, { recursive: true, force: true, maxRetries: 3 });
        } catch (error) {
            console.error(error);
            exitCode = 1;
        }
        app.exit(exitCode);
    }
});
