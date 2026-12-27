import { relativeTime } from "./content";
import { formatMessage, getMessage } from "./i18n";
import { qs, qsa } from "./utils";

/* ---------------- 全站动态面板 ---------------- */
const HISTORY_STORAGE = "narrate.history.posts";
const HISTORY_LIMIT = 8;
const MY_COMMENTS_STORAGE = "narrate.activity.comments";
const MY_COMMENTS_LIMIT = 20;
const MY_COMMENT_TEXT_LIMIT = 500;
const COMMENT_IDENTITY_STORAGE = "narrate.activity.commenter";
const COMMENT_ACCOUNT_STORAGE = "halo-comment-custom-account";
const CURRENT_USER_URL = "/apis/api.console.halo.run/v1alpha1/users/-";
const COMMENT_CREATE_RE =
  /\/apis\/api\.halo\.run\/v1alpha1\/comments(?:\/[^/?#]+\/reply)?\/?(?:[?#].*)?$/;

interface HistoryEntry {
  title: string;
  url: string;
  category: string;
  time: number;
}

interface MyCommentEntry {
  id: string;
  text: string;
  title: string;
  url: string;
  time: number;
}

interface GuestIdentity {
  displayName: string;
  hash: string;
}

interface HeaderIdentity {
  displayName: string;
  avatar: string;
  hash: string;
}

interface CommentSubject {
  group: string;
  kind: string;
  name: string;
}

interface CommentResource {
  metadata?: { name?: string; creationTime?: string };
  spec?: {
    raw?: string;
    content?: string;
    creationTime?: string;
    subjectRef?: unknown;
  };
}

interface CapturedComment {
  raw: string;
  subject: CommentSubject | null;
}

interface CalendarMark {
  date: string;
  url: string;
  title: string;
}

const pad2 = (value: number) => String(value).padStart(2, "0");

const COMMENT_HTML_RE = /<\/?[a-z][^>]*>/i;

/** 评论 raw 可能带 HTML 标签（如 <p>），转成单行纯文本，避免面板直接露出标签 */
function cleanCommentText(raw: string): string {
  const value = raw.trim();
  if (!value) return "";
  if (!COMMENT_HTML_RE.test(value)) return value.replace(/\s+/g, " ");
  const spaced = value.replace(/<\/(p|div|li|blockquote|h[1-6]|tr)>|<br\s*\/?>/gi, " ");
  const doc = new DOMParser().parseFromString(spaced, "text/html");
  doc.querySelectorAll("script, style, template").forEach((node) => node.remove());
  doc.querySelectorAll("img").forEach((img) => {
    const alt = img.getAttribute("alt")?.trim();
    img.replaceWith(doc.createTextNode(alt ? ` ${alt} ` : " "));
  });
  return (doc.body.textContent ?? "").replace(/\s+/g, " ").trim();
}

const COMMENT_AVATAR_CONFIG_URL = "/apis/api.commentwidget.halo.run/v1alpha1/config";

interface CommentAvatarConfig {
  enable?: boolean;
  provider?: string;
  providerMirror?: string;
  policy?: string;
}

let avatarConfigRequest: Promise<CommentAvatarConfig | null> | null = null;

/** 读取评论组件的公开头像配置，使面板访客头像与文章评论区保持一致 */
function loadAvatarConfig(): Promise<CommentAvatarConfig | null> {
  if (!avatarConfigRequest) {
    avatarConfigRequest = fetch(COMMENT_AVATAR_CONFIG_URL, {
      headers: { Accept: "application/json" },
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: unknown) => {
        if (!data || typeof data !== "object") return null;
        const avatar = (data as { avatar?: unknown }).avatar;
        if (!avatar || typeof avatar !== "object") return null;
        const config = avatar as CommentAvatarConfig;
        return config.enable ? config : null;
      })
      .catch(() => null);
  }
  return avatarConfigRequest;
}

/** 按评论组件的头像服务规则拼接访客头像地址（gravatar 镜像 / 自定义服务） */
function providerAvatarUrl(config: CommentAvatarConfig, hash: string): string {
  if (!config.enable || !hash) return "";
  const seed = encodeURIComponent(hash);
  const mirror = (config.providerMirror ?? "").trim();
  if (config.provider === "custom") {
    if (!mirror) return "";
    if (/\{(?:hash|seed)\}/.test(mirror)) {
      return mirror.replace(/\{hash\}/g, seed).replace(/\{seed\}/g, seed);
    }
    const index = mirror.indexOf("#");
    const base = index < 0 ? mirror : mirror.slice(0, index);
    const fragment = index < 0 ? "" : mirror.slice(index);
    return `${base}${base.includes("?") ? "&" : "?"}_avatar=${seed}${fragment}`;
  }
  if (!config.provider || config.provider === "gravatar") {
    return `${(mirror || "https://gravatar.com").replace(/\/+$/, "")}/avatar/${seed}`;
  }
  return "";
}

/** 与评论组件相同的头像策略：anonymousUser（默认）/ noAvatarUser / allUser */
function resolveAvatarUrl(
  source: { avatar: string; kind: string; hash: string },
  config: CommentAvatarConfig,
): string {
  const { avatar, kind, hash } = source;
  const providerUrl = providerAvatarUrl(config, hash);
  if (config.policy === "allUser") return providerUrl || avatar;
  if (config.policy === "noAvatarUser") {
    return kind === "Email" || !avatar ? providerUrl || avatar : avatar;
  }
  return kind === "Email" ? providerUrl || avatar : avatar;
}

function commentInitial(comment: HTMLElement): string {
  const name = (comment.querySelector(".activity-comment__name")?.textContent ?? "").trim();
  return Array.from(name)[0] ?? "";
}

/** 没有头像或头像加载失败时，使用昵称首字圆形徽标 */
function showAvatarFallback(comment: HTMLElement, img: HTMLImageElement) {
  const fallback = document.createElement("span");
  fallback.className = "activity-comment__avatar activity-comment__avatar--fallback";
  fallback.setAttribute("aria-hidden", "true");
  fallback.textContent = commentInitial(comment);
  img.replaceWith(fallback);
}

function bindAvatarFallback(comment: HTMLElement, img: HTMLImageElement) {
  img.addEventListener("error", () => showAvatarFallback(comment, img), { once: true });
  if (img.complete && img.naturalWidth === 0) showAvatarFallback(comment, img);
}

function setAvatarImage(comment: HTMLElement, url: string) {
  const current = comment.querySelector<HTMLImageElement>("img.activity-comment__avatar");
  if (current) {
    if (current.getAttribute("src") !== url) current.src = url;
    return;
  }
  const img = document.createElement("img");
  img.className = "activity-comment__avatar";
  img.alt = "";
  img.width = 32;
  img.height = 32;
  img.decoding = "async";
  img.referrerPolicy = "no-referrer";
  img.src = url;
  bindAvatarFallback(comment, img);
  const fallback = comment.querySelector(".activity-comment__avatar--fallback");
  if (fallback) fallback.replaceWith(img);
  else comment.prepend(img);
}

async function upgradeCommentAvatars(dialog: HTMLElement) {
  const comments = qsa<HTMLElement>(".activity-comment[data-avatar-hash]", dialog);
  if (comments.length === 0) return;
  const config = await loadAvatarConfig();
  if (!config) return;
  comments.forEach((comment) => {
    const url = resolveAvatarUrl(
      {
        avatar: comment.dataset.avatar ?? "",
        kind: comment.dataset.avatarKind ?? "",
        hash: comment.dataset.avatarHash ?? "",
      },
      config,
    );
    if (!url) return;
    const current = comment.querySelector<HTMLImageElement>("img.activity-comment__avatar");
    if (current?.getAttribute("src") === url) return;
    setAvatarImage(comment, url);
  });
}

function initComments(dialog: HTMLElement) {
  qsa<HTMLElement>(".activity-comment__text", dialog).forEach((element) => {
    const raw = element.textContent ?? "";
    const cleaned = cleanCommentText(raw);
    if (!cleaned) {
      element.hidden = true;
      return;
    }
    if (cleaned !== raw) element.textContent = cleaned;
    // 评论按两行截断，悬停时给出全文
    element.title = cleaned;
  });

  // 评论者头像加载失败（外链失效 / 权限受限）时回退为昵称首字
  qsa<HTMLElement>(".activity-comment", dialog).forEach((comment) => {
    const img = comment.querySelector<HTMLImageElement>("img.activity-comment__avatar");
    if (img) bindAvatarFallback(comment, img);
  });
}

/**
 * 瞬间正文由插件渲染，末尾会附带标签链接段落（<p><a class="tag">…</a></p>）；
 * 面板已在日期行单独展示标签，这里移除正文内的重复标签链接与空段落
 */
function cleanMomentTexts(dialog: HTMLElement) {
  qsa<HTMLElement>(".activity-moment__text", dialog).forEach((element) => {
    const tagLinks = qsa<HTMLAnchorElement>("a.tag", element);
    if (tagLinks.length === 0) return;
    tagLinks.forEach((link) => {
      const paragraph = link.closest("p");
      link.remove();
      const isOwnParagraph = paragraph && paragraph.closest(".activity-moment__text") === element;
      if (
        isOwnParagraph &&
        !(paragraph.textContent ?? "").trim() &&
        !paragraph.querySelector("img, video, audio")
      ) {
        paragraph.remove();
      }
    });
    if (!(element.textContent ?? "").trim() && !element.querySelector("img, video, audio")) {
      element.hidden = true;
    }
  });
}

function readHistory(): HistoryEntry[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(HISTORY_STORAGE) || "[]");
    if (!Array.isArray(raw)) return [];
    const entries: HistoryEntry[] = [];
    raw.forEach((item) => {
      if (!item || typeof item !== "object") return;
      const record = item as Record<string, unknown>;
      const { title, url, category, time } = record;
      if (typeof title !== "string" || !title.trim()) return;
      if (typeof url !== "string" || !url.startsWith("/") || url.startsWith("//")) return;
      if (typeof time !== "number" || !Number.isFinite(time) || time <= 0) return;
      if (!Number.isFinite(new Date(time).getTime())) return;
      entries.push({
        title: title.trim(),
        url,
        category: typeof category === "string" ? category : "",
        time,
      });
    });
    return entries.slice(0, HISTORY_LIMIT);
  } catch {
    return [];
  }
}

function saveHistory(entries: HistoryEntry[]) {
  try {
    localStorage.setItem(HISTORY_STORAGE, JSON.stringify(entries));
  } catch {
    // 隐私模式下写入失败时仅保留当前页面内状态
  }
}

/** 记录当前文章浏览：仅存标题、路径、分类与时间，不向服务端上传 */
export function recordPostVisit() {
  const titleElement = qs<HTMLElement>(".post-hero__title");
  const content = qs<HTMLElement>(".post-content");
  if (!titleElement || !content) return;
  const title = (titleElement.textContent ?? "").trim();
  const url = `${window.location.pathname}${window.location.search}`;
  if (!title || !url.startsWith("/") || url.startsWith("//")) return;
  const category = (qs<HTMLElement>(".post-hero__cats a")?.textContent ?? "").trim();
  const entries = readHistory().filter((entry) => entry.url !== url);
  entries.unshift({ title, url, category, time: Date.now() });
  saveHistory(entries.slice(0, HISTORY_LIMIT));
  renderHistory();
}

function buildRecordItem(
  entry: { title: string; url: string; meta?: string; time: number; comment?: boolean },
  index: number,
): HTMLLIElement {
  const lang = document.documentElement.lang || undefined;
  const item = document.createElement("li");
  item.className = "activity-history__item";

  const link = document.createElement("a");
  link.className = "activity-history__link";
  link.href = entry.url;

  const number = document.createElement("span");
  number.className = "activity-history__no";
  number.setAttribute("aria-hidden", "true");
  number.textContent = pad2(index + 1);

  const main = document.createElement("span");
  main.className = "activity-history__main";

  const title = document.createElement("span");
  title.className = entry.comment
    ? "activity-history__title activity-history__title--comment"
    : "activity-history__title";
  title.textContent = entry.title;
  if (entry.comment) title.title = entry.title;

  const meta = document.createElement("span");
  meta.className = "activity-history__meta";
  if (entry.meta) {
    const category = document.createElement("span");
    category.className = "activity-history__category";
    category.textContent = entry.meta;
    const dot = document.createElement("i");
    dot.setAttribute("aria-hidden", "true");
    meta.append(category, dot);
  }
  const date = new Date(entry.time);
  const time = document.createElement("time");
  time.dateTime = date.toISOString();
  time.textContent = relativeTime(date.toISOString());
  time.title = date.toLocaleString(lang, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  meta.append(time);

  main.append(title, meta);
  link.append(number, main);
  item.append(link);
  return item;
}

function renderHistory() {
  const dialog = qs<HTMLDialogElement>("#activityPanel");
  if (!dialog) return;
  const list = qs<HTMLOListElement>("[data-activity-history]", dialog);
  const empty = qs<HTMLElement>("[data-activity-history-empty]", dialog);
  if (!list || !empty) return;

  const entries = readHistory();
  list.replaceChildren(
    ...entries.map((entry, index) =>
      buildRecordItem(
        { title: entry.title, url: entry.url, meta: entry.category, time: entry.time },
        index,
      ),
    ),
  );

  list.hidden = entries.length === 0;
  empty.hidden = entries.length > 0;
}

/* ---------------- 我的评论本地缓存与评论者头像 ---------------- */
function readMyComments(): MyCommentEntry[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(MY_COMMENTS_STORAGE) || "[]");
    if (!Array.isArray(raw)) return [];
    const entries: MyCommentEntry[] = [];
    raw.forEach((item) => {
      if (!item || typeof item !== "object") return;
      const record = item as Record<string, unknown>;
      const { id, text, title, url, time } = record;
      if (typeof id !== "string" || !id) return;
      if (typeof text !== "string" || !text.trim()) return;
      if (typeof title !== "string" || !title.trim()) return;
      if (typeof url !== "string" || !url.startsWith("/") || url.startsWith("//")) return;
      if (typeof time !== "number" || !Number.isFinite(time) || time <= 0) return;
      entries.push({ id, text: text.trim(), title: title.trim(), url, time });
    });
    return entries.slice(0, MY_COMMENTS_LIMIT);
  } catch {
    return [];
  }
}

function saveMyComments(entries: MyCommentEntry[]) {
  try {
    localStorage.setItem(MY_COMMENTS_STORAGE, JSON.stringify(entries));
  } catch {
    // 隐私模式下写入失败时仅保留本次会话内的展示
  }
}

function renderMyComments() {
  const dialog = qs<HTMLDialogElement>("#activityPanel");
  if (!dialog) return;
  const list = qs<HTMLOListElement>("[data-activity-my-comments]", dialog);
  const empty = qs<HTMLElement>("[data-activity-my-comments-empty]", dialog);
  if (!list || !empty) return;

  const entries = readMyComments();
  list.replaceChildren(
    ...entries.map((entry, index) =>
      buildRecordItem(
        { title: entry.text, url: entry.url, meta: entry.title, time: entry.time, comment: true },
        index,
      ),
    ),
  );
  list.hidden = entries.length === 0;
  empty.hidden = entries.length > 0;
}

function normalizeSnippet(value: string, limit = 80): string {
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length <= limit) return text;
  return `${text.slice(0, limit).trim()}…`;
}

async function hashEmail(email: string): Promise<string> {
  const value = email.trim().toLowerCase();
  if (!value || !globalThis.crypto?.subtle) return "";
  try {
    const digest = await globalThis.crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(value),
    );
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(
      "",
    );
  } catch {
    return "";
  }
}

function readCommentAccount(): { displayName: string; email: string } | null {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(COMMENT_ACCOUNT_STORAGE) || "{}");
    if (!raw || typeof raw !== "object") return null;
    const record = raw as Record<string, unknown>;
    const displayName = typeof record.displayName === "string" ? record.displayName.trim() : "";
    const email = typeof record.email === "string" ? record.email.trim() : "";
    if (!displayName && !email) return null;
    return { displayName, email };
  } catch {
    return null;
  }
}

function readGuestIdentity(): GuestIdentity | null {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(COMMENT_IDENTITY_STORAGE) || "{}");
    if (!raw || typeof raw !== "object") return null;
    const record = raw as Record<string, unknown>;
    const displayName = typeof record.displayName === "string" ? record.displayName.trim() : "";
    const hash = typeof record.hash === "string" ? record.hash : "";
    if (!displayName && !hash) return null;
    return { displayName, hash };
  } catch {
    return null;
  }
}

function saveGuestIdentity(identity: GuestIdentity) {
  try {
    localStorage.setItem(COMMENT_IDENTITY_STORAGE, JSON.stringify(identity));
  } catch {
    // 隐私模式下忽略写入失败
  }
}

async function resolveGuestIdentity(preferAccount = false): Promise<HeaderIdentity | null> {
  const account = readCommentAccount();
  const stored = readGuestIdentity();
  if (!preferAccount && stored) {
    return {
      displayName: stored.displayName || getMessage("activityAnonymous"),
      avatar: "",
      hash: stored.hash,
    };
  }
  if (account) {
    const hash = account.email ? await hashEmail(account.email) : (stored?.hash ?? "");
    const guest: GuestIdentity = {
      displayName: account.displayName || getMessage("activityAnonymous"),
      hash,
    };
    saveGuestIdentity(guest);
    return { displayName: guest.displayName, avatar: "", hash: guest.hash };
  }
  if (stored) {
    return {
      displayName: stored.displayName || getMessage("activityAnonymous"),
      avatar: "",
      hash: stored.hash,
    };
  }
  return null;
}

async function fetchCurrentUser(): Promise<HeaderIdentity | null> {
  try {
    const response = await fetch(CURRENT_USER_URL, {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
    });
    if (!response.ok) return null;
    const data = (await response.json()) as {
      user?: { metadata?: { name?: string }; spec?: { displayName?: string; avatar?: string } };
    };
    const name = data.user?.metadata?.name ?? "";
    if (!name || name === "anonymousUser") return null;
    const displayName = (data.user?.spec?.displayName ?? "").trim() || name;
    const avatar = (data.user?.spec?.avatar ?? "").trim();
    return { displayName, avatar, hash: "" };
  } catch {
    return null;
  }
}

let headerRenderSeq = 0;
let headerIdentityKey = "";

async function resolveHeaderAvatar(identity: HeaderIdentity): Promise<string> {
  if (!identity.hash) return identity.avatar;
  const config = await loadAvatarConfig();
  if (!config) return identity.avatar;
  return (
    resolveAvatarUrl({ avatar: identity.avatar, kind: "Email", hash: identity.hash }, config) ||
    identity.avatar
  );
}

async function applyHeaderIdentity(identity: HeaderIdentity | null) {
  const seq = ++headerRenderSeq;
  const button = qs<HTMLButtonElement>("#activityBtn");
  if (!button) return;
  const wrap = qs<HTMLElement>("[data-activity-avatar]", button);
  const img = qs<HTMLImageElement>("[data-activity-avatar-img]", button);
  const fallback = qs<HTMLElement>("[data-activity-avatar-fallback]", button);
  if (!wrap || !img || !fallback) return;

  if (!identity) {
    headerIdentityKey = "";
    button.classList.remove("is-avatar");
    wrap.hidden = true;
    img.hidden = true;
    img.onload = null;
    img.onerror = null;
    img.removeAttribute("src");
    fallback.hidden = true;
    fallback.textContent = "";
    return;
  }

  const key = `${identity.displayName}\u0000${identity.avatar}\u0000${identity.hash}`;
  if (button.classList.contains("is-avatar") && key === headerIdentityKey) return;
  headerIdentityKey = key;

  const initial = Array.from(identity.displayName || getMessage("activityAnonymous"))[0] ?? "";
  const showFallback = () => {
    if (seq !== headerRenderSeq) return;
    img.hidden = true;
    img.removeAttribute("src");
    fallback.hidden = false;
    fallback.textContent = initial;
  };

  button.classList.add("is-avatar");
  wrap.hidden = false;
  showFallback();

  const url = await resolveHeaderAvatar(identity);
  if (seq !== headerRenderSeq || !url) return;

  const reveal = () => {
    if (seq !== headerRenderSeq) return;
    fallback.hidden = true;
    img.hidden = false;
  };
  img.onload = reveal;
  img.onerror = showFallback;
  img.alt = "";
  img.src = url;
  if (img.complete) {
    if (img.naturalWidth > 0) reveal();
    else showFallback();
  }
}

let identityRefreshSeq = 0;

async function refreshHeaderIdentity(preferAccount = false) {
  const seq = ++identityRefreshSeq;
  const user = await fetchCurrentUser();
  if (seq !== identityRefreshSeq) return;
  const identity = user ?? (await resolveGuestIdentity(preferAccount));
  if (seq !== identityRefreshSeq) return;
  await applyHeaderIdentity(identity);
}

function parseSubjectRef(value: unknown): CommentSubject | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const kind = typeof record.kind === "string" ? record.kind : "";
  const name = typeof record.name === "string" ? record.name : "";
  if (!kind || !name) return null;
  return { group: typeof record.group === "string" ? record.group : "", kind, name };
}

function resolveCommentContext(subject: CommentSubject | null): { title: string; url: string } {
  const dialog = qs<HTMLDialogElement>("#momentCommentDialog");
  const activeMomentDialog = dialog?.open && dialog.dataset.commentName ? dialog : null;
  const section = qs<HTMLElement>(".comments[data-comment-name]");
  const kind =
    subject?.kind || activeMomentDialog?.dataset.commentKind || section?.dataset.commentKind || "";
  const name =
    subject?.name || activeMomentDialog?.dataset.commentName || section?.dataset.commentName || "";
  const momentsBase =
    (document.documentElement.dataset.momentsUrl || "/moments").replace(/\/+$/, "") || "/moments";

  if (kind === "Moment") {
    let excerpt = "";
    if (activeMomentDialog && name) {
      const trigger = qs<HTMLElement>(`[data-moment-comment="${CSS.escape(name)}"]`);
      excerpt = normalizeSnippet(
        trigger?.closest<HTMLElement>(".mcard")?.querySelector<HTMLElement>(".mcard__text")
          ?.textContent ?? "",
      );
    }
    if (!excerpt) {
      excerpt = normalizeSnippet(qs<HTMLElement>(".moment-detail__body")?.textContent ?? "");
    }
    const url = name ? `${momentsBase}/${encodeURIComponent(name)}` : momentsBase;
    return { title: excerpt || getMessage("activityMomentsLabel"), url };
  }

  const heading = qs<HTMLElement>(".post-hero__title, .page-hero__title")?.textContent ?? "";
  const title =
    normalizeSnippet(section?.dataset.commentTitle || heading) ||
    normalizeSnippet(document.title) ||
    getMessage("activityMomentsLabel");
  const path = `${window.location.pathname}${window.location.search}`;
  const url = path.startsWith("/") && !path.startsWith("//") ? path : "/";
  return { title, url };
}

async function handleCapturedComment(captured: CapturedComment, comment: CommentResource | null) {
  const subject = captured.subject ?? parseSubjectRef(comment?.spec?.subjectRef);
  const raw = captured.raw || comment?.spec?.raw || comment?.spec?.content || "";
  const text = cleanCommentText(raw);
  if (text) {
    const target = resolveCommentContext(subject);
    const id = comment?.metadata?.name || `local-${Date.now()}`;
    const created = comment?.spec?.creationTime || comment?.metadata?.creationTime || "";
    const parsed = created ? new Date(created).getTime() : Number.NaN;
    const time = Number.isFinite(parsed) && parsed > 0 ? parsed : Date.now();
    const entry: MyCommentEntry = {
      id,
      text: normalizeSnippet(text, MY_COMMENT_TEXT_LIMIT),
      title: target.title,
      url: target.url,
      time,
    };
    const entries = readMyComments().filter((item) => item.id !== id);
    entries.unshift(entry);
    saveMyComments(entries.slice(0, MY_COMMENTS_LIMIT));
    renderMyComments();
  }
  // 评论成功后同步刷新页头头像：已登录用户用自身头像，访客按最新评论账号推导
  await refreshHeaderIdentity(true);
}

/** 在评论组件模块求值前拦截提交请求，成功后本地缓存评论并刷新评论者头像 */
function installCommentCapture() {
  const originalFetch = window.fetch.bind(window);
  const patchedFetch: typeof window.fetch = (input, init) => {
    const requestUrl =
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = (
      init?.method ?? (input instanceof Request ? input.method : "GET")
    ).toUpperCase();
    const match = method === "POST" ? COMMENT_CREATE_RE.exec(requestUrl) : null;
    if (!match) return originalFetch(input, init);

    let payload: Record<string, unknown> | null = null;
    if (typeof init?.body === "string") {
      try {
        const parsed: unknown = JSON.parse(init.body);
        if (parsed && typeof parsed === "object") payload = parsed as Record<string, unknown>;
      } catch {
        // 非 JSON 请求体不解析，仍以响应内容作为兜底
      }
    }

    const responsePromise = originalFetch(input, init);
    void responsePromise
      .then(async (response) => {
        if (!response.ok) return;
        let data: unknown = null;
        try {
          data = await response.clone().json();
        } catch {
          data = null;
        }
        const comment = data && typeof data === "object" ? (data as CommentResource) : null;
        await handleCapturedComment(
          {
            raw:
              typeof payload?.raw === "string"
                ? payload.raw
                : typeof payload?.content === "string"
                  ? payload.content
                  : "",
            subject: parseSubjectRef(payload?.subjectRef),
          },
          comment,
        );
      })
      .catch(() => {
        // 本地缓存失败不影响评论组件自身流程
      });
    return responsePromise;
  };
  window.fetch = patchedFetch;
}

function initCalendar(dialog: HTMLElement) {
  const root = qs<HTMLElement>("[data-activity-cal]", dialog);
  const marksTemplate = qs<HTMLTemplateElement>("[data-activity-cal-marks]", dialog);
  if (!root || !marksTemplate) return;
  const title = qs<HTMLElement>("[data-activity-cal-title]", root);
  const grid = qs<HTMLElement>("[data-activity-cal-grid]", root);
  const summary = qs<HTMLElement>("[data-activity-cal-summary]", root);
  const prev = qs<HTMLButtonElement>("[data-activity-cal-prev]", root);
  const next = qs<HTMLButtonElement>("[data-activity-cal-next]", root);
  if (!title || !grid || !summary || !prev || !next) return;

  const marksByDate = new Map<string, CalendarMark[]>();
  const monthKeys = new Set<string>();
  qsa<HTMLElement>("[data-date]", marksTemplate.content).forEach((element) => {
    const date = element.dataset.date ?? "";
    const url = element.dataset.url ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !url) return;
    const mark: CalendarMark = { date, url, title: element.dataset.title ?? "" };
    const existing = marksByDate.get(date);
    if (existing) existing.push(mark);
    else marksByDate.set(date, [mark]);
    monthKeys.add(date.slice(0, 7));
  });

  const months = Array.from(monthKeys).sort();
  const now = new Date();
  const currentKey = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
  const lang = document.documentElement.lang || undefined;
  const monthFormatter = new Intl.DateTimeFormat(lang, { year: "numeric", month: "long" });
  const fullDateFormatter = new Intl.DateTimeFormat(lang, {
    year: "numeric",
    month: "numeric",
    day: "numeric",
  });
  const weekdayFormatter = new Intl.DateTimeFormat(lang, { weekday: "short" });
  // 日历以周日为一周第一天：2024-01-07 是周日
  const weekdayLabels = Array.from({ length: 7 }, (_, index) =>
    weekdayFormatter.format(new Date(2024, 0, 7 + index)),
  );

  // 当前月没有发布时默认展示最近一个有发布的月份，避免打开面板看到空白日历
  let viewYear = now.getFullYear();
  let viewMonth = now.getMonth();
  if (!monthKeys.has(currentKey) && months.length > 0) {
    const latest = months[months.length - 1];
    viewYear = Number(latest.slice(0, 4));
    viewMonth = Number(latest.slice(5, 7)) - 1;
  }

  const render = () => {
    const viewKey = `${viewYear}-${pad2(viewMonth + 1)}`;
    title.textContent = monthFormatter.format(new Date(viewYear, viewMonth, 1));

    const cells: HTMLElement[] = [];
    weekdayLabels.forEach((label) => {
      const cell = document.createElement("span");
      cell.className = "activity-cal__week";
      cell.setAttribute("aria-hidden", "true");
      cell.textContent = label;
      cells.push(cell);
    });

    const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
    for (let index = 0; index < firstWeekday; index += 1) {
      const cell = document.createElement("span");
      cell.className = "activity-cal__day activity-cal__day--empty";
      cell.setAttribute("aria-hidden", "true");
      cells.push(cell);
    }

    const todayKey = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    let monthPostCount = 0;

    for (let day = 1; day <= daysInMonth; day += 1) {
      const dateKey = `${viewKey}-${pad2(day)}`;
      const dayMarks = marksByDate.get(dateKey) ?? [];
      const isToday = dateKey === todayKey;
      let cell: HTMLElement;

      if (dayMarks.length > 0) {
        monthPostCount += dayMarks.length;
        const link = document.createElement("a");
        link.className = "activity-cal__day has-posts";
        link.href = dayMarks[0].url;
        link.textContent = String(day);
        const dateLabel = fullDateFormatter.format(new Date(viewYear, viewMonth, day));
        const titles = dayMarks
          .map((mark) => mark.title)
          .filter(Boolean)
          .join(" / ");
        link.title = titles ? `${dateLabel} · ${titles}` : dateLabel;
        if (isToday) {
          link.classList.add("is-today");
          link.setAttribute("aria-current", "date");
        }
        cell = link;
      } else {
        const span = document.createElement("span");
        span.className = "activity-cal__day";
        span.textContent = String(day);
        if (isToday) {
          span.classList.add("is-today");
          span.setAttribute("aria-current", "date");
        }
        cell = span;
      }
      cells.push(cell);
    }

    grid.replaceChildren(...cells);
    summary.textContent =
      monthPostCount > 0
        ? formatMessage("activityCalendarSummary", monthPostCount)
        : getMessage("activityCalendarEmpty");

    const previousMonth = [...months].reverse().find((key) => key < viewKey);
    const nextMonth = months.find((key) => key > viewKey);
    prev.disabled = !previousMonth;
    next.disabled = !nextMonth;
    prev.dataset.month = previousMonth ?? "";
    next.dataset.month = nextMonth ?? "";
  };

  const goTo = (key: string) => {
    if (!key) return;
    viewYear = Number(key.slice(0, 4));
    viewMonth = Number(key.slice(5, 7)) - 1;
    render();
  };

  prev.addEventListener("click", () => goTo(prev.dataset.month ?? ""));
  next.addEventListener("click", () => goTo(next.dataset.month ?? ""));
  render();
}

/** 关闭动态面板（Swup 页面切换前调用，避免弹窗滞留） */
export function closeActivityPanel() {
  const dialog = qs<HTMLDialogElement>("#activityPanel");
  if (dialog?.open) dialog.close();
}

export function initActivity() {
  const dialog = qs<HTMLDialogElement>("#activityPanel");
  if (!dialog) return;
  const trigger = qs<HTMLButtonElement>("#activityBtn");
  const body = qs<HTMLElement>("[data-activity-body]", dialog);
  const panelTop = qs<HTMLElement>(".activity-panel__top", dialog);
  const panelFoot = qs<HTMLElement>(".activity-panel__foot", dialog);
  const closeButton = qs<HTMLButtonElement>("[data-activity-close]", dialog);
  const scrim = qs<HTMLElement>("[data-activity-scrim]");
  const mobileQuery = window.matchMedia("(max-width: 760px)");
  const tabs = qsa<HTMLButtonElement>("[role='tab']", dialog);
  const panes = qsa<HTMLElement>("[role='tabpanel']", dialog);
  const tabIndicator = qs<HTMLElement>("[data-activity-tab-indicator]", dialog);
  let currentTab = tabs.find((tab) => tab.getAttribute("aria-selected") === "true") ?? tabs[0];
  // 移动端以非模态浮层从页头下方展开，桌面端仍为带遮罩的居中模态弹窗
  let sheetMode = false;

  const moveTabIndicator = (activeTab: HTMLButtonElement) => {
    if (!tabIndicator || !activeTab || activeTab.offsetWidth === 0) return;
    tabIndicator.style.width = `${activeTab.offsetWidth}px`;
    tabIndicator.style.transform = `translate3d(${activeTab.offsetLeft}px, 0, 0)`;
  };

  const selectTab = (activeTab: HTMLButtonElement, focus = false) => {
    const changed = activeTab !== currentTab;
    currentTab = activeTab;
    tabs.forEach((tab) => {
      const active = tab === activeTab;
      tab.setAttribute("aria-selected", active ? "true" : "false");
      tab.tabIndex = active ? 0 : -1;
      if (active && focus) tab.focus();
    });
    panes.forEach((pane) => {
      const active = pane.id === activeTab.getAttribute("aria-controls");
      pane.hidden = !active;
      pane.classList.remove("is-entering");
      if (active && changed) {
        // 强制回流以重新触发新面板的淡入上移动效
        void pane.offsetWidth;
        pane.classList.add("is-entering");
      }
    });
    moveTabIndicator(activeTab);
    if (body) body.scrollTop = 0;
  };

  /**
   * 把弹窗高度固定为两个标签页中较高者的自然高度，
   * 切换「全站动态 / 我的互动」时面板高度不再上下跳动；超出视口时仍由 max-height 限制并内部滚动
   */
  const syncDialogHeight = () => {
    if (!dialog.open) return;
    if (!body || !panelTop || !panelFoot) {
      dialog.style.height = "";
      return;
    }
    let tallest = 0;
    panes.forEach((pane) => {
      const wasHidden = pane.hidden;
      if (wasHidden) pane.hidden = false;
      tallest = Math.max(tallest, pane.offsetHeight);
      if (wasHidden) pane.hidden = true;
    });
    if (tallest === 0) {
      dialog.style.height = "";
      return;
    }
    const bodyStyle = getComputedStyle(body);
    const bodyPadding =
      (parseFloat(bodyStyle.paddingTop) || 0) + (parseFloat(bodyStyle.paddingBottom) || 0);
    const borders = dialog.offsetHeight - dialog.clientHeight;
    dialog.style.height = `${Math.ceil(panelTop.offsetHeight + panelFoot.offsetHeight + bodyPadding + tallest + borders)}px`;
  };

  const open = () => {
    if (dialog.open) return;
    renderHistory();
    renderMyComments();
    // 首次打开时按评论组件配置补全访客头像，避免页面加载阶段发起额外请求
    void upgradeCommentAvatars(dialog);
    sheetMode = mobileQuery.matches;
    if (sheetMode) {
      // 移动端使用非模态浮层：不占据顶层，页头保持可见可操作，遮罩只压暗页头以下内容
      dialog.show();
      scrim?.classList.add("is-visible");
      closeButton?.focus({ preventScroll: true });
    } else {
      dialog.showModal();
    }
    // 需在 showModal 之后重置：面板处于 display:none 时设置 scrollTop 不会生效，重新打开会停留在旧位置
    if (body) body.scrollTop = 0;
    syncDialogHeight();
    // 首次定位滑块时关闭过渡，避免打开面板时滑块从左侧伸长；之后切换标签再平滑滑动
    if (tabIndicator) {
      tabIndicator.style.transition = "none";
      moveTabIndicator(currentTab);
      void tabIndicator.offsetWidth;
      tabIndicator.style.transition = "";
    } else {
      moveTabIndicator(currentTab);
    }
    trigger?.setAttribute("aria-expanded", "true");
  };

  const close = () => {
    if (dialog.open) dialog.close();
  };

  trigger?.addEventListener("click", () => {
    // 移动端浮层展开时页头按钮仍可点击，再次点击入口即收起
    if (dialog.open && sheetMode) {
      close();
      return;
    }
    open();
  });
  closeButton?.addEventListener("click", close);
  scrim?.addEventListener("click", close);

  dialog.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    // 模态弹窗点击原生遮罩关闭；移动端非模态浮层的遮罩由 activity-scrim 处理
    if (target === dialog && !sheetMode) {
      close();
      return;
    }
    if (target.closest("[data-activity-search]")) {
      close();
      window.SearchWidget?.open();
      return;
    }
    if (target.closest("a[href]")) close();
  });

  dialog.addEventListener("close", () => {
    trigger?.setAttribute("aria-expanded", "false");
    scrim?.classList.remove("is-visible");
    sheetMode = false;
  });

  // 移动端非模态浮层不提供原生 Esc 关闭与外部点击关闭，这里补齐
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && dialog.open && sheetMode) {
      event.preventDefault();
      close();
    }
  });
  document.addEventListener("click", (event) => {
    if (!dialog.open || !sheetMode) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (dialog.contains(target) || trigger?.contains(target)) return;
    close();
  });

  // 窗口尺寸变化或字体加载完成后同步滑块位置与面板高度
  const syncLayout = () => {
    if (!dialog.open) return;
    // 视口跨越移动端断点时收起面板，避免模态与非模态状态错位
    if (sheetMode !== mobileQuery.matches) {
      close();
      return;
    }
    moveTabIndicator(currentTab);
    syncDialogHeight();
  };
  window.addEventListener("resize", syncLayout);
  if (tabIndicator && "ResizeObserver" in window) {
    const tabList = tabIndicator.parentElement;
    if (tabList) {
      new ResizeObserver(() => {
        if (dialog.open) moveTabIndicator(currentTab);
      }).observe(tabList);
    }
  }
  if (document.fonts?.ready) void document.fonts.ready.then(syncLayout);

  // 面板打开时按 Ctrl / ⌘ + K 先关闭面板，再交由全局搜索快捷键打开搜索组件
  document.addEventListener(
    "keydown",
    (event) => {
      if (!dialog.open || !window.SearchWidget) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") close();
    },
    true,
  );

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => selectTab(tab));
    tab.addEventListener("keydown", (event) => {
      let nextIndex = index;
      if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
      else if (event.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === "Home") nextIndex = 0;
      else if (event.key === "End") nextIndex = tabs.length - 1;
      else return;
      event.preventDefault();
      const nextTab = tabs[nextIndex];
      if (nextTab) selectTab(nextTab, true);
    });
  });

  // 评论事件作为身份刷新兜底（评论请求拦截可能在组件内部静默失败）
  const onCommentEvent = () => {
    renderMyComments();
    void refreshHeaderIdentity(true);
  };
  window.addEventListener("halo:comment:created", onCommentEvent);
  window.addEventListener("halo:comment-reply:created", onCommentEvent);

  initComments(dialog);
  cleanMomentTexts(dialog);
  initCalendar(dialog);
  renderHistory();
  renderMyComments();
  void refreshHeaderIdentity();
}

installCommentCapture();
