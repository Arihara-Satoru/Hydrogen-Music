function normalizeProgress(value, fallback = 8) {
  const numeric = Number(value);
  return Number.isFinite(numeric)
    ? Math.min(100, Math.max(0, Math.round(numeric)))
    : fallback;
}

// Draw once. CSS composites the moving layers, including on slow startups.
function illustrateSleeve() {
  function path(group, d, fill) {
    const line = document.createElementNS("http://www.w3.org/2000/svg", "path");
    line.setAttribute("d", d);
    if (fill) line.setAttribute("fill", fill);
    group.appendChild(line);
  }

  const score = document.querySelector("[data-score]");
  for (let i = 0; i < 16; i++) {
    path(score, `M-400 ${215 + 8 * i} C235 ${-12 + 5 * i} 420 ${167 + 17 * i} 738 443 S1190 ${533 - 13 * i} 1600 323`);
    path(score, `M-400 615 C206 ${540 + i * 17} 382 ${737 - i * 16} 710 455 S1050 ${-8 + i * 15} 1600 164`);
  }

  // A fixed seed keeps the skyline identical between the preview and the app.
  let seed = 16;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const horizon = document.querySelector("[data-horizon]");
  const ranges = [
    ["var(--tide)", [226, 181, 224, 208, 256, 211, 244, 277, 238, 286, 244, 194, 219]],
    ["var(--ocean)", [171, 227, 251, 238, 293, 274, 299, 288, 312, 297, 268, 256, 204]],
    ["var(--deep)", [202, 261, 267, 299, 285, 322, 311, 331, 325, 314, 287, 303, 250]],
  ];
  for (const [color, ridge] of ranges) {
    let d = `M0 342 L0 ${ridge[0]}`;
    for (let x = 1; x < 600; x++) {
      const i = Math.floor(x / 50);
      const elevation = ridge[i] + (ridge[i + 1] - ridge[i]) * (x % 50) / 50;
      const noise = 5 * Math.sin(x / 7) + 2 * Math.cos(x / 2) + random() * 5;
      d += `L${x} ${Math.round(elevation + noise)}`;
    }
    path(horizon, `${d}L600 342Z`, color);
  }
  const reflections = document.querySelector("[data-reflections]");
  let water = "";
  for (let i = 0; i < 145; i++) {
    const y = Math.round(random() * 190);
    const x = Math.round(410 + (random() - .5) * (100 + y));
    water += `M${x} ${344 + y}h${Math.ceil(random() * 42)}l-19 1Z`;
  }
  path(reflections, water, "#fffbe8a6");
}

if (typeof document !== "undefined") {
  const params = new URLSearchParams(window.location.search);
  const root = document.documentElement;

  const isDynamic = params.get("dynamic") === "1";
  const isDark = params.get("dark") === "1";
  const customColor = params.get("customColor");

  if (isDark) {
    root.classList.add("dark");
  }

  if (isDynamic) {
    root.classList.add("dynamic-theme");
    const setVar = (name, val) => {
      if (val !== null && val !== undefined) root.style.setProperty(name, val);
    };
    const hue = params.has("hue") ? params.get("hue") : "210";
    const sat = params.has("sat") ? params.get("sat") : "28";
    const secHue = params.has("secHue") ? params.get("secHue") : hue;
    const secSat = params.has("secSat") ? params.get("secSat") : sat;
    const secStr = params.has("secStr") ? params.get("secStr") : "1";
    const terHue = params.has("terHue") ? params.get("terHue") : hue;
    const terSat = params.has("terSat") ? params.get("terSat") : sat;
    const terStr = params.has("terStr") ? params.get("terStr") : "1";
    const priX = params.has("priX") ? params.get("priX") : "12";
    const priY = params.has("priY") ? params.get("priY") : "8";
    const secX = params.has("secX") ? params.get("secX") : "92";
    const secY = params.has("secY") ? params.get("secY") : "96";
    const terX = params.has("terX") ? params.get("terX") : "52";
    const terY = params.has("terY") ? params.get("terY") : "54";
    const gradAngle = params.has("gradAngle") ? params.get("gradAngle") : "160";

    setVar("--ambient-hue", hue);
    setVar("--ambient-saturation", sat + "%");
    setVar("--ambient-hue-secondary", secHue);
    setVar("--ambient-saturation-secondary", secSat + "%");
    setVar("--ambient-secondary-strength", secStr);
    setVar("--ambient-hue-tertiary", terHue);
    setVar("--ambient-saturation-tertiary", terSat + "%");
    setVar("--ambient-tertiary-strength", terStr);
    setVar("--ambient-primary-x", priX + "%");
    setVar("--ambient-primary-y", priY + "%");
    setVar("--ambient-secondary-x", secX + "%");
    setVar("--ambient-secondary-y", secY + "%");
    setVar("--ambient-tertiary-x", terX + "%");
    setVar("--ambient-tertiary-y", terY + "%");
    setVar("--ambient-gradient-angle", gradAngle + "deg");
  } else if (customColor && /^#[\da-f]{6}$/i.test(customColor)) {
    root.classList.add("custom-theme");
    root.style.setProperty("--custom-theme-color", customColor);
  }

  const progressBar = document.querySelector("[data-progress-bar]");
  const progressNumber = document.querySelector("[data-progress-number]");
  const statusElement = document.querySelector("[data-status]");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let currentProgress = normalizeProgress(params.get("progress") ?? 8);
  let finishPromise = null;

  function renderProgress(progress) {
    currentProgress = normalizeProgress(progress, currentProgress);
    // The handoff needs a full bar even when readiness arrives between paints.
    if (currentProgress === 100) progressBar.style.transition = "none";
    progressBar.style.transform = `scaleX(${currentProgress / 100})`;
    progressNumber.textContent = String(currentProgress).padStart(2, "0");
  }

  window.setSplashStatus = (status, progress) => {
    if (finishPromise || Number(progress) < currentProgress) return;
    if (typeof status === "string" && status.trim()) {
      const clean = status.trim().replace(/^["']|["']$/g, "").slice(0, 80);
      if (statusElement) {
        statusElement.textContent = clean;
      }
    }
    if (Number.isFinite(Number(progress))) {
      renderProgress(progress);
    }
  };

  // Don't let the cold renderer spend the opening beats rasterizing the first frame.
  if (!reduceMotion.matches && window.PerformanceObserver?.supportedEntryTypes.includes("paint")) {
    root.classList.add("warming");
    const observer = new PerformanceObserver((list) => {
      if (list.getEntriesByName("first-contentful-paint").length) start();
    });
    const fallback = window.setTimeout(start, 800);
    function start() {
      observer.disconnect();
      window.clearTimeout(fallback);
      root.classList.remove("warming");
    }
    observer.observe({ type: "paint", buffered: true });
  }

  async function finishExposure() {
    if (!reduceMotion.matches && !document.hidden) {
      // The one-shot light has already finished on slow launches.
      const [pulse] = document.querySelector(".pulse").getAnimations();
      if (pulse) await pulse.finished.catch(() => {});
    }
    root.classList.add("is-revealing");
    if (reduceMotion.matches || document.hidden) return;
    const sleeve = document.querySelector(".sleeve");
    const reveal = sleeve.getAnimations().find(animation => animation.animationName === "unfold");
    if (reveal) await reveal.finished.catch(() => {});
  }

  window.finishSplash = () => {
    if (finishPromise) return finishPromise;
    window.setSplashStatus("准备就绪", 100);
    finishPromise = finishExposure();
    return finishPromise;
  };

  window.addEventListener("message", (event) => {
    if (!event.data || typeof event.data !== "object") return;
    if (event.data.type === "setSplashStatus") {
      window.setSplashStatus?.(event.data.status, event.data.progress);
    } else if (event.data.type === "finishSplash") {
      window.finishSplash?.();
    }
  });

  renderProgress(currentProgress);

  const initialStatus = params.get("status");
  if (initialStatus) {
    window.setSplashStatus(initialStatus, currentProgress);
  }

  illustrateSleeve();
}
