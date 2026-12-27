import { qs, qsa } from "./utils";

/* ---------------- 子菜单展开 / 收起 ---------------- */
/* 页头移动端与页脚共用：点击箭头切换当前菜单项的子菜单，
   页头桌面端仍以悬停 / 键盘聚焦展开，按钮在其中隐藏 */
function initMenuExpand() {
  qsa<HTMLButtonElement>(".menu-expand").forEach((btn) => {
    btn.addEventListener("click", (event) => {
      // 按钮只负责展开，不触发链接跳转与外层收起逻辑
      event.preventDefault();
      event.stopPropagation();
      const item = btn.closest("li");
      if (!item) return;
      const open = item.classList.toggle("is-open");
      btn.setAttribute("aria-expanded", String(open));
    });
  });
}

/* ---------------- 多语言切换器 ---------------- */
/* details 原生支持键盘展开；这里补齐点击外部收起与 Esc 关闭并还焦点 */
function initLangSwitch() {
  const switchers = qsa<HTMLDetailsElement>(".lang-switch");
  if (!switchers.length) return;

  document.addEventListener("click", (event) => {
    const target = event.target as HTMLElement | null;
    const inside = target?.closest(".lang-switch");
    switchers.forEach((switcher) => {
      if (switcher !== inside) switcher.open = false;
    });
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    const openSwitcher = switchers.find((switcher) => switcher.open);
    if (!openSwitcher) return;
    openSwitcher.open = false;
    qs<HTMLElement>("summary", openSwitcher)?.focus({ preventScroll: true });
  });
}

/* ---------------- 移动端菜单 ---------------- */
export function initNavigation() {
  initMenuExpand();
  initLangSwitch();

  const toggle = qs<HTMLButtonElement>("#navToggle");
  const nav = qs<HTMLElement>("#nav");
  if (!toggle || !nav) return;

  const close = () => {
    nav.classList.remove("nav--open");
    toggle.setAttribute("aria-expanded", "false");
  };

  toggle.addEventListener("click", () => {
    const open = nav.classList.toggle("nav--open");
    toggle.setAttribute("aria-expanded", String(open));
  });
  nav.addEventListener("click", (event) => {
    // 仅真正可跳转的链接才收起菜单；指向首页的分组标签不响应
    if ((event.target as HTMLElement).closest("a[href]")) close();
  });
  // Esc 关闭已展开的菜单
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && nav.classList.contains("nav--open")) close();
  });
  // 点击菜单与按钮以外的区域时收起菜单
  document.addEventListener("click", (event) => {
    if (!nav.classList.contains("nav--open")) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("#nav, #navToggle")) return;
    close();
  });
  // 视口放大到桌面宽度后自动收起，避免残留展开状态
  window.matchMedia("(min-width: 761px)").addEventListener("change", (event) => {
    if (event.matches) close();
  });
}

/* ---------------- 导航选中态 ---------------- */
function normalizePath(path: string) {
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

export function initNavActive() {
  const pathname = normalizePath(window.location.pathname);
  qsa<HTMLAnchorElement>("#nav a[href]").forEach((link) => {
    if (link.target === "_blank" || link.target === "_parent") return;
    let target = "";
    try {
      target = normalizePath(new URL(link.href, window.location.href).pathname);
    } catch {
      return;
    }
    const active =
      target === "/" ? pathname === "/" : pathname === target || pathname.startsWith(`${target}/`);
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
}
