import { formatMessage, getMessage } from "./i18n";
import { prefersReducedMotion, qs, qsa, registerPageCleanup } from "./utils";

/* ---------------- 相对时间 ---------------- */
export function relativeTime(value: string): string {
  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) return "";
  const diff = Date.now() - timestamp;
  if (diff < 60_000) return getMessage("justNow");
  if (diff < 3_600_000) return formatMessage("minutesAgo", Math.floor(diff / 60_000));
  if (diff < 86_400_000) return formatMessage("hoursAgo", Math.floor(diff / 3_600_000));
  if (diff < 2_592_000_000) return formatMessage("daysAgo", Math.floor(diff / 86_400_000));

  const date = new Date(timestamp);
  const today = new Date();
  const pad = (value: number) => (value < 10 ? `0${value}` : `${value}`);
  return date.getFullYear() === today.getFullYear()
    ? formatMessage("monthDay", date.getMonth() + 1, date.getDate())
    : `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function initRelativeTimes() {
  qsa<HTMLTimeElement>("time[data-relative]").forEach((element) => {
    const datetime = element.getAttribute("datetime") ?? "";
    const text = relativeTime(datetime);
    if (!text) return;
    // 把服务端渲染的原始日期保留在 title 中，悬停即可查看精确时间
    if (!element.title) element.title = (element.textContent ?? "").trim();
    element.textContent = text;
  });
}

/* ---------------- 阅读时长 ---------------- */
export function initReadTime() {
  const content = qs<HTMLElement>(".post-content");
  if (!content) return;
  const targets = qsa<HTMLElement>("[data-read-time]");
  if (!targets.length) return;

  const length = (content.textContent ?? "").replace(/\s+/g, "").length;
  const minutes = Math.max(1, Math.ceil(length / 350));
  targets.forEach((target) => {
    target.textContent = (target.dataset.readTimeTemplate ?? getMessage("readTimeFallback"))
      .replace("{n}", String(minutes))
      .replace("{0}", String(minutes));
  });
}

/* ---------------- 文章目录 ---------------- */
/** 切换移动端悬浮目录面板的展开状态，并同步按钮的无障碍状态 */
export function setMobileTocOpen(toc: HTMLElement, open: boolean) {
  toc.classList.toggle("is-open", open);
  qs<HTMLButtonElement>(".toc-fab__toggle", toc)?.setAttribute("aria-expanded", String(open));
}

export function initToc() {
  const content = qs<HTMLElement>(".post-content");
  const lists = qsa<HTMLUListElement>(".toc__list");
  const widget = qs<HTMLElement>("#tocWidget");
  const mobile = qs<HTMLElement>("#tocMobile");
  if (!content || !lists.length) return;

  const headings = qsa<HTMLHeadingElement>("h2, h3", content);
  if (!headings.length) {
    if (widget) widget.hidden = true;
    if (mobile) {
      mobile.hidden = true;
      setMobileTocOpen(mobile, false);
    }
    // 没有实际目录时让正文收窄居中
    (widget ?? mobile)?.closest(".post")?.classList.add("post--no-toc");
    return;
  }

  // 与 CSS 的 --anchor-offset 保持同一避让高度，读取失败时回退
  const anchorOffset =
    Number.parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue("--anchor-offset"),
    ) || 88;

  let serial = 0;
  const links: { element: HTMLAnchorElement; id: string }[] = [];
  lists.forEach((list) => list.replaceChildren());

  headings.forEach((heading) => {
    if (!heading.id) {
      serial += 1;
      heading.id = `h-${serial}`;
    }
    const id = heading.id;

    // 桌面侧栏与移动端悬浮目录共用同一份标题数据，分别生成列表项
    lists.forEach((list) => {
      const item = document.createElement("li");
      item.className = heading.tagName === "H3" ? "lvl-3" : "lvl-2";
      const link = document.createElement("a");
      link.href = `#${id}`;
      link.textContent = heading.textContent ?? "";
      // 目录使用自定义滚动偏移，禁止 Swup 再次接管锚点跳转
      link.setAttribute("data-no-swup", "");
      link.addEventListener("click", (event) => {
        event.preventDefault();
        if (mobile) setMobileTocOpen(mobile, false);
        const top = heading.getBoundingClientRect().top + window.scrollY - anchorOffset;
        window.scrollTo({ top, behavior: prefersReducedMotion ? "auto" : "smooth" });
        history.replaceState(null, "", `#${id}`);
      });
      item.appendChild(link);
      list.appendChild(item);
      links.push({ element: link, id });
    });
  });

  // 移动端悬浮目录：按钮切换展开状态，点击外部或按 Esc 收起，切回桌面宽度后重置
  if (mobile) {
    const toggle = qs<HTMLButtonElement>(".toc-fab__toggle", mobile);
    const isOpen = () => mobile.classList.contains("is-open");
    const close = () => setMobileTocOpen(mobile, false);
    toggle?.addEventListener("click", () => setMobileTocOpen(mobile, !isOpen()));
    const closeOnOutside = (event: MouseEvent) => {
      if (!isOpen()) return;
      const target = event.target as Node | null;
      if (target && mobile.contains(target)) return;
      close();
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !isOpen()) return;
      close();
      toggle?.focus({ preventScroll: true });
    };
    const desktopQuery = window.matchMedia("(min-width: 1001px)");
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) close();
    };
    document.addEventListener("click", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    desktopQuery.addEventListener("change", closeOnDesktop);
    registerPageCleanup(() => {
      document.removeEventListener("click", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
      desktopQuery.removeEventListener("change", closeOnDesktop);
    });
  }

  if (!("IntersectionObserver" in window)) return;

  // 桌面侧栏目录滑块：按当前激活项的位置与高度平滑移动，形成类似滚动条的切换效果
  const tocNav = widget ? qs<HTMLElement>(".toc__nav", widget) : null;
  const indicator = widget ? qs<HTMLElement>(".toc__indicator", widget) : null;
  let activeId = "";

  const syncIndicator = () => {
    if (!tocNav || !indicator || !widget?.offsetParent) return;
    const activeLink = qs<HTMLAnchorElement>("#tocList a.active", widget);
    if (!activeLink) {
      indicator.classList.remove("is-visible");
      return;
    }
    const navRect = tocNav.getBoundingClientRect();
    const linkRect = activeLink.getBoundingClientRect();
    indicator.style.height = `${linkRect.height}px`;
    indicator.style.transform = `translateY(${linkRect.top - navRect.top}px)`;
    indicator.classList.add("is-visible");
  };

  const setActive = (id: string) => {
    if (!id || id === activeId) return;
    activeId = id;
    links.forEach(({ element, id: linkId }) => {
      element.classList.toggle("active", linkId === activeId);
    });
    syncIndicator();
  };

  // 容器尺寸变化（断点切换、字体加载导致换行）时重新对齐滑块
  if (tocNav && "ResizeObserver" in window) {
    const resizeObserver = new ResizeObserver(() => syncIndicator());
    resizeObserver.observe(tocNav);
    registerPageCleanup(() => resizeObserver.disconnect());
  }

  // 首次进入文章时默认高亮首个章节，避免页面顶部没有任何指示条
  setActive(headings[0].id);

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        setActive(entry.target.id);
      });
    },
    { rootMargin: "-80px 0px -70% 0px", threshold: 0 },
  );
  headings.forEach((heading) => observer.observe(heading));
  registerPageCleanup(() => observer.disconnect());
}
