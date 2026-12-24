import { qs } from "./utils";

let toastTimer: number | undefined;

function ensureToast(): HTMLElement {
  const existing = qs<HTMLElement>(".narrate-toast");
  if (existing) return existing;

  const toast = document.createElement("div");
  toast.className = "narrate-toast";
  toast.setAttribute("role", "status");
  toast.setAttribute("aria-live", "polite");
  document.body.appendChild(toast);
  return toast;
}

/** 全站统一的轻提示：复用于瞬间点赞、一言点赞 / 复制等交互反馈 */
export function showToast(message: string) {
  const toast = ensureToast();
  toast.textContent = message;
  toast.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 2200);
}
