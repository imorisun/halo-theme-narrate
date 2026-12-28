import { getMessage } from "./i18n";
import { showToast } from "./toast";
import { prefersReducedMotion, qs, qsa, readStoredList, writeStoredList } from "./utils";

/* ---------------- 瞬间横向翻页 ---------------- */
export function initMoments() {
  const track = qs<HTMLElement>(".moments__track");
  if (!track) return;

  // 卡片内滚动条仅在滚动时显示，停止滚动后隐藏
  const timers = new WeakMap<HTMLElement, number>();
  qsa<HTMLElement>(".moment__body", track).forEach((body) => {
    body.addEventListener(
      "scroll",
      () => {
        body.classList.add("is-scrolling");
        const timer = timers.get(body);
        if (timer) window.clearTimeout(timer);
        timers.set(
          body,
          window.setTimeout(() => {
            body.classList.remove("is-scrolling");
            timers.delete(body);
          }, 800),
        );
      },
      { passive: true },
    );
  });

  const step = () => Math.min(track.clientWidth * 0.8, 640);
  qs<HTMLButtonElement>("#momPrev")?.addEventListener("click", () => {
    track.scrollBy({ left: -step(), behavior: prefersReducedMotion ? "auto" : "smooth" });
  });
  qs<HTMLButtonElement>("#momNext")?.addEventListener("click", () => {
    track.scrollBy({ left: step(), behavior: prefersReducedMotion ? "auto" : "smooth" });
  });
}

/* ---------------- 瞬间卡片摘要 ---------------- */
// 插件渲染的 #标签 链接既可能是相对的 `?tag=xxx`，也可能是绝对的 `/moments?tag=xxx`
const MOMENT_TAG_LINK_PATTERN = /^(?:\.\/)?\?tag=|\/moments\?tag=/;

export function initMomentSummary(root: ParentNode = document) {
  // 列表页的标签统一由卡片底部的标签区展示，移除正文摘要里的标签链接，
  // 避免标签被摘要高度截断后压在卡片底部分隔线上
  qsa<HTMLElement>(".mcard__text", root).forEach((body) => {
    qsa<HTMLAnchorElement>("a[href]", body).forEach((link) => {
      if (!MOMENT_TAG_LINK_PATTERN.test(link.getAttribute("href") ?? "")) return;
      const block = link.parentElement;
      link.remove();
      if (block && block !== body && !(block.textContent ?? "").trim()) block.remove();
    });
  });
}

/* ---------------- 瞬间标签链接归一化 ---------------- */
export function initMomentTagLinks(root: ParentNode = document) {
  // 插件渲染的 #标签 链接可能是相对地址 `?tag=xxx`：
  // 在 /moments 下可用，但在首页会解析成 `/?tag=`、详情页会解析成 `/moments/{name}?tag=`，
  // 这里统一改写为瞬间列表页的标签筛选地址。
  const momentsUrl = document.documentElement.dataset.momentsUrl || "/moments";
  qsa<HTMLAnchorElement>(
    ".moment__text a[href], .mcard__text a[href], .moment-detail__body a[href]",
    root,
  ).forEach((link) => {
    const href = link.getAttribute("href") ?? "";
    if (!MOMENT_TAG_LINK_PATTERN.test(href)) return;
    let tag: string | null = null;
    try {
      tag = new URL(href, window.location.href).searchParams.get("tag");
    } catch {
      return;
    }
    if (!tag) return;
    link.href = `${momentsUrl}?tag=${encodeURIComponent(tag)}`;
  });
}

/* ---------------- 瞬间点赞 ---------------- */
const MOMENT_UPVOTE_STORAGE = "halo.upvoted.moment.names";

export function initMomentUpvote(root: ParentNode = document) {
  qsa<HTMLButtonElement>("[data-moment-upvote]", root).forEach((button) => {
    if (button.dataset.bound === "true") return;
    const name = button.dataset.momentUpvote;
    if (!name) return;
    button.dataset.bound = "true";

    const count = qs<HTMLElement>("[data-moment-upvote-count]", button);
    const sync = () => {
      const upvoted = readStoredList(MOMENT_UPVOTE_STORAGE).includes(name);
      button.classList.toggle("is-upvoted", upvoted);
      button.setAttribute("aria-pressed", String(upvoted));
      button.setAttribute("title", getMessage(upvoted ? "momentLiked" : "momentLike"));
    };
    sync();

    button.addEventListener("click", async () => {
      if (button.dataset.loading === "true") return;

      if (readStoredList(MOMENT_UPVOTE_STORAGE).includes(name)) {
        showToast(getMessage("momentAlreadyLiked"));
        return;
      }

      button.dataset.loading = "true";
      try {
        // plural 必须与 Moment 的 GVK 一致（moment.halo.run / moments），否则接口返回 404
        const response = await fetch("/apis/api.halo.run/v1alpha1/trackers/upvote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ group: "moment.halo.run", plural: "moments", name }),
        });
        // 409 表示服务端已记录过该访客的点赞
        if (response.status === 409) {
          writeStoredList(MOMENT_UPVOTE_STORAGE, [...readStoredList(MOMENT_UPVOTE_STORAGE), name]);
          sync();
          showToast(getMessage("momentAlreadyLiked"));
          return;
        }
        if (!response.ok) throw new Error(String(response.status));
        writeStoredList(MOMENT_UPVOTE_STORAGE, [...readStoredList(MOMENT_UPVOTE_STORAGE), name]);
        if (count) count.textContent = String(Number(count.textContent || "0") + 1);
        sync();
      } catch {
        showToast(getMessage("momentLikeFailed"));
      } finally {
        button.dataset.loading = "false";
      }
    });
  });
}

/* ---------------- 瞬间卡片内嵌评论 ---------------- */
const COMMENT_WIDGET_SCRIPT = "/plugins/PluginCommentWidget/assets/static/comment-widget.js";
const COMMENT_GROUP = "moment.halo.run";
const COMMENT_KIND = "Moment";

interface CommentWidgetModule {
  init(selector: string, props: { group: string; kind: string; name: string }): void;
}

let commentWidgetModule: Promise<CommentWidgetModule> | null = null;

function loadCommentWidget(): Promise<CommentWidgetModule> {
  if (!commentWidgetModule) {
    // 评论插件会在 <head> 注入带版本号的 modulepreload，优先复用它，避免升级后命中旧缓存
    const preload = qs<HTMLLinkElement>(
      'link[rel="modulepreload"][href*="/plugins/PluginCommentWidget/"]',
    );
    const url = preload?.href ?? COMMENT_WIDGET_SCRIPT;
    commentWidgetModule = import(/* @vite-ignore */ url)
      .then((module) => module as unknown as CommentWidgetModule)
      .catch((error: unknown) => {
        commentWidgetModule = null;
        throw error;
      });
  }
  return commentWidgetModule;
}

const COMMENT_SKELETON_ITEM = `
  <div class="comment-skeleton__item">
    <span class="skeleton comment-skeleton__avatar"></span>
    <div class="comment-skeleton__body">
      <span class="skeleton skeleton-line" style="width: 26%"></span>
      <span class="skeleton skeleton-line" style="width: 92%"></span>
      <span class="skeleton skeleton-line" style="width: 68%"></span>
    </div>
  </div>`;

let stopCommentSkeleton: (() => void) | null = null;

function clearCommentSkeleton() {
  stopCommentSkeleton?.();
  stopCommentSkeleton = null;
}

function buildCommentSkeleton(): HTMLElement {
  const skeleton = document.createElement("div");
  skeleton.className = "comment-skeleton";
  skeleton.setAttribute("aria-hidden", "true");
  skeleton.innerHTML = COMMENT_SKELETON_ITEM.repeat(3);
  return skeleton;
}

async function mountMomentComment(container: HTMLElement, name: string) {
  clearCommentSkeleton();
  // 与插件 DefaultCommentWidget 的渲染结果保持一致：先给出挂载点，再交给评论组件接管
  const domId = `comment-${COMMENT_GROUP}-${COMMENT_KIND}-${name}`.replace(
    /[^\-_a-zA-Z0-9\s]/g,
    "-",
  );
  // 评论插件的 init 仅在挂载点为空（childElementCount === 0）时才会插入 <comment-widget>，
  // 骨架屏不能作为挂载点的子节点，否则组件永远不会被插入，这里改为与挂载点叠放展示
  const mount = document.createElement("div");
  mount.className = "moment-comment-mount";
  const host = document.createElement("div");
  host.id = domId;
  host.setAttribute("aria-busy", "true");
  const skeleton = buildCommentSkeleton();
  mount.append(host, skeleton);
  container.replaceChildren(mount);

  let timer = 0;
  const observer = new MutationObserver(checkMounted);
  const cleanup = () => {
    observer.disconnect();
    window.clearTimeout(timer);
    host.removeAttribute("aria-busy");
    if (stopCommentSkeleton === cleanup) stopCommentSkeleton = null;
  };
  function checkMounted() {
    if (!host.isConnected) {
      cleanup();
      return;
    }
    const mounted = Boolean(host.shadowRoot) || host.childElementCount > 0;
    if (mounted) {
      skeleton.remove();
      cleanup();
    }
  }
  stopCommentSkeleton = cleanup;
  observer.observe(host, { childList: true });
  timer = window.setTimeout(() => {
    skeleton.remove();
    cleanup();
  }, 8000);

  try {
    const widget = await loadCommentWidget();
    if (!host.isConnected) return;
    widget.init(`#${domId}`, { group: COMMENT_GROUP, kind: COMMENT_KIND, name });
    requestAnimationFrame(checkMounted);
  } catch {
    cleanup();
    container.textContent = getMessage("momentCommentLoadFailed");
  }
}

export function initMomentComments(root: ParentNode = document) {
  const dialog = qs<HTMLDialogElement>("#momentCommentDialog");
  const body = dialog ? qs<HTMLElement>("[data-moment-comment-body]", dialog) : null;
  if (!dialog || !body) return;

  if (dialog.dataset.bound !== "true") {
    dialog.dataset.bound = "true";
    qs<HTMLElement>("[data-moment-comment-close]", dialog)?.addEventListener("click", () =>
      dialog.close(),
    );
    // 点击弹层外的遮罩区域关闭
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
    // 关闭后卸载评论组件，下次打开时按新的瞬间重新挂载
    dialog.addEventListener("close", () => {
      clearCommentSkeleton();
      body.replaceChildren();
    });
  }

  qsa<HTMLButtonElement>("[data-moment-comment]", root).forEach((button) => {
    if (button.dataset.bound === "true") return;
    button.dataset.bound = "true";
    const name = button.dataset.momentComment;
    if (!name) return;

    button.addEventListener("click", () => {
      dialog.dataset.commentName = name;
      dialog.dataset.commentGroup = COMMENT_GROUP;
      dialog.dataset.commentKind = COMMENT_KIND;
      dialog.showModal();
      void mountMomentComment(body, name);
    });
  });
}
