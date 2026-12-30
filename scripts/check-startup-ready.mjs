import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const home = readFileSync(new URL('../src/views/HomePage.vue', import.meta.url), 'utf8')
const code = home.slice(home.indexOf('  const homeElement'), home.indexOf('  const userStore'))
let ready
let notifications = 0
let releaseImage
const image = new Promise(resolve => { releaseImage = resolve })
vm.runInNewContext(code, {
  ref: () => ({ value: { querySelectorAll: () => [
    { getAttribute: () => 'cover.jpg', decode: () => image },
    { getAttribute: () => 'broken.jpg', decode: () => Promise.reject(new Error('image failed')) },
    { getAttribute: () => '', decode: () => { throw Error('Lazy image must not block startup') } },
  ] } }),
  provide: (_key, callback) => { ready = callback },
  nextTick: async () => {},
  window: { windowApi: { notifyStartupReady: () => notifications++ } },
})
for (const section of ['songs', '0', 'banner', '2', '1']) await ready(section)
assert.equal(notifications, 0, 'Wait for every section, regardless of completion order')
await ready('songs')
assert.equal(notifications, 0, 'Duplicate completion must not release startup')
const finished = ready('3')
await Promise.resolve()
assert.equal(notifications, 0, 'Wait for image decoding after data is ready')
releaseImage()
await finished
assert.equal(notifications, 1, 'Broken images must not prevent startup')
await ready('3')
assert.equal(notifications, 1, 'Notify only once')

const background = readFileSync(new URL('../background.js', import.meta.url), 'utf8')
const handler = background.slice(background.indexOf('  const onStartupReady ='), background.indexOf('  win.webContents.on("render-process-gone"'))
const sender = {}
let listener
let shows = 0
vm.runInNewContext(handler, {
  win: { webContents: sender, once: () => {} },
  ipcMain: { on: (_event, callback) => { listener = callback } },
  showMainWindow: () => shows++,
})
listener({ sender: {} })
assert.equal(shows, 0, 'Ignore other renderer windows')
listener({ sender })
assert.equal(shows, 1, 'Only the main renderer can release startup')
assert.ok(background.includes('}, 30000);'), 'Keep a bounded startup fallback')

const splash = readFileSync(new URL('../splash.js', import.meta.url), 'utf8')
const progress = { style: {}, appendChild() {} }
const motion = { matches: false }
const window = { location: { search: '' }, matchMedia: () => motion, addEventListener() {} }
let reveal
const pulseEnd = new Promise(resolve => { reveal = resolve })
const pulse = { getAnimations: () => [{ finished: pulseEnd }] }
const unfold = Promise.withResolvers()
const sleeve = { getAnimations: () => [{ animationName: 'unfold', finished: unfold.promise }] }
const classes = new Set()
const document = {
  documentElement: { classList: classes },
  querySelector: selector => ({ '.pulse': pulse, '.sleeve': sleeve })[selector] || progress,
  createElementNS: () => ({ setAttribute() {} }),
}
vm.runInNewContext(splash, { document, window, URLSearchParams })
window.setSplashStatus('Loading', 82)
window.setSplashStatus('Stale', 38)
assert.equal(progress.style.transform, 'scaleX(0.82)')
const transition = window.finishSplash()
assert.equal(window.finishSplash(), transition, 'Finish only once')
assert.equal(await Promise.race([transition, 'waiting']), 'waiting', 'Let the light pass before revealing the app')
assert.equal(classes.has('is-revealing'), false)
reveal()
await new Promise(setImmediate)
assert.ok(classes.has('is-revealing'))
assert.equal(await Promise.race([transition, 'painting']), 'painting', 'Keep the live splash until the reveal finishes')
unfold.resolve()
await transition
window.setSplashStatus('Late', 90)
assert.equal(progress.style.transform, 'scaleX(1)')
assert.equal(progress.style.transition, 'none')
motion.matches = true
classes.clear()
sleeve.getAnimations = () => { throw Error('Reduced motion must not wait on the reveal') }
vm.runInNewContext(splash, { document, window, URLSearchParams })
assert.equal(await window.finishSplash(), undefined, 'No handoff animation in reduced motion')
assert.ok(classes.has('is-revealing'), 'Reduced motion must also uncover the settings preview')

const themed = readFileSync(new URL('../splash-theme.js', import.meta.url), 'utf8')
const leave = Promise.withResolvers()
motion.matches = false
document.documentElement.dataset = {}
document.documentElement.style = { setProperty() {} }
document.querySelectorAll = () => []
progress.getAnimations = () => [{ finished: leave.promise }]
vm.runInNewContext(themed, { document, window, URLSearchParams, requestAnimationFrame: fn => fn() })
const leaving = window.finishSplash()
assert.equal(await Promise.race([leaving, 'playing']), 'playing', 'Wait for the theme animation, not a fixed delay')
leave.reject(new Error('Animation cancelled'))
assert.equal(await leaving, undefined, 'Cancelling a theme must release the splash view')
console.log('Startup readiness checks passed')
