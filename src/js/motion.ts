import { setMobileTocOpen } from "./content";
import { getMessage } from "./i18n";
import { prefersReducedMotion, qs, qsa, registerPageCleanup } from "./utils";

/* ---------------- 返回顶部 / 阅读进度 ---------------- */
export function initScrollUi() {
  const progress = qs<HTMLElement>("#readProgress");
  const toTop = qs<HTMLButtonElement>("#toTop");

  let ticking = false;
  // 右下角悬浮按钮（返回顶部 / 移动端目录）统一显隐：
  // 向下滚动阅读时收起，向上滚动时出现，靠近页面顶部时隐藏
  const HIDE_TOP = 400;
  const DIRECTION_DELTA = 4;
  let lastY = window.scrollY;
  let floatingVisible = lastY > HIDE_TOP;

  const update = () => {
    ticking = false;
    const scrolled = window.scrollY;
    const height = document.documentElement.scrollHeight - window.innerHeight;
    if (progress) {
      progress.style.transform = `scaleX(${height > 0 ? Math.min(scrolled / height, 1) : 0})`;
    }

    const tocFab = qs<HTMLElement>("#tocMobile");
    const delta = scrolled - lastY;
    if (scrolled <= HIDE_TOP) {
      floatingVisible = false;
    } else if (delta < -DIRECTION_DELTA) {
      floatingVisible = true;
    } else if (delta > DIRECTION_DELTA) {
      floatingVisible = false;
    }

    // 收起按钮时同步关闭已展开的目录面板，避免面板悬空
    if (!floatingVisible && tocFab?.classList.contains("is-open")) {
      setMobileTocOpen(tocFab, false);
    }
    toTop?.classList.toggle("show", floatingVisible);
    tocFab?.classList.toggle("show", floatingVisible);
    lastY = scrolled;
  };

  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    window.requestAnimationFrame(update);
  };

  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  toTop?.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: prefersReducedMotion ? "auto" : "smooth" });
  });
}

/* ---------------- 滚动浮现 ---------------- */
export function initReveal() {
  const elements = qsa<HTMLElement>(".reveal, .reveal-left");
  if (!elements.length) return;

  if (!("IntersectionObserver" in window) || prefersReducedMotion) {
    elements.forEach((element) => element.classList.add("in"));
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("in");
        observer.unobserve(entry.target);
      });
    },
    { threshold: 0.12, rootMargin: "0px 0px -40px 0px" },
  );
  elements.forEach((element) => observer.observe(element));
  registerPageCleanup(() => observer.disconnect());
}

/* ---------------- 数字增长动画 ---------------- */
export function initCounters() {
  const counters = qsa<HTMLElement>("[data-count]");
  if (!counters.length) return;

  const run = (element: HTMLElement) => {
    const target = Number.parseInt(element.dataset.count ?? "0", 10) || 0;
    if (prefersReducedMotion) {
      element.textContent = String(target);
      return;
    }
    const duration = 1400;
    let start: number | null = null;
    const step = (timestamp: number) => {
      if (start === null) start = timestamp;
      const progress = Math.min((timestamp - start) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      element.textContent = String(Math.round(target * eased));
      if (progress < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };

  if (!("IntersectionObserver" in window)) {
    counters.forEach((element) => {
      element.textContent = element.dataset.count ?? "0";
    });
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        run(entry.target as HTMLElement);
        observer.unobserve(entry.target);
      });
    },
    { threshold: 0.6 },
  );
  counters.forEach((element) => observer.observe(element));
  registerPageCleanup(() => observer.disconnect());
}

/* ---------------- 首页「此刻」与问候 ---------------- */
const DEFAULT_GREETINGS = [
  () => getMessage("greetMorning"),
  () => getMessage("greetNoon"),
  () => getMessage("greetAfternoon"),
  () => getMessage("greetEvening"),
  () => getMessage("greetLateNight"),
];

/** 按访客本地时间返回问候语序号：上午 / 午间 / 下午 / 夜晚 / 深夜 */
function greetingIndexOf(hour: number): number {
  if (hour < 5 || hour >= 23) return 4;
  if (hour < 11) return 0;
  if (hour < 13) return 1;
  if (hour < 18) return 2;
  return 3;
}

export function initClock() {
  const time = qs<HTMLElement>("#nowTime");
  const greet = qs<HTMLElement>("#nowGreet");
  if (!time && !greet) return;

  // 主题设置中以回车分隔，空行忽略；未配置时使用内置文案
  const configured = (greet?.dataset.greetings ?? "")
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
  const greetings = configured.length ? configured : DEFAULT_GREETINGS.map((item) => item());

  const pad = (value: number) => (value < 10 ? `0${value}` : `${value}`);
  const tick = () => {
    const now = new Date();
    if (time) {
      time.textContent = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    }
    if (greet) {
      const index = Math.min(greetingIndexOf(now.getHours()), greetings.length - 1);
      greet.textContent = greetings[index];
    }
  };
  tick();
  const timer = window.setInterval(tick, 1000);
  registerPageCleanup(() => window.clearInterval(timer));
}

/* ---------------- 首页旋转词 ---------------- */
const ROTATE_INTERVAL = 3600;

export function initRotatingWord() {
  const element = qs<HTMLElement>("#rotWord");
  if (!element) return;

  // 与模板端保持同一套分隔规则：换行、逗号、中文逗号、顿号均可分隔，去重并忽略空项
  const words = Array.from(
    new Set(
      (element.dataset.words ?? "")
        .split(/[\r\n,，、]+/)
        .map((word) => word.trim())
        .filter(Boolean),
    ),
  );
  // 服务端已渲染首词，配置不足两条时保持静态展示，避免无意义轮播
  if (words.length < 2) {
    if (words.length === 1) element.textContent = words[0];
    return;
  }

  const canAnimate = !prefersReducedMotion && typeof element.animate === "function";
  const holder = element.closest<HTMLElement>(".rot") ?? element;

  let index = 0;
  let timer = 0;
  let animation: Animation | null = null;
  let disposed = false;
  let hovered = false;
  let inView = true;

  const shouldHold = () => hovered || !inView || document.hidden;

  const clearWidth = () => {
    element.style.width = "";
  };

  const schedule = (delay = ROTATE_INTERVAL) => {
    window.clearTimeout(timer);
    timer = 0;
    if (disposed || shouldHold()) return;
    timer = window.setTimeout(rotate, delay);
  };

  const measureWidth = () => element.getBoundingClientRect().width;

  const rotate = () => {
    if (disposed) return;
    if (shouldHold()) {
      schedule();
      return;
    }

    index = (index + 1) % words.length;
    const nextWord = words[index];
    const fromWidth = measureWidth();

    const swap = () => {
      if (disposed) return;
      element.textContent = nextWord;

      if (!canAnimate) {
        schedule();
        return;
      }

      const toWidth = measureWidth();
      // 先固定为旧词宽度再过渡到新词宽度，避免整句文案随词长变化突然重排
      element.style.width = `${fromWidth}px`;
      void element.offsetWidth;
      element.style.width = `${toWidth}px`;

      const enter = element.animate(
        [
          {
            width: `${fromWidth}px`,
            opacity: 0,
            transform: "translateY(0.45em)",
            filter: "blur(4px)",
          },
          { width: `${toWidth}px`, opacity: 1, transform: "none", filter: "none" },
        ],
        { duration: 520, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)" },
      );
      animation = enter;
      enter.addEventListener("finish", () => {
        animation = null;
        clearWidth();
        schedule();
      });
      enter.addEventListener("cancel", () => {
        animation = null;
        clearWidth();
      });
    };

    if (!canAnimate) {
      swap();
      return;
    }

    animation?.cancel();
    const leave = element.animate(
      [
        { opacity: 1, transform: "none", filter: "none" },
        { opacity: 0, transform: "translateY(-0.35em)", filter: "blur(4px)" },
      ],
      { duration: 220, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" },
    );
    animation = leave;
    leave.finished
      .then(() => {
        if (disposed) return;
        leave.cancel();
        swap();
      })
      .catch(() => {
        if (animation === leave) animation = null;
      });
  };

  // 鼠标悬停、页面不可见或首屏滚出视口时暂停轮播，恢复可见后继续；
  // 仅对支持悬停的设备绑定，避免触屏设备点按后触发 mouseenter 导致轮播一直暂停
  const onEnter = () => {
    hovered = true;
    schedule();
  };
  const onLeave = () => {
    hovered = false;
    schedule();
  };
  if (window.matchMedia("(hover: hover)").matches) {
    holder.addEventListener("mouseenter", onEnter);
    holder.addEventListener("mouseleave", onLeave);
  }

  const onVisibility = () => schedule();
  document.addEventListener("visibilitychange", onVisibility);

  let observer: IntersectionObserver | null = null;
  if ("IntersectionObserver" in window) {
    observer = new IntersectionObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      inView = entry.isIntersecting;
      schedule();
    });
    observer.observe(element);
  }

  schedule();

  registerPageCleanup(() => {
    disposed = true;
    window.clearTimeout(timer);
    timer = 0;
    animation?.cancel();
    animation = null;
    clearWidth();
    holder.removeEventListener("mouseenter", onEnter);
    holder.removeEventListener("mouseleave", onLeave);
    document.removeEventListener("visibilitychange", onVisibility);
    observer?.disconnect();
  });
}
