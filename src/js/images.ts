import { isTinyImage, prefersReducedMotion, qsa } from "./utils";

/* ---------------- 图片渐进加载 ---------------- */
/** 能承载占位骨架的媒体容器：等待图片时容器显示微光，加载完成后图片淡入 */
const FRAME_SELECTOR = [
  ".spotlight-main__cover",
  ".post-cover",
  ".cat-row__thumb",
  ".gallery-card__media",
  ".equip-card__media",
  ".douban-card__poster",
  ".mcard__thumb",
  ".moment-detail__photo",
  ".post__image",
  ".post-content figure",
  ".photo-figure__stage",
  ".photo-neighbors__item",
].join(",");

/** 固定尺寸的独立缩略图：生成包裹层，让占位微光与图片淡入同时生效 */
const SOLO_WRAP_SELECTOR = ".moment-img";

/** 头像、站点图标、表情与灯箱预览等小图或已有独立回退逻辑的图片不参与 */
const SKIP_SELECTOR = [
  ".emoji",
  ".is-small",
  ".brand__logo",
  ".avatar",
  ".link-item__avatar",
  ".link-card__avatar",
  ".about-card__avatar",
  ".mcard__avatar",
  ".moment-detail__avatar",
  ".author-hero__avatar",
  ".narrate-lightbox",
  "[data-no-progressive]",
].join(",");

function frameSoloImage(image: HTMLImageElement): HTMLElement {
  const wrapper = document.createElement("span");
  wrapper.className = "img-frame img-frame--inline is-img-loading";
  image.replaceWith(wrapper);
  wrapper.appendChild(image);
  return wrapper;
}

function enhanceImage(image: HTMLImageElement) {
  if (image.classList.contains("img-progressive")) return;
  if (image.closest(SKIP_SELECTOR) || isTinyImage(image)) return;
  if (!image.getAttribute("src") && !image.getAttribute("srcset")) return;

  let frame = image.closest<HTMLElement>(FRAME_SELECTOR);
  image.classList.add("img-progressive");
  if (!frame && image.matches(SOLO_WRAP_SELECTOR)) {
    frame = frameSoloImage(image);
  }
  if (frame) {
    frame.classList.add("img-frame", "is-img-loading");
  } else {
    image.classList.add("img-progressive--solo");
  }

  const reveal = (immediate: boolean) => {
    image.classList.add("is-loaded");
    if (!frame) return;
    frame.classList.add("is-loaded");
    const clearLoading = () => frame?.classList.remove("is-img-loading");
    if (immediate || prefersReducedMotion) {
      clearLoading();
    } else {
      // 等图片完成淡入后再撤掉微光，避免过渡期间背景突然空掉
      window.setTimeout(clearLoading, 540);
    }
  };

  if (image.complete) {
    reveal(true);
  } else {
    image.addEventListener("load", () => reveal(false), { once: true });
    image.addEventListener("error", () => reveal(false), { once: true });
  }
}

export function initProgressiveImages(root: ParentNode = document) {
  qsa<HTMLImageElement>("img", root).forEach(enhanceImage);
}
