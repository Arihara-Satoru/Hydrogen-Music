const defaultSize = { width: 1080, height: 672 };
const barSize = { width: 460, height: 84 };
const clamp = (n, min, max) => Math.max(min, Math.min(n, max));
// 与 App.vue 使用相同的内容区断点。高 DPI 下外框宽度可能比页面多 1px。
const isDesktop = ([width, height]) => width >= 700 && height >= 480;

function installPlayerWindow(win, { screen, systemPreferences } = require("electron")) {
  let desktop, settle, poll, slide, reveal;
  let restoreMaximized = false;
  let skipTaskbar = false;
  const mac = process.platform === "darwin";

  function detach() {
    clearTimeout(settle);
    clearInterval(poll);
    clearInterval(slide);
    if (reveal && !win.isDestroyed()) {
      reveal(true);
      win.setAlwaysOnTop(false);
    }
    reveal = null;
  }

  function dock() {
    if (!win.isVisible() || win.isMinimized()) return;
    const content = win.getContentSize();
    const bar = content[1] <= 160;
    if (process.platform === "win32" && bar !== skipTaskbar) {
      win.setSkipTaskbar(bar);
      skipTaskbar = bar;
    }
    if (mac) win.setWindowButtonVisibility(!bar);
    if (win.isMaximized() || win.isFullScreen()) return;
    const bounds = win.getBounds();
    if (isDesktop(content)) {
      desktop = bounds;
      restoreMaximized = false;
    }
    if (!bar) return;

    const { x, y, width, height } = bounds;
    const area = screen.getDisplayMatching(bounds).workArea;
    const right = area.x + area.width - width;
    const bottom = area.y + area.height - height;
    const distances = [y - area.y, bottom - y, x - area.x, right - x];
    const nearest = Math.min(...distances);
    if (nearest > 12) return;
    const edge = distances.indexOf(nearest);
    const left = clamp(edge === 2 ? area.x : edge === 3 ? right : x, area.x, right);
    const top = clamp(edge === 0 ? area.y : edge === 1 ? bottom : y, area.y, bottom);
    // setPosition 会同步触发 move，由下一次 dock 负责监听，避免重复开启定时器。
    if (left !== x || top !== y) {
      win.setPosition(left, top);
      return;
    }

    // 裁剪可见和可点击区域，窗口坐标始终留在工作区内，避免跨屏和记住屏外坐标。
    const travelX = Math.max(0, width - 5) * [0, 0, -1, 1][edge];
    const travelY = Math.max(0, height - 5) * [-1, 1, 0, 0][edge];
    // Windows 的 setShape 以含隐形缩放边框的原生窗口为原点，getBounds 则不含边框。
    let inset = 0;
    if (process.platform === "win32") {
      win.webContents.executeJavaScript("window.outerWidth").then(outer => {
        inset = Math.max(0, Math.round((outer - width) / 2));
      }).catch(() => {});
    }
    let hidden = false, progress = 0;
    let visible = { x: 0, y: 0, width, height };
    function paint(fraction) {
      progress = fraction;
      const dx = Math.round(travelX * progress), dy = Math.round(travelY * progress);
      visible = {
        x: Math.max(0, dx), y: Math.max(0, dy),
        width: width - Math.abs(dx), height: height - Math.abs(dy),
      };
      if (mac) {
        // ponytail: macOS 没有 setShape，保留透明感应区。要显示边条时可改用独立原生浮层。
        win.setOpacity(1 - progress);
      } else {
        win.setShape(progress ? [{ ...visible, x: visible.x + inset }] : []);
      }
    }
    function fold(value, instant = false) {
      if (hidden === value && !(instant && progress)) return;
      clearInterval(slide);
      hidden = value;
      const from = progress, to = hidden ? 1 : 0;
      const duration = instant || systemPreferences.getAnimationSettings().prefersReducedMotion
        ? 0 : Math.round(Math.abs(to - from) * (hidden ? 240 : 190));
      // 渲染层只接收一次目标位移，原生裁剪使用同一缓动。中途反向时从当前帧继续。
      win.webContents.send("player-edge-slide", travelX * to, travelY * to, duration);
      if (mac) win.setIgnoreMouseEvents(hidden);
      if (!duration) return paint(to);
      const start = Date.now();
      slide = setInterval(() => {
        const t = clamp((Date.now() - start) / duration, 0, 1);
        paint(from + (to - from) * t * t * (3 - 2 * t));
        if (t === 1) clearInterval(slide);
      }, 15);
    }
    let hideAt;
    reveal = instant => {
      fold(false, instant);
      hideAt = Date.now() + 1300;
    };
    reveal();
    win.setAlwaysOnTop(true);
    // 原生拖拽区不派发 DOM 鼠标事件。只在贴边时检测指针，唤回不抢焦点。
    poll = setInterval(() => {
      const cursor = screen.getCursorScreenPoint();
      const dx = cursor.x - left - visible.x, dy = cursor.y - top - visible.y;
      if (dx >= 0 && dy >= 0 && dx < visible.width && dy < visible.height) {
        fold(false);
        hideAt = Date.now() + 650;
      } else if (Date.now() >= hideAt) fold(true);
    }, 60);
  }

  function scheduleDock() {
    detach();
    settle = setTimeout(dock, 180);
  }
  for (const event of ["move", "resize", "show", "restore", "maximize", "unmaximize", "leave-full-screen"]) {
    win.on(event, scheduleDock);
  }
  // 启动页退出时窗口已经显示，恢复上次保存的贴边位置。
  if (win.isVisible()) scheduleDock();
  for (const event of ["hide", "minimize", "enter-full-screen", "closed"]) {
    win.on(event, detach);
  }
  win.on("focus", () => reveal?.());
  win.webContents.on("before-input-event", () => reveal?.());
  screen.on("display-metrics-changed", scheduleDock);
  screen.on("display-removed", scheduleDock);
  win.once("closed", () => {
    screen.off("display-metrics-changed", scheduleDock);
    screen.off("display-removed", scheduleDock);
  });

  win.webContents.ipc.on("set-mini-player", (event, mini) => {
    if (event.senderFrame !== win.webContents.mainFrame || typeof mini !== "boolean") return;
    detach();
    const bounds = win.getBounds();
    if (mini) {
      restoreMaximized = win.isMaximized();
      // 点按钮时可能仍在等上一次调整尺寸的防抖计时。
      if (isDesktop(win.getContentSize())) desktop = win.getNormalBounds();
    }
    if (win.isMaximized()) win.unmaximize();
    const area = screen.getDisplayMatching(bounds).workArea;
    const size = mini ? barSize : desktop || defaultSize;
    const width = Math.min(size.width, area.width), height = Math.min(size.height, area.height);
    win.setBounds({
      width, height,
      x: clamp(size.x ?? Math.round(bounds.x + (bounds.width - width) / 2), area.x, area.x + area.width - width),
      y: clamp(size.y ?? Math.round(bounds.y + (bounds.height - height) / 2), area.y, area.y + area.height - height),
    });
    if (!mini && restoreMaximized) win.maximize();
  });
}

module.exports = { defaultSize, installPlayerWindow };
