type HaloSearchWidget = { open(): void };
declare global {
  interface Window {
    SearchWidget?: HaloSearchWidget;
  }
}

/* ---------------- 搜索（plugin-search-widget） ---------------- */
/* 页头不再放置搜索按钮；快捷键与全站动态面板内的搜索入口共用 SearchWidget */
export function initSearch() {
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      // 未安装搜索组件时不拦截快捷键，交还给浏览器 / 其他扩展
      if (!window.SearchWidget) return;
      event.preventDefault();
      window.SearchWidget.open();
    }
  });
}
