import { prefersReducedMotion, qs, qsa } from "./utils";

/* ---------------- 首页文章列表：悬浮封面与摘要预览 ---------------- */
/** 仅桌面端精确指针设备启用，与样式中的断点保持一致 */
const ENABLED_QUERY = "(hover: hover) and (pointer: fine) and (min-width: 1101px)";
const enabledQuery = window.matchMedia(ENABLED_QUERY);
const COVER_SELECTOR = "[data-hover-cover]";
/** 预览卡片相对光标的水平间距 */
const OFFSET_X = 22;
/** 预览卡片与视口边缘的最小间距 */
const VIEWPORT_MARGIN = 12;

interface HoverCoverPreview {
  root: HTMLElement;
  layers: HTMLImageElement[];
  excerpt: HTMLElement;
}

let preview: HoverCoverPreview | null = null;
let visible = false;
let wantedCover = "";
let wantedExcerpt = "";
let activeLayer = 0;
let loadToken = 0;
let pointerX = 0;
let pointerY = 0;
let currentX = 0;
let currentY = 0;
let cardWidth = 0;
let cardHeight = 0;
let frameId = 0;

function ensurePreview(): HoverCoverPreview {
  if (preview) return preview;

  const root = document.createElement("div");
  root.className = "hover-cover-preview";
  root.setAttribute("aria-hidden", "true");
  // 双层图片用于在切换文章时交叉淡入，避免旧封面先消失再闪烁
  root.innerHTML = `
    <div class="hover-cover-inner">
      <div class="hover-cover-stage">
        <img class="hover-cover-layer" alt="" decoding="async">
        <img class="hover-cover-layer" alt="" decoding="async">
      </div>
      <div class="hover-cover-body">
        <p class="hover-cover-excerpt"></p>
      </div>
    </div>`;
  document.body.appendChild(root);
  preview = {
    root,
    layers: qsa<HTMLImageElement>(".hover-cover-layer", root),
    excerpt: qs<HTMLElement>(".hover-cover-excerpt", root) as HTMLElement,
  };
  return preview;
}

function applyPosition() {
  if (!preview) return;
  preview.root.style.transform = `translate3d(${currentX}px, ${currentY}px, 0)`;
}

/** 计算预览卡片目标位置：优先放在光标右侧，空间不足时翻到左侧，并约束在视口内 */
function computeTarget() {
  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = window.innerHeight;
  let x = pointerX + OFFSET_X;
  if (x + cardWidth + VIEWPORT_MARGIN > viewportWidth) {
    x = pointerX - cardWidth - OFFSET_X;
  }
  x = Math.max(VIEWPORT_MARGIN, Math.min(x, viewportWidth - cardWidth - VIEWPORT_MARGIN));
  let y = pointerY - cardHeight / 2;
  y = Math.max(VIEWPORT_MARGIN, Math.min(y, viewportHeight - cardHeight - VIEWPORT_MARGIN));
  return { x, y };
}

function step() {
  frameId = 0;
  if (!visible) return;
  const { x, y } = computeTarget();
  if (prefersReducedMotion) {
    currentX = x;
    currentY = y;
    applyPosition();
    return;
  }
  // 轻微跟随延迟，让卡片像被光标牵引而不是生硬地粘贴在指针上
  currentX += (x - currentX) * 0.2;
  currentY += (y - currentY) * 0.2;
  const arrived = Math.abs(x - currentX) < 0.2 && Math.abs(y - currentY) < 0.2;
  if (arrived) {
    currentX = x;
    currentY = y;
  }
  applyPosition();
  if (!arrived) frameId = window.requestAnimationFrame(step);
}

function startFollow() {
  if (frameId) return;
  frameId = window.requestAnimationFrame(step);
}

function hide() {
  if (!visible) return;
  visible = false;
  wantedCover = "";
  wantedExcerpt = "";
  // 递增令牌使尚未完成的图片加载回调失效
  loadToken += 1;
  if (frameId) {
    window.cancelAnimationFrame(frameId);
    frameId = 0;
  }
  if (!preview) return;
  preview.root.classList.remove("is-visible", "is-loading");
  preview.layers.forEach((layer) => layer.classList.remove("is-active"));
}

function loadCover(cover: string) {
  const nodes = preview;
  if (!nodes) return;

  const token = ++loadToken;
  const incoming = nodes.layers[1 - activeLayer];
  const current = nodes.layers[activeLayer];
  let settled = false;

  const reveal = () => {
    if (settled || token !== loadToken) return;
    settled = true;
    nodes.root.classList.remove("is-loading");
    activeLayer = 1 - activeLayer;
    incoming.classList.add("is-active");
    current.classList.remove("is-active");
  };

  // 首次展示时显示微光骨架，直到图片加载完成；切换文章时保留旧封面等待新图就绪
  if (!current.classList.contains("is-active")) {
    nodes.root.classList.add("is-loading");
  }

  if (incoming.getAttribute("src") === cover && incoming.complete && incoming.naturalWidth > 0) {
    reveal();
    return;
  }

  incoming.onload = reveal;
  incoming.onerror = () => {
    if (settled || token !== loadToken) return;
    settled = true;
    hide();
  };
  incoming.src = cover;
  if (incoming.complete && incoming.naturalWidth > 0) reveal();
}

function show(cover: string, excerpt: string) {
  const firstShow = !visible;
  const coverChanged = cover !== wantedCover;
  const excerptChanged = excerpt !== wantedExcerpt;
  if (!firstShow && !coverChanged && !excerptChanged) return;

  wantedCover = cover;
  wantedExcerpt = excerpt;
  const nodes = ensurePreview();
  nodes.root.classList.toggle("has-excerpt", Boolean(excerpt));
  nodes.excerpt.textContent = excerpt;
  // 摘要有无或行数变化会改变卡片高度，需要重新量取以保证定位与视口约束准确
  cardWidth = nodes.root.offsetWidth;
  cardHeight = nodes.root.offsetHeight;

  if (firstShow) {
    visible = true;
    const target = computeTarget();
    currentX = target.x;
    currentY = target.y;
    applyPosition();
    nodes.root.classList.add("is-visible");
  }
  if (coverChanged || firstShow) loadCover(cover);
}

function onPointerMove(event: PointerEvent) {
  if (event.pointerType === "touch") return;
  if (!enabledQuery.matches) {
    hide();
    return;
  }

  const target =
    event.target instanceof Element ? event.target.closest<HTMLElement>(COVER_SELECTOR) : null;
  const cover = target?.dataset.hoverCover?.trim();
  if (!target || !cover) {
    hide();
    return;
  }

  pointerX = event.clientX;
  pointerY = event.clientY;
  show(cover, target.dataset.hoverExcerpt?.trim() ?? "");
  if (visible) startFollow();
}

/** 页面切换时收起预览 */
export function closeHoverCover() {
  hide();
}

/** 事件委托全局初始化一次即可，Swup 替换内容后无需重新绑定 */
export function initHoverCover() {
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  document.documentElement.addEventListener("pointerleave", hide);
  window.addEventListener("blur", hide);
  window.addEventListener("scroll", hide, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) hide();
  });
  enabledQuery.addEventListener("change", (event) => {
    if (!event.matches) hide();
  });
}
