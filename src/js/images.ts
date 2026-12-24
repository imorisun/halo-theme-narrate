import { isTinyImage, qsa } from "./utils";

/* ---------------- 图片渐进加载 ---------------- */
/** 能承载占位骨架的媒体容器：等待图片时容器显示微光，加载完成后图片淡入 */
const FRAME_SELECTOR = [
  ".spotlight-main__cover",
  ".cat-row__thumb",
  ".gallery-card__media",
  ".equip-card__media",
  ".douban-card__poster",
  ".mcard__thumb",
  ".moment-detail__photo",
  ".post__image",
].join(",");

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

function enhanceImage(image: HTMLImageElement) {
  if (image.classList.contains("img-progressive")) return;
  if (image.closest(SKIP_SELECTOR) || isTinyImage(image)) return;
  if (!image.getAttribute("src") && !image.getAttribute("srcset")) return;

  const frame = image.closest<HTMLElement>(FRAME_SELECTOR);
  image.classList.add("img-progressive");
  if (frame) {
    frame.classList.add("img-frame", "is-img-loading");
  } else {
    image.classList.add("img-progressive--solo");
  }

  const reveal = () => {
    image.classList.add("is-loaded");
    if (frame) {
      frame.classList.add("is-loaded");
      frame.classList.remove("is-img-loading");
    }
  };

  if (image.complete) {
    reveal();
  } else {
    image.addEventListener("load", reveal, { once: true });
    image.addEventListener("error", reveal, { once: true });
  }
}

export function initProgressiveImages(root: ParentNode = document) {
  qsa<HTMLImageElement>("img", root).forEach(enhanceImage);
}
