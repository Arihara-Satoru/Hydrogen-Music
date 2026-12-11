<script setup>
  import { ref, computed, onActivated, onDeactivated, onBeforeUnmount, inject } from 'vue'
  import { getBanner } from '../api/other';
  import SkeletonBox from './base/SkeletonBox.vue';
  const homeSectionReady = inject('homeSectionReady', () => {})
  const bannerLoaded = ref(false)
  const bannerError = ref(false)
  let loading = false
  let active = false
  const bannerSessionCache = new Map()
  const emit = defineEmits(['open-breaking-news'])
  const timer1 = ref(null)
  const timer2 = ref(null)
  const timer3 = ref(null)
  const wrapTimer = ref(null)
  const leftVal = ref(0)
  const imgWidth = ref(35)
  const currentIndex = ref(0)
  const transitionTime = ref(0)
  const bannerTimer1 = ref(false)
  const bannerTimer2 = ref(false)
  const bannerList = ref([])

  // 根据 banner 数量动态计算选择器宽度，防止超出范围
  const selectorStyle = computed(() => {
    const count = bannerList.value.length
    if (count <= 6) return { dot: '2.2vw', active: '4.5vw' }
    if (count <= 10) return { dot: '1.6vw', active: '3.2vw' }
    if (count <= 15) return { dot: '1.4vw', active: '2.8vw' }
    return { dot: '0.8vw', active: '1.4vw' }
  })
  async function loadData() {
      if (bannerSessionCache.has('home')) {
          bannerList.value = bannerSessionCache.get('home')
          return
      }
      const bannerData = await getBanner()
      const banners = Array.isArray(bannerData?.banners) ? bannerData.banners : []
      if (!banners.length) throw new Error('暂时没有可用的轮播图')
      bannerSessionCache.set('home', banners)
      bannerList.value = banners
  }

  async function loadBanners() {
      if (loading) return
      loading = true
      bannerLoaded.value = false
      bannerError.value = false
      try {
          await loadData()
          if (active) bannerStart()
      } catch (error) {
          bannerError.value = true
          console.error('加载首页轮播失败:', error)
      } finally {
          loading = false
          bannerLoaded.value = true
          homeSectionReady('banner')
      }
  }

  onActivated(() => {
      active = true
      loadBanners()
  })

  function stopBanner() {
      active = false
      clearInterval(timer1.value)
      clearTimeout(timer2.value)
      clearTimeout(timer3.value)
      clearTimeout(wrapTimer.value)
      leftVal.value = currentIndex.value * imgWidth.value
      transitionTime.value = 0
  }
  onDeactivated(stopBanner)
  onBeforeUnmount(stopBanner)

    //banner开始轮播
    function bannerStart() {
        clearInterval(timer1.value)
        if (!active || bannerList.value.length < 2) return
        timer1.value = setInterval(() => {
            nextImg()
        }, 3000);
    }

    //banner鼠标移入停止计时
    function bannerMouse(mouseEvent) {
        mouseEvent == true ? clearInterval(timer1.value) : bannerStart()
    }

    //banner下一张
    function nextImg() {
        if (bannerList.value.length < 2) return
        if(leftVal.value == (bannerList.value.length-1) * imgWidth.value) {
            transitionTime.value = 0.8
            leftVal.value += imgWidth.value
            currentIndex.value = 0
            wrapTimer.value = setTimeout(()=>{
                transitionTime.value = 0
                leftVal.value = 0
           },transitionTime.value * 1000)
        } else {
            transitionTime.value = 0.8
            leftVal.value += imgWidth.value
            currentIndex.value++
        }
        bannerTimerFun()
    }

    //banner下方选择条
    function imgSlect(index) {
        bannerTimerFun()
        bannerStart()
        transitionTime.value = 0.8
        leftVal.value = index * imgWidth.value
        currentIndex.value = index
    }

    function nextBanner() {
        bannerStart()
        nextImg()
    }

    //banner右上角计时器
    function bannerTimerFun() {
        clearTimeout(timer2.value)
        clearTimeout(timer3.value)
        bannerTimer1.value = false
        bannerTimer2.value = false
        timer2.value = setTimeout(() => {
            bannerTimer1.value = true
            bannerTimer2.value = true
        }, 1);
        timer2.value = setTimeout(() => {
            bannerTimer1.value = false
        }, 900);
        timer3.value = setTimeout(() => {
            bannerTimer2.value = false
        }, 2900);
    }

    //点击banner
    function bannerItem(item, index) {
        if (!item || (!item.pic && !item.imageUrl && !item.url && !item.targetId)) return

        const targetType = Number(item.targetType)
        const targetId = Number(item.targetId)

        emit('open-breaking-news', {
            bannerId: Number.isFinite(Number(item.bannerId)) ? Number(item.bannerId) : null,
            pic: item.pic || item.imageUrl || '',
            typeTitle: item.typeTitle || '',
            targetType: Number.isFinite(targetType) ? targetType : null,
            targetId: Number.isFinite(targetId) ? targetId : null,
            url: item.url || null,
            titleColor: item.titleColor || null,
            index: Number.isFinite(Number(index)) ? Number(index) : 0,
        })
    }
</script>

<template>
  <div :aria-busy="!bannerLoaded">
    <div class="banner">
        <div class="banner-header">
            <div class="banner-title">BREAKING NEWS</div>
            <div class="banner-timer">
                <div class="line"></div>
                <div :class="{'timer': true, 'timer-active': bannerTimer1}">
                    <div :class="{'timer-animation': true, 'timer-animation-active': bannerTimer2}"></div>
                </div>
            </div>
        </div>
        <div v-if="!bannerLoaded" class="banner-img banner-skeleton" aria-hidden="true">
            <SkeletonBox width="100%" height="100%" border-radius="0" />
        </div>
        <div v-else-if="bannerError" class="banner-img banner-empty" role="status">
            <span>轮播图暂时无法加载</span>
            <button type="button" @click="loadBanners">重新加载</button>
        </div>
        <div v-else class="banner-img" @mouseenter="bannerMouse(true)" @mouseleave="bannerMouse(false)">
            <div class="img-box" :style="{ transform: `translate3d(-${leftVal}vw, 0, 0)`, transition: `transform ${transitionTime}s` }">
                <img @click="bannerItem(item, index)" v-for="(item, index) in bannerList" :key="index" :src="item.pic || item.imageUrl" :alt="item.typeTitle || '首页推荐'">
                <img v-if="bannerList.length > 1" :src="bannerList[0].pic || bannerList[0].imageUrl" alt="" aria-hidden="true">
            </div>
        </div>
        <div v-if="!bannerLoaded" class="selector-box skeleton-selectors" aria-hidden="true">
            <SkeletonBox v-for="i in 8" :key="i" width="1.6vw" height="2px" border-radius="0" />
        </div>
        <div v-else class="selector-box">
            <div @click="imgSlect(index)" class="selector" v-for="(item, index) in bannerList.length" :key="index">
                <div
                    :class="{'selector-style': true,'selector-style-active': currentIndex == index}"
                    :style="{
                        width: currentIndex == index ? selectorStyle.active : selectorStyle.dot,
                        height: currentIndex == index ? '0.3vw' : '1px'
                    }"
                ></div>
            </div>
        </div>
        <div v-if="bannerLoaded && bannerList.length > 1" class="banner-next" @click="nextBanner()"></div>
      </div>
  </div>
</template>

<style scoped lang="scss">
  .banner{
        position: relative;
        .skeleton-selectors{
            gap: 0.6vw;
        }
        .banner-empty{
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 12px;
            color: var(--text-secondary, #666);
            font-size: 13px;
            button{
                color: inherit;
                background: transparent;
                border: 1px solid currentColor;
                padding: 6px 12px;
                cursor: pointer;
            }
        }
        .banner-img{
            width: 35vw;
            height: 13.7vw;
            position: relative;
            overflow: hidden;
            .img-box{
                width: 100%;
                display: flex;
                flex-direction: row;
                justify-content: flex-start;
                align-items: flex-start;
                position: absolute;
                top: 0px;
                left: 0px;
                img{
                    width: 100%;
                    height: 13.7vw;
                    flex-shrink: 0;
                    object-fit: cover;
                    &:hover{
                        cursor: pointer;
                    }
                }
            }
        }
        .selector-box{
            width: 100%;
            height: 0.4vw;
            display: flex;
            flex-direction: row;
            align-items: center;
            position: absolute;
            bottom: -1vw;
            overflow: hidden;
            .selector{
                padding: 1.2vw 0.6vw 1.2vw 0;
                flex-shrink: 0;
                &:hover{
                    cursor: pointer;
                    .selector-style{
                        height: 0.3vw;
                        background-color: black;
                        opacity: 1;
                    }
                }
                .selector-style{
                    background-color: rgb(106, 106, 106);
                    opacity: 0.5;
                    transition: 0.3s;
                }
                .selector-style-active{
                    background-color: black;
                    opacity: 1;
                    transition-delay: 0.05s;
                }
            }
        }
        .banner-header{
            width: 100%;
            display: flex;
            flex-direction: row;
            justify-content: space-between;
            align-items: center;
            position: absolute;
            top: -1.4vw;
            left: 0;
            .banner-title{
                padding: 0.1vw 4vw 0.1vw 0.2vw;
                background-color: black;
                font: 0.65vw Geometos;
                color: white;
            }
            .banner-timer{
                margin-right: -8px;
                display: flex;
                flex-direction: row;
                align-items: center;
                .line{
                    width: 9vw;
                    height: 0.5px;
                    background-color: black;
                }
                .timer{
                    width: 0.8vw;
                    height: 0.8vw;
                    border: 1px solid black;
                    position: relative;
                    right: -0.6vw;
                    transition: 0s;
                    .timer-animation{
                        width: 0px;
                        height: 0px;
                        background-color: black;
                        position: absolute;
                        top: 50%;
                        left: 50%;
                        transform: translate(-50%, -50%);
                    }
                    .timer-animation-active{
                        animation: timer-animation-active 3s linear;
                    }
                    @keyframes timer-animation-active {
                        86%{opacity: 1;}
                        88%{opacity: 0;}
                        90%{opacity: 1;}
                        92%{opacity: 0;}
                        94%{opacity: 1;}
                        96%{opacity: 0;}
                        98%{opacity: 1;}
                        100%{width: 0.8vw;;height: 0.8vw;;opacity: 0;}
                    }
                }
                .timer-active{
                    transform: rotate(180deg);
                    transition: 0.8s;
                }
            }
        }
        .banner-next{
            width: 4vw;
            height: 4vw;
            border: {
                right: 1px solid black;
                bottom: 1px solid black;
            };
            position: absolute;
            right: -0.9vw;
            bottom: -0.9vw;
            transition: 0.3s;
            &:hover{
                cursor: pointer;
                right: -1.1vw;
                bottom: -1.1vw;
            }
        }
    }
</style>
