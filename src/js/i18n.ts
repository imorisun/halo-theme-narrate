export interface NarrateMessages {
  lightboxLabel: string;
  lightboxClose: string;
  lightboxPrevious: string;
  lightboxNext: string;
  lightboxFallbackAlt: string;
  swupVisit: string;
  swupUrl: string;
  themeToLight: string;
  themeToDark: string;
  captchaRefresh: string;
  justNow: string;
  minutesAgo: string;
  hoursAgo: string;
  daysAgo: string;
  monthDay: string;
  readTimeFallback: string;
  greetMorning: string;
  greetNoon: string;
  greetAfternoon: string;
  greetEvening: string;
  greetLateNight: string;
  hitoLike: string;
  hitoSharedSentence: string;
  hitoAnonymous: string;
  hitoRefresh: string;
  hitoShare: string;
  hitoReadOriginal: string;
  hitoEmptyTitle: string;
  hitoEmptyHint: string;
  hitoRefreshFailed: string;
  hitoLoadFailed: string;
  hitoMissingName: string;
  hitoAlreadyLiked: string;
  hitoThanks: string;
  hitoLikeFailed: string;
  hitoCopied: string;
  hitoCopyFailed: string;
  momentLike: string;
  momentLiked: string;
  momentAlreadyLiked: string;
  momentLikeFailed: string;
  momentCommentLoadFailed: string;
  activityCalendarSummary: string;
  activityCalendarEmpty: string;
  activityAnonymous: string;
  activityMomentsLabel: string;
}

declare global {
  interface Window {
    narrateI18n?: Partial<NarrateMessages>;
  }
}

/** 模板未注入消息时的兜底文案 */
const fallbackMessages: NarrateMessages = {
  lightboxLabel: "图片预览",
  lightboxClose: "关闭图片预览",
  lightboxPrevious: "上一张图片",
  lightboxNext: "下一张图片",
  lightboxFallbackAlt: "图片预览",
  swupVisit: "已打开：{title}",
  swupUrl: "已打开新页面：{url}",
  themeToLight: "切换到浅色模式",
  themeToDark: "切换到深色模式",
  captchaRefresh: "点击刷新验证码",
  justNow: "刚刚",
  minutesAgo: "{0}分钟前",
  hoursAgo: "{0}小时前",
  daysAgo: "{0}天前",
  monthDay: "{0}月{1}日",
  readTimeFallback: "约 {0} 分钟",
  greetMorning: "早安，新的一天。",
  greetNoon: "午安，记得好好吃饭。",
  greetAfternoon: "下午好，慢慢来。",
  greetEvening: "夜色温柔，适合写字。",
  greetLateNight: "夜深了，写点什么吧。",
  hitoLike: "点赞",
  hitoSharedSentence: "分享的句子",
  hitoAnonymous: "佚名",
  hitoRefresh: "换一句",
  hitoShare: "分享",
  hitoReadOriginal: "阅读原文 →",
  hitoEmptyTitle: "这个分类下还没有句子",
  hitoEmptyHint: "换个分类看看，或到后台「工具 → 轻言管理」添加句子。",
  hitoRefreshFailed: "换句失败，请稍后重试",
  hitoLoadFailed: "加载失败，请稍后重试",
  hitoMissingName: "句子信息缺失，请刷新页面后重试",
  hitoAlreadyLiked: "已经点过赞啦",
  hitoThanks: "谢谢你的喜欢",
  hitoLikeFailed: "点赞失败，请稍后重试",
  hitoCopied: "分享链接已复制",
  hitoCopyFailed: "复制失败，请手动复制地址栏链接",
  momentLike: "点赞",
  momentLiked: "已点赞",
  momentAlreadyLiked: "已经点过赞啦",
  momentLikeFailed: "点赞失败，请稍后重试",
  momentCommentLoadFailed: "评论组件加载失败，请稍后重试。",
  activityCalendarSummary: "当月发布 {0} 篇",
  activityCalendarEmpty: "当月暂无发布",
  activityAnonymous: "匿名访客",
  activityMomentsLabel: "瞬间",
};

/** 读取由 Halo i18n 注入到页面的界面文案 */
export function getMessage(key: keyof NarrateMessages): string {
  return window.narrateI18n?.[key] || fallbackMessages[key];
}

/** 按 {0}、{1} 占位替换消息参数 */
export function formatMessage(key: keyof NarrateMessages, ...values: (string | number)[]): string {
  return getMessage(key).replace(/\{(\d+)\}/g, (match, index: string) => {
    const value = values[Number(index)];
    return value === undefined ? match : String(value);
  });
}
