import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createContext, SourceTextModule, SyntheticModule } from 'node:vm'

const context = createContext({ console })
const calls = []
let respond
const dependency = new SyntheticModule(['default'], function () {
    this.setExport('default', config => {
        calls.push(config)
        return respond(config)
    })
}, { context })
const module = new SourceTextModule(await readFile('src/api/other.js', 'utf8'), { context })
await module.link(specifier => {
    assert.equal(specifier, '../utils/request')
    return dependency
})
await module.evaluate()
const { getBanner } = module.namespace

respond = async () => ({ status: 1, data: { data: [
    { id: 23, code: 'http://adsfile.bssdlbig.kugou.com/banner.jpg?token=abc', jump_type: 7, url: 'https://www.kugou.com/hifi/', title: 'HiFi' },
    { code: 200, img: 'https://imge.kugou.com/{size}/cover.jpg' },
    null, { code: 200 }, { img_url: 'javascript:alert(1)' },
] } })
let result = await getBanner()
assert.equal(calls.length, 1, 'Healthy PC source does not request the fallback')
assert.equal(result.banners.length, 2, 'Ignore malformed entries and non-image code fields')
assert.equal(result.banners[0].pic, 'https://adsfilebssdlbig.kugou.com/banner.jpg?token=abc')
assert.equal(result.banners[0].targetType, 3000, 'Kugou jump enums must not become NetEase resource types')
assert.equal(result.banners[0].targetId, '')
assert.equal(result.banners[0].bannerId, 23)
assert.equal(result.banners[1].pic, 'https://imge.kugou.com/720/cover.jpg')

respond = async () => ({ data: { ads: [
    { img_url: '//adsfile.bssdlbig.kugou.com/new/slide.webp?sign=a%2Fb&v=2' },
    { img_url: 'https://adsfile.bssdlbig.kugou.com/next.jpg' },
    { img_url: 'https://adsfile.bssdlbig.kugou.com.example.org/other.jpg' },
] } })
result = await getBanner()
assert.deepEqual(Array.from(result.banners, item => item.imageUrl), [
    'https://adsfilebssdlbig.kugou.com/new/slide.webp?sign=a%2Fb&v=2',
    'https://adsfilebssdlbig.kugou.com/next.jpg',
    'https://adsfile.bssdlbig.kugou.com.example.org/other.jpg',
])

for (const primary of [new Error('TLS ECONNRESET'), { status: 1, data: { data: [] } }, { status: 0 }, { data: { config: {} } }]) {
    calls.length = 0
    respond = async ({ url }) => {
        if (url === '/pc/diantai') {
            if (primary instanceof Error) throw primary
            return primary
        }
        return { status: 1, data: { ads: [{ img_url: '//mdpfilebssdlbig.kugou.com/banner.jpg', extra: { url: 'https://h5.kugou.com/page', jump_type: 0 } }] } }
    }
    result = await getBanner()
    assert.deepEqual(calls.map(call => call.url), ['/pc/diantai', '/yueku/banner'])
    assert.ok(calls.every(call => call.timeout > 0 && call.timeout < 10000), 'Each source has a bounded timeout')
    assert.equal(result.banners[0].pic, 'https://mdpfilebssdlbig.kugou.com/banner.jpg')
    assert.equal(result.banners[0].url, 'https://h5.kugou.com/page')
}

respond = async () => ({ status: 1, data: { ads: [] } })
await assert.rejects(getBanner(), /暂时没有可用的轮播图/)
respond = async () => { throw new Error('network unavailable') }
await assert.rejects(getBanner(), /network unavailable/)
console.log('Home banner checks passed: response mapping, valid images, HTTPS, query preservation, fallback, timeouts and retryable failures.')
