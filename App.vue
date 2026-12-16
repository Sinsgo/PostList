<script setup lang="ts">
import { computed, watch, ref, nextTick, onMounted, reactive } from "vue";
import {
  Sun,
  Sunrise,
  CalendarDays,
  Layers,
  PenLine,
  Images,
  Inbox,
  CheckCheck,
  Trash2,
  Flame,
  Settings2,
  Plus,
  Search,
  SlidersHorizontal,
  ChevronRight,
  Check,
  CheckCircle2,
  Eye,
  Ellipsis,
  CalendarClock,
  Folder,
  Tags,
  Boxes,
  Link2,
  Copy,
  ArrowUpRight,
  ImagePlus,
  X,
  ArrowRight,
  Clock3,
  RefreshCw,
  Star,
  Film,
  ArrowLeft,
  CalendarPlus,
  FolderOpen,
  ClipboardPaste,
  FileText,
  ChevronDown,
  Moon,
  Monitor,
  ArchiveRestore,
} from "lucide-vue-next";
type Attachment = {
  key: string;
  name: string;
  automatic?: boolean;
  source?: string;
  method?: string;
};
type MediaState = { status: string; why?: string; sources?: Attachment[] };
const media = ref<{
  enabled: boolean;
  advisor: boolean;
  used: number;
  limit: number;
  busy: boolean;
  manualBusy?: boolean;
  result?: { seq: number; message: string };
  lastError: string;
  tasks: Record<string, MediaState>;
}>({
  enabled: true,
  advisor: false,
  used: 0,
  limit: 5,
  busy: false,
  lastError: "",
  tasks: {},
});
function material(op: string, id?: string, value?: number | boolean) {
  const state = call("material", { op, id, value });
  if (!state) return;
  media.value = state;
  if (op === "redo" || op === "scan")
    toast(op === "scan" ? "正在扫描素材…" : "已加入重做队列");
  else if (op === "pause" || op === "resume")
    toast(state.enabled ? "已恢复自动配图" : "已暂停自动配图");
}
function sourceOf(row: Post, a: Attachment) {
  const meta =
    media.value.tasks[row.id]?.sources?.find((x) => x.key === a.key) || a;
  return [meta.method, meta.source].filter(Boolean).join(" · ");
}
function removeAuto(row: Post) {
  row.attachments = row.attachments.filter((a) => !a.automatic);
  row.need = "素材待补充";
  save(row);
  toast("已移除自动素材，后续扫描会保留此选择");
}

type Post = Record<
  | "id"
  | "body"
  | "title"
  | "status"
  | "category"
  | "tags"
  | "series"
  | "sourceUrl"
  | "sourceDate"
  | "mediaHint"
  | "videoHint"
  | "notes"
  | "scheduled"
  | "actual"
  | "url"
  | "priority"
  | "need"
  | "views"
  | "likes"
  | "bookmarks"
  | "replies"
  | "reposts",
  string
> & {
  deleted: boolean;
  attachments: Attachment[];
  manual: boolean;
  rev: number;
  rank: number;
  hot?: boolean;
  unread?: boolean;
  noMedia?: boolean;
  batchDate?: string;
};
const api = (window as any).api;
const posts = ref<Post[]>([]),
  custom = ref<string[]>([]),
  base = ref(""),
  sync = ref<any>({}),
  home = ref(""),
  msg = ref(""),
  noticeId = ref(0),
  error = ref(""),
  selected = ref(""),
  view = ref("最近7天"),
  q = ref(""),
  filter = ref(""),
  catFilter = ref(""),
  popup = ref(""),
  catName = ref(""),
  theme = ref(localStorage.theme || "auto"),
  seriesBox = ref<HTMLInputElement>(),
  titleBox = ref<HTMLInputElement>(),
  search = ref<HTMLInputElement>(),
  editor = ref<HTMLElement>(),
  feed = ref<HTMLElement>();
const pending = reactive(new Set<string>());
const saved = computed(() => !pending.has(selected.value));
let timer = 0,
  errorAction = "";
function toast(s: string) {
  noticeId.value++;
  msg.value = s;
  clearTimeout(timer);
  timer = window.setTimeout(() => (msg.value = ""), 3100);
}
function call(k: string, v?: any) {
  try {
    const result = api.call(
      k,
      v === undefined ? undefined : JSON.parse(JSON.stringify(v)),
    );
    if (!pending.size && errorAction === k) error.value = "";
    return result;
  } catch (e: any) {
    msg.value = "";
    if (!pending.size || k === "save") {
      errorAction = k;
      error.value = e.message;
    } else toast(e.message);
    if (
      [
        "files",
        "paste",
        "copy",
        "image",
        "reveal",
        "material",
        "categories",
      ].includes(k)
    )
      return null;
    throw e;
  }
}
function load() {
  const d = call("data");
  sync.value = d.sync;
  if (d.media.result && d.media.result.seq !== media.value.result?.seq)
    toast(d.media.result.message);
  media.value = d.media;
  base.value = d.base;
  home.value = d.root;
  custom.value = d.categories || [];
  // A failed edit belongs to one post. Keep it in memory while accepting other changes.
  const local = new Map(posts.value.map((p) => [p.id, p]));
  const incoming: Post[] = d.posts.map((row: Post) => {
    const previous = local.get(row.id);
    local.delete(row.id);
    return previous && (pending.has(row.id) || previous.rev === row.rev)
      ? previous
      : row;
  });
  for (const row of local.values()) if (pending.has(row.id)) incoming.push(row);
  if (
    incoming.length !== posts.value.length ||
    incoming.some((row, i) => row !== posts.value[i])
  )
    posts.value = incoming;
}
function reload() {
  if (
    pending.size &&
    !window.confirm("重新载入会放弃未保存的本地编辑。已复制需要保留的内容吗？")
  )
    return;
  pending.clear();
  error.value = "";
  posts.value = [];
  load();
  toast("已重新载入本地数据");
}
const nav = [
  ["今天", Sun, "#e89d19"],
  ["明天", Sunrise, "#ef7546"],
  ["最近7天", CalendarDays, "#4879e8"],
  ["全部待发", Layers, "#5982db"],
  ["灵感箱", Inbox, "#8662dd"],
  ["今日热点", Flame, "#f35c42"],
  ["还没写完", PenLine, "#9280d3"],
  ["缺少素材", Images, "#c38544"],
  ["已发布", CheckCheck, "#32a077"],
  ["回收站", Trash2, "#8b929e"],
] as const;
const defaults = [
  "AI 实验",
  "模型对比",
  "热点资讯",
  "吐槽段子",
  "个人观点",
  "开发日常",
  "实用技巧",
  "灵感记录",
];
const palette = [
  "#527cf3",
  "#9972df",
  "#ef8050",
  "#edb03f",
  "#dc6996",
  "#35a387",
  "#55a9ce",
  "#969ba8",
];
const categories = computed(() => [
  ...new Set([
    ...defaults,
    ...custom.value,
    ...posts.value.map((p) => p.category).filter(Boolean),
  ]),
]);
const series = computed(() => [
  ...new Set(posts.value.map((p) => p.series).filter(Boolean)),
]);
const color = (name: string) =>
  palette[categories.value.indexOf(name) % palette.length] || "#adb2bc";
const states = ["草稿", "待确认", "待审核", "待发布", "已发布"],
  needs = ["纯文字", "需要配图", "需要视频", "素材已准备", "素材待补充"];
const metrics = [
  ["views", "查看"],
  ["likes", "点赞"],
  ["replies", "回复"],
  ["reposts", "转发"],
  ["bookmarks", "收藏"],
] as const;
function iso(d = new Date()) {
  return new Date(+d - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
const today = ref(iso().slice(0, 10));
function day(n: number) {
  const d = new Date(today.value + "T12:00");
  d.setDate(d.getDate() + n);
  return iso(d).slice(0, 10);
}
const week = ref(0);
function caption(k: string) {
  if (!k) return "灵感箱";
  let d = new Date(k + "T12:00");
  return (
    (d.getFullYear() === new Date().getFullYear()
      ? ""
      : d.getFullYear() + "年") +
    (d.getMonth() + 1) +
    "月" +
    d.getDate() +
    "日  周" +
    "日一二三四五六"[d.getDay()]
  );
}
const video = (a: Attachment) => /\.(mov|mp4|webm|m4v)$/.test(a.key);
const priority = (p: Post) =>
  ["true", "1", "high", "top", "优先", "高", "优先推荐"].includes(
    p.priority.toLowerCase(),
  );
const published = (p: Post) => p.status === "已发布";
const missing = (p: Post) => {
  const task = media.value.tasks[p.id];
  if (!p.noMedia && task && !published(p)) {
    if (["待补充", "待复核", "部分就绪", "等待重试"].includes(task.status))
      return true;
    if (
      ["略过", "纯文字"].includes(task.status) &&
      !p.attachments.length &&
      (p.mediaHint || !["需要配图", "需要视频"].includes(p.need))
    )
      return false;
  }
  return (
    p.need !== "纯文字" &&
    (p.need === "素材待补充" ||
      !p.attachments.length ||
      (p.need === "需要视频" && !p.attachments.some(video)) ||
      (p.need === "需要配图" && !p.attachments.some((a) => !video(a))))
  );
};
function match(p: Post, v: string) {
  if (v === "回收站") return p.deleted;
  if (p.deleted) return false;
  if (v.startsWith("系列/")) return p.series === v.slice(3);
  if (v === "已发布") return published(p);
  if (published(p)) return false;
  if (v === "今日热点") return p.hot && !p.scheduled;
  if (v === "缺少素材") return missing(p);
  if (p.hot && !p.scheduled) return false;
  const d = p.scheduled.slice(0, 10);
  switch (v) {
    case "今天":
      return d === today.value;
    case "明天":
      return d === day(1);
    case "最近7天":
      return d >= today.value && d < day(7);
    case "全部待发":
      return true;
    case "灵感箱":
      return !d;
    case "还没写完":
      return p.status === "草稿" || !p.body.trim();

    default:
      return v.startsWith("分类/") && p.category === v.slice(3);
  }
}
const count = (v: string) =>
  posts.value.filter((p) => match(p, v) && (v !== "今日热点" || p.unread))
    .length;

const hot = computed(() => view.value === "今日热点");
const title = computed(() => view.value.replace(/^(分类|系列)\//, ""));
function time(p: Post) {
  return published(p) ? p.actual || p.scheduled : p.scheduled;
}
const filtered = computed(() =>
  posts.value
    .filter(
      (p) =>
        match(p, view.value) &&
        (!filter.value ||
          filter.value === p.status ||
          filter.value === p.need) &&
        (!catFilter.value || catFilter.value === p.category) &&
        [
          p.title,
          p.body,
          p.category,
          p.tags,
          p.series,
          p.notes,
          p.sourceUrl,
          p.mediaHint,
          p.videoHint,
          ...p.attachments.map((a) => a.name),
        ]
          .join(" ")
          .toLowerCase()
          .includes(q.value.trim().toLowerCase()),
    )
    .sort((a, b) =>
      hot.value
        ? Number(priority(b)) - Number(priority(a)) ||
          String(b.batchDate).localeCompare(String(a.batchDate))
        : (time(a) || "z").localeCompare(time(b) || "z") || a.rank - b.rank,
    ),
);
// The detail and every action must target a row in the current results.
const active = computed(() =>
  filtered.value.find((p) => p.id === selected.value),
);
watch([q, filter, catFilter], () => {
  collapsed.clear();
  feed.value?.scrollTo(0, 0);
  if (!active.value) {
    selected.value = hot.value ? "" : filtered.value[0]?.id || "";
    nextTick(() => editor.value?.scrollTo(0, 0));
  }
});
watch(active, (now, old) => {
  if (
    old &&
    !now &&
    ["preview", "publish", "media", "more", "schedule"].includes(popup.value)
  )
    popup.value = "";
});
const groups = computed(() => {
  let map = new Map<string, Post[]>();
  for (const p of filtered.value) {
    let key = hot.value
      ? priority(p)
        ? "优先推荐"
        : "待审核"
      : time(p).slice(0, 10);
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(p);
  }
  return Array.from(map);
});
const collapsed = reactive(new Set<string>());
function select(p?: Post, read = true) {
  selected.value = p?.id || "";
  popup.value = "";
  if (p?.unread && read && !p.deleted) {
    p.unread = false;
    save(p);
  }
  nextTick(() => editor.value?.scrollTo(0, 0));
}
function go(v: string, id = "") {
  view.value = v;
  q.value = filter.value = catFilter.value = "";
  week.value = 0;
  collapsed.clear();
  select(
    id
      ? posts.value.find((p) => p.id === id)
      : hot.value
        ? undefined
        : filtered.value[0],
    false,
  );
  feed.value?.scrollTo(0, 0);
  if (id)
    nextTick(() =>
      feed.value
        ?.querySelector(".current")
        ?.scrollIntoView({ block: "nearest" }),
    );
}
function save(...ps: Post[]) {
  for (const p of ps) pending.add(p.id);
  const revs = call("save", ps);
  ps.forEach((p, i) => {
    p.rev = revs[i];
    pending.delete(p.id);
  });
  if (!pending.size && errorAction === "save") error.value = "";
  // Keep the current editor alive when its own text no longer matches the search.
  const current = ps.find((p) => p.id === selected.value);
  if (current && !active.value) {
    if (match(current, view.value))
      q.value = filter.value = catFilter.value = "";
    else if (
      (view.value.startsWith("系列/") || view.value.startsWith("分类/")) &&
      !current.deleted
    ) {
      go(
        published(current)
          ? "已发布"
          : current.hot && !current.scheduled
            ? "今日热点"
            : "全部待发",
        current.id,
      );
    }
  }
}
function createInSeries() {
  newDraft();
  nextTick(() => seriesBox.value?.focus());
}
function create() {
  newDraft();
}
function newDraft(when = "") {
  const v = view.value,
    d =
      v === "明天"
        ? day(1)
        : ["今天", "最近7天"].includes(v)
          ? today.value
          : "";
  const p: Post = call("blank");
  p.category = v.startsWith("分类/") ? title.value : "";
  p.series = v.startsWith("系列/") ? title.value : "";
  p.scheduled = when || (d ? d + "T12:00" : "");
  save(p);
  posts.value.push(p);
  go(
    when
      ? "全部待发"
      : d || v.startsWith("系列/") || v.startsWith("分类/")
        ? v
        : "灵感箱",
    p.id,
  );
  nextTick(() => titleBox.value?.focus());
}
function publish(p: Post) {
  p.status = "已发布";
  p.actual = iso();
  save(p);
  go("已发布", p.id);
  toast("已归档，可补充链接和互动数据");
}
function status(p: Post, v: string) {
  if (v === "已发布") {
    popup.value = "publish";
    return;
  }
  const was = published(p);
  p.status = v;
  if (was) p.actual = "";
  save(p);
  if (was) toast("已退回" + v);
  if (was || !match(p, view.value))
    go(p.hot && !p.scheduled ? "今日热点" : "全部待发", p.id);
}
function setMetric(p: Post, key: (typeof metrics)[number][0], event: Event) {
  const field = event.target as HTMLInputElement;
  if (!field.validity.valid || (field.value && !/^\d+$/.test(field.value))) {
    field.value = p[key];
    toast("请填写非负整数");
    return;
  }
  p[key] = field.value;
  save(p);
}
function changeStatus(p: Post, event: Event) {
  const node = event.target as HTMLSelectElement;
  const v = node.value;
  node.value = p.status;
  status(p, v);
}
function trash(p: Post) {
  p.deleted = !p.deleted;
  save(p);
  if (p.deleted) {
    select(filtered.value[0], false);
    toast("已移入回收站");
  } else {
    toast("已恢复帖子");
    go(
      published(p) ? "已发布" : p.hot && !p.scheduled ? "今日热点" : "全部待发",
      p.id,
    );
  }
}
function canMoveToTomorrow(row: Post) {
  return row.scheduled.slice(0, 10) < day(1);
}
function planShortcut(row: Post) {
  if (!canMoveToTomorrow(row)) return openPlan(row.scheduled.slice(0, 10), row);
  schedule(row, day(1) + "T" + (row.scheduled.slice(11) || "12:00"));
}
function schedule(p: Post, t: string) {
  if (t === p.scheduled) {
    popup.value = "";
    toast(t ? "计划时间未变" : "这条帖子还没有排期");
    return;
  }
  p.scheduled = t;
  collapsed.delete(t.slice(0, 10));
  p.rank = 0;
  p.unread = false;
  save(p);
  popup.value = "";
  if (!match(p, view.value))
    go(
      published(p) ? "已发布" : t ? "全部待发" : p.hot ? "今日热点" : "灵感箱",
      p.id,
    );
  toast(t ? "已安排到 " + t.replace("T", " ") : "已取消排期");
}
const dragged = ref<Post>(),
  target = ref(""),
  calendar = ref(""),
  clock = ref("12:00"),
  planId = ref(""),
  attachment = ref(-1),
  preview = ref(0);
const planned = computed(() =>
  filtered.value.find((row) => row.id === planId.value),
);
function openPlan(date = today.value, row = active.value) {
  calendar.value = date;
  clock.value = row?.scheduled.slice(11) || "12:00";
  planId.value = row?.id || "";
  popup.value = "schedule";
}
function scheduleDay(date: string) {
  const row = active.value;
  if (!row) return openPlan(date);
  schedule(row, date + "T" + (row.scheduled.slice(11) || "12:00"));
}
const planHint = computed(() => {
  if (!planned.value && planId.value) return "这条帖子已不在列表中，请重新选择";
  if (!planned.value && filtered.value.length) return "请先选择一条热点";
  if (!calendar.value || !clock.value) return "请填写日期和时间";
  if (planned.value?.scheduled === calendar.value + "T" + clock.value)
    return "当前排期未变，请调整日期或时间";
  return "";
});
function confirmPlan() {
  if (planHint.value) return;
  const when = calendar.value + "T" + clock.value;
  if (planned.value) return schedule(planned.value, when);
  if (!hot.value || filtered.value.length || planId.value) return;
  newDraft(when);
  toast("已安排到 " + when.replace("T", " "));
}
function drop(d: string, before?: Post, after = false) {
  const p = dragged.value;
  target.value = "";
  dragged.value = undefined;
  if (
    !p ||
    published(p) ||
    p.deleted ||
    p === before ||
    before?.deleted ||
    (before && published(before))
  )
    return;
  if (d === "pick") {
    openPlan(p.scheduled.slice(0, 10) || today.value, p);
    return;
  }
  if (before && !published(before) && !hot.value) {
    const list = posts.value
      .filter(
        (x) => !published(x) && !x.deleted && x.scheduled === before.scheduled,
      )
      .sort((a, b) => a.rank - b.rank);
    const from = list.indexOf(p);
    if (from >= 0) list.splice(from, 1);
    const to = list.indexOf(before) + (after ? 1 : 0);
    if (from === to) return toast("帖子位置未变");
    p.scheduled = before.scheduled;
    p.unread = false;
    list.splice(to, 0, p);
    list.forEach((x, i) => (x.rank = i));
    save(...list);
    toast(
      from >= 0
        ? "已调整顺序"
        : p.scheduled
          ? "已安排到 " + p.scheduled.replace("T", " ")
          : "已取消排期",
    );
  } else schedule(p, d ? d + "T" + (p.scheduled.slice(11) || "12:00") : "");
}
function add(p: Post, files: Attachment[] | null) {
  if (!files) return;
  if (!files.length) return toast("已取消添加素材");
  p.attachments.push(...files);
  if (["纯文字", "素材待补充"].includes(p.need)) p.need = "素材已准备";
  save(p);
  toast("已添加 " + files.length + " 个附件");
}
function paste(p: Post) {
  const item = call("paste");
  if (item) add(p, [item]);
}
function reorder(p: Post, i: number) {
  if (attachment.value < 0) return;
  p.attachments.splice(i, 0, ...p.attachments.splice(attachment.value, 1));
  attachment.value = -1;
  save(p);
}
function remove(p: Post, i: number) {
  p.attachments.splice(i, 1);
  if (!p.attachments.length) p.need = "素材待补充";
  save(p);
  toast("已移除附件");
}
function copy(p: Post) {
  if (call("copy", p.body) !== null) toast("正文已复制");
}
function showFile(key: string) {
  if (call("reveal", key) !== null) toast("已请求在文件夹中显示素材");
}
function copyImage(key: string) {
  if (call("image", key) !== null) toast("图片已复制");
}
async function link(url: string) {
  try {
    await api.link(url);
    toast("已交给默认浏览器打开");
  } catch {
    toast("无法打开，请检查网页链接");
  }
}
const duplicateCategory = computed(() =>
  categories.value.includes(catName.value.trim()),
);
function category() {
  const n = catName.value.trim();
  if (!n || duplicateCategory.value) return;
  const updated = [...custom.value, n];
  if (call("categories", updated) === null) return;
  custom.value = updated;
  catName.value = "";
  go("分类/" + n);
  toast("已添加分类「" + n + "」");
}
const syncBusy = ref(false);
async function inbox(action: string) {
  if (syncBusy.value) return;
  syncBusy.value = true;
  try {
    const result = await api.inbox(action);
    load();
    if (result.canceled) toast("已取消，收件目录未更改");
    else if (result.error) toast(result.error);
    else if (!result.mode) toast("PostList 已暂停本地收件");
    else
      toast(
        "已扫描 " + result.total + " 个日包，新增 " + result.added + " 条热点",
      );
  } catch (err: any) {
    toast(err.message);
  } finally {
    syncBusy.value = false;
  }
}
function dataAction(k: string, fmt?: string) {
  if (k === "restore" && pending.size) {
    toast("请先处理未保存的编辑");
    return;
  }
  let r;
  try {
    r = call(k, fmt);
  } catch {
    return;
  }
  if (r) {
    if (k === "restore") posts.value = [];
    load();
    if (k === "restore") go("最近7天");
    toast((k === "restore" ? "恢复完成，原数据备份在 " : "已保存至 ") + r);
  } else toast("已取消操作");
}
function toggle(k: string) {
  popup.value = popup.value === k ? "" : k;
}
function setTheme(t: string) {
  theme.value = t;
  localStorage.theme = t;
}
const modal = computed(
  () => !!popup.value && !["more", "filter"].includes(popup.value),
);
let origin: HTMLElement | null = null;
watch(modal, (open) => {
  if (open) {
    msg.value = "";
    origin = document.activeElement as HTMLElement | null;
    nextTick(() => {
      const dialog = document.querySelector(".dialog");
      const first =
        dialog?.querySelector<HTMLElement>("form select, form input") ||
        dialog?.querySelector<HTMLElement>(".close");
      first?.focus({ preventScroll: true });
    });
  } else {
    const previous = origin;
    origin = null;
    nextTick(() => {
      if (previous?.isConnected && document.activeElement === document.body)
        previous.focus({ preventScroll: true });
    });
  }
});
const p = active;
const job = computed(() =>
  p.value ? media.value.tasks[p.value.id] : undefined,
);

load();
go("最近7天");
if (!filtered.value.length) go("全部待发");
const showId = new URLSearchParams(location.search).get("post");
const initial = posts.value.find((row) => row.id === showId && !row.deleted);
if (initial)
  go(
    initial.series
      ? "系列/" + initial.series
      : published(initial)
        ? "已发布"
        : initial.hot && !initial.scheduled
          ? "今日热点"
          : "全部待发",
    initial.id,
  );
let refreshAfterDrag = false;
api.change(() => {
  if (dragged.value || attachment.value >= 0) {
    refreshAfterDrag = true;
    return;
  }
  load();
});
watch([dragged, attachment], () => {
  if (refreshAfterDrag && !dragged.value && attachment.value < 0) {
    refreshAfterDrag = false;
    load();
  }
});
setInterval(() => (today.value = iso().slice(0, 10)), 30000);
onMounted(() => {
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") popup.value = "";
    if (
      popup.value &&
      popup.value !== "filter" &&
      (e.metaKey || e.ctrlKey) &&
      ["n", "f"].includes(e.key)
    ) {
      e.preventDefault();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key === "n") {
      e.preventDefault();
      create();
    }
    if ((e.metaKey || e.ctrlKey) && e.key === "f") {
      e.preventDefault();
      search.value?.focus();
    }
    if (
      popup.value === "media" &&
      p.value &&
      ["ArrowLeft", "ArrowRight"].includes(e.key)
    ) {
      let n = p.value.attachments.length;
      preview.value =
        (preview.value + (e.key === "ArrowLeft" ? -1 : 1) + n) % n;
    }
  });
  window.addEventListener("paste", (e) => {
    if (
      (!popup.value || popup.value === "filter") &&
      p.value &&
      !p.value.deleted &&
      e.clipboardData?.files[0]?.type.startsWith("image/")
    ) {
      e.preventDefault();
      paste(p.value);
    }
  });
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    if (
      (!popup.value || popup.value === "filter") &&
      e.dataTransfer?.files.length &&
      p.value &&
      !p.value.deleted
    )
      add(
        p.value,
        call(
          "files",
          Array.from(e.dataTransfer.files).map((f) => api.path(f)),
        ),
      );
  });
});
</script>
<template>
  <main :class="theme">
    <aside :inert="modal">
      <header :class="{ mac: api.mac }">
        <b class="logo"><Check /></b>PostList
      </header>
      <nav>
        <template v-for="([name, icon, c], i) in nav" :key="name">
          <hr v-if="i === 6" />
          <button
            :class="{ active: view === name, over: target === name }"
            @click="go(name)"
            @dragover.prevent="
              if (dragged && (i < 2 || i === 4)) target = name;
            "
            @dragleave="target = ''"
            @drop="i < 2 ? drop(day(i)) : i === 4 ? drop('') : null"
          >
            <component :is="icon" :style="{ color: c }" />{{ name
            }}<small :class="{ badge: i === 5 && count(name) }">{{
              count(name) || ""
            }}</small>
          </button>
        </template>
        <h4>系列</h4>
        <button
          v-for="s of series"
          :title="s"
          :class="{ active: view === '系列/' + s }"
          @click="go('系列/' + s)"
        >
          <Boxes /><span>{{ s }}</span>
        </button>
        <button v-if="!series.length" @click="createInSeries">
          <Plus />在新帖中添加系列
        </button>
        <h4>
          分类<button title="添加分类" @click="popup = 'category'">
            <Plus />
          </button>
        </h4>
        <button
          v-for="c of categories"
          :class="{ active: view === '分类/' + c }"
          @click="go('分类/' + c)"
        >
          <i :style="{ background: color(c) }"></i><span>{{ c }}</span
          ><small>{{ count("分类/" + c) || "" }}</small>
        </button>
      </nav>
      <footer>
        <button title="设置与数据" @click="popup = 'settings'">
          <Settings2 />设置与数据</button
        ><button
          aria-label="收件设置"
          :title="sync.error || sync.state"
          @click="popup = 'inbox'"
        >
          <Folder :class="{ warn: sync.error }" />
        </button>
      </footer>
    </aside>
    <section class="middle" :inert="modal">
      <header>
        <label class="search"
          ><Search /><input
            ref="search"
            v-model="q"
            placeholder="搜索当前列表"
            @input="collapsed.clear()"
          /><button v-if="q" title="清除搜索" @click="q = ''"><X /></button
          ><small v-else>{{ api.mac ? "⌘ F" : "Ctrl F" }}</small></label
        >
        <button
          :title="filter || catFilter ? '清除筛选' : '筛选'"
          :class="{ active: filter || catFilter }"
          @click="
            filter || catFilter
              ? (filter = catFilter = popup = '')
              : toggle('filter')
          "
        >
          <SlidersHorizontal /></button
        ><button class="primary" @click="create"><Plus />新建帖子</button>
      </header>
      <div class="headline">
        <h1>{{ title }}</h1>
        <small>{{ filtered.length }}</small>
        <div class="spacer"></div>
        <button
          v-if="hot"
          :disabled="syncBusy"
          @click="sync.mode ? inbox('scan') : (popup = 'inbox')"
          :title="sync.mode ? '重新扫描本地收件目录' : '收件设置'"
        >
          <RefreshCw />{{ syncBusy ? "处理中…" : sync.state }}</button
        ><button
          v-else
          title="全部折叠或展开"
          :disabled="!groups.length"
          :class="{
            folded:
              groups.length && groups.every(([key]) => collapsed.has(key)),
          }"
          @click="
            groups.some(([key]) => collapsed.has(key))
              ? collapsed.clear()
              : groups.forEach((g) => collapsed.add(g[0]))
          "
        >
          <ChevronDown />
        </button>
      </div>
      <div class="filters" v-if="popup === 'filter' || filter || catFilter">
        <select v-model="filter">
          <option value="">所有状态</option>
          <option v-for="s of [...states, ...needs]">{{ s }}</option></select
        ><select v-model="catFilter">
          <option value="">所有分类</option>
          <option v-for="c of categories">{{ c }}</option></select
        ><button @click="filter = catFilter = popup = ''">清除</button>
      </div>
      <div v-if="hot" class="notice">
        <button title="收件设置" @click="popup = 'inbox'">
          {{
            sync.error ||
            (!sync.mode
              ? "本地收件已暂停"
              : sync.last
                ? "上次本地扫描 " +
                  new Date(sync.last).toLocaleString("zh-CN", { hour12: false })
                : "尚未扫描")
          }}
          · 收件设置
        </button>
      </div>
      <div v-if="dragged || hot" class="rail" :class="{ floating: !hot }">
        <button title="上周" @click="week -= 7"><ArrowLeft /></button
        ><button
          v-for="n in 7"
          @click="scheduleDay(day(week + n - 1))"
          :title="day(week + n - 1)"
          @dragover.prevent="target = day(week + n - 1)"
          :class="{ over: target === day(week + n - 1) }"
          @drop="drop(day(week + n - 1))"
        >
          {{
            week === 0 && n === 1
              ? "今天"
              : day(week + n - 1)
                  .slice(5)
                  .replace("-", "/")
          }}</button
        ><button @click="week += 7" title="下周"><ArrowRight /></button
        ><button
          title="任意日期"
          @dragover.prevent="target = 'pick'"
          :class="{ over: target === 'pick' }"
          @drop="drop('pick')"
          @click="openPlan()"
        >
          <CalendarPlus />
        </button>
      </div>
      <div v-if="view.startsWith('系列/')" class="breakdown">
        已发布 {{ filtered.filter(published).length }}　待发
        {{ filtered.filter((a) => !published(a)).length }}
      </div>
      <div class="scroll" ref="feed">
        <div v-for="[d, list] of groups" class="group" :key="d">
          <button
            class="date"
            :aria-expanded="!collapsed.has(d)"
            :class="{ over: target === 'group' + d }"
            @click="collapsed.has(d) ? collapsed.delete(d) : collapsed.add(d)"
            @dragover.prevent="if (dragged && !hot) target = 'group' + d;"
            @drop="!hot && drop(d)"
          >
            <ChevronRight :class="{ down: !collapsed.has(d) }" /><strong
              v-if="!hot && (d === today || d === day(1))"
              >{{ d === today ? "今天" : "明天" }}</strong
            >{{ hot ? d : caption(d) }}<small>{{ list.length }}</small>
          </button>
          <template v-if="!collapsed.has(d)">
            <article
              v-for="a of list"
              :key="a.id"
              tabindex="0"
              :class="{
                current: selected === a.id,
                insert: target === 'item' + a.id,
                unread: a.unread,
              }"
              @click="select(a)"
              @keydown.enter.self="select(a)"
              :draggable="!published(a) && !a.deleted"
              @dragstart="
                dragged = a;
                $event.dataTransfer?.setData('text/plain', a.title);
              "
              @dragend="
                dragged = undefined;
                target = '';
              "
              @dragover.prevent="
                if (dragged && !hot && !published(a)) target = 'item' + a.id;
              "
              @drop="
                !hot &&
                drop(
                  d,
                  a,
                  $event.clientY >
                    (
                      $event.currentTarget as HTMLElement
                    ).getBoundingClientRect().top +
                      ($event.currentTarget as HTMLElement).offsetHeight / 2,
                )
              "
            >
              <span
                v-if="a.deleted || published(a)"
                class="ring"
                :title="a.deleted ? '在回收站中' : '已发布'"
              >
                <Trash2 v-if="a.deleted" /><CheckCircle2 v-else class="good" />
              </span>
              <button
                v-else
                class="ring"
                title="标记已发布"
                @click.stop="
                  select(a);
                  popup = 'publish';
                "
              >
                <span></span>
              </button>
              <div class="summary">
                <b
                  ><Star v-if="priority(a)" class="star" />{{
                    a.title || "未命名帖子"
                  }}</b
                >
                <p>{{ a.body || "尚未填写正文" }}</p>
                <div class="line">
                  <template v-if="time(a)"
                    ><Clock3 />{{ time(a).slice(11) }}</template
                  ><template v-if="a.category"
                    ><i :style="{ background: color(a.category) }"></i
                    >{{ a.category }}</template
                  ><em>{{ a.status }}</em
                  ><span v-if="missing(a)" class="warn">待补充</span
                  ><span v-if="a.hot">{{ a.sourceDate || a.batchDate }}</span>
                </div>
              </div>
              <div class="thumb" v-if="a.attachments.length">
                <video
                  v-if="video(a.attachments[0])"
                  :src="base + a.attachments[0].key"
                  muted
                  preload="metadata"
                /><img v-else :src="base + a.attachments[0].key" /><small
                  v-if="a.attachments.length > 1"
                  >{{ a.attachments.length }}</small
                >
              </div>
            </article>
          </template>
        </div>
        <div class="empty" v-if="!filtered.length">
          <component :is="hot ? Flame : Inbox" /><b>{{
            q || filter || catFilter
              ? "没有匹配的帖子"
              : hot
                ? "暂无待审核热点"
                : "这里还没有帖子"
          }}</b>
          <button
            v-if="q || filter || catFilter"
            @click="q = filter = catFilter = popup = ''"
          >
            清除搜索和筛选
          </button>
          <button v-else-if="hot" :disabled="syncBusy" @click="inbox('pick')">
            <FolderOpen />{{ sync.folder ? "更改收件目录" : "选择收件目录" }}
          </button>
          <button v-else @click="create">新建帖子</button>
        </div>
      </div>
    </section>
    <section class="detail" :inert="modal" v-if="p" :key="p.id">
      <header>
        <small><CheckCheck />{{ saved ? "已自动保存" : "尚未保存" }}</small>
        <div class="spacer"></div>
        <button @click="popup = 'preview'"><Eye />预览</button
        ><button title="更多操作" @click="toggle('more')"><Ellipsis /></button>
      </header>
      <div class="more" v-if="popup === 'more'">
        <button
          v-if="!published(p) && !p.deleted && canMoveToTomorrow(p)"
          @click="planShortcut(p)"
        >
          <ArrowRight />{{ p.scheduled ? "延期到明天" : "安排到明天" }}</button
        ><button
          v-if="!published(p) && !p.deleted"
          @click="openPlan(p.scheduled.slice(0, 10) || today)"
        >
          <CalendarDays />重新安排时间</button
        ><button @click="trash(p)">
          <Trash2 />{{ p.deleted ? "恢复帖子" : "移入回收站" }}
        </button>
      </div>
      <div class="scroll edit" ref="editor">
        <fieldset :disabled="p.deleted">
          <input
            class="title"
            v-model="p.title"
            ref="titleBox"
            @input="save(p)"
            placeholder="内部标题"
            aria-label="内部标题"
          />
          <textarea
            class="body"
            aria-label="正文"
            v-model="p.body"
            @input="save(p)"
            placeholder="写下准备发布的内容…"
          ></textarea>
          <div class="counter">
            <small>{{ Array.from(p.body).length }} 字</small
            ><button
              @click="copy(p)"
              :disabled="!p.body.trim()"
              :title="p.body.trim() ? '仅复制正文' : '请先填写正文'"
            >
              <Copy />复制正文
            </button>
          </div>
          <hr />
          <div class="planTime">
            <CalendarClock /><label for="plan-time">计划时间</label>
            <input
              id="plan-time"
              type="datetime-local"
              :value="p.scheduled"
              @change="schedule(p, ($event.target as HTMLInputElement).value)"
            />
            <button
              v-if="!published(p) && !p.deleted"
              :title="
                canMoveToTomorrow(p)
                  ? p.scheduled
                    ? '延期到明天'
                    : '安排到明天'
                  : '重新安排时间'
              "
              @click="planShortcut(p)"
            >
              <template v-if="canMoveToTomorrow(p)"><Sunrise />明天</template>
              <template v-else><CalendarDays />改期</template>
            </button>
          </div>
          <label
            ><CheckCircle2 />发布状态<select
              :value="p.status"
              class="state"
              @change="changeStatus(p, $event)"
            >
              <option v-for="s in states">{{ s }}</option></select
            ><button
              :class="{ star: priority(p) }"
              @click="
                p.priority = priority(p) ? '' : 'high';
                save(p);
                if (hot) collapsed.delete(priority(p) ? '优先推荐' : '待审核');
                toast(priority(p) ? '已设为优先推荐' : '已取消优先推荐');
              "
              aria-label="优先推荐"
              :aria-pressed="priority(p)"
              :title="priority(p) ? '取消优先推荐' : '优先推荐'"
            >
              <Star /></button
          ></label>
          <template v-if="published(p)"
            ><label
              ><CalendarDays />实际时间<input
                v-model="p.actual"
                type="datetime-local"
                @change="save(p)" /></label
            ><label
              ><Link2 />帖子链接<input
                v-model="p.url"
                placeholder="https://x.com/…"
                @input="save(p)"
            /></label>
            <div class="metrics">
              <div v-for="[k, v] of metrics">
                {{ v
                }}<input
                  type="number"
                  min="0"
                  placeholder="—"
                  :value="p[k]"
                  :aria-label="v"
                  @input="setMetric(p, k, $event)"
                />
              </div></div
          ></template>
          <label
            ><Folder />分类<span class="field"
              ><i :style="{ background: color(p.category) }"></i
              ><select v-model="p.category" @change="save(p)">
                <option value="">未分类</option>
                <option v-for="c of categories">{{ c }}</option>
              </select></span
            ></label
          >
          <label
            ><Tags />标签<input
              placeholder="添加标签，用空格分隔"
              v-model="p.tags"
              @input="save(p)"
          /></label>
          <label
            ><Boxes />所属系列<input
              list="series"
              ref="seriesBox"
              placeholder="选择或输入系列"
              v-model="p.series"
              @input="save(p)" /><datalist id="series">
              <option v-for="s of series" :value="s" /></datalist
          ></label>
          <label
            ><Link2 />来源链接<input
              v-model="p.sourceUrl"
              placeholder="粘贴原文链接"
              @input="save(p)" /><button
              v-if="p.sourceUrl"
              title="打开原文"
              @click="link(p.sourceUrl)"
            >
              <ArrowUpRight /></button
          ></label>
          <small v-if="p.sourceDate">原文日期 {{ p.sourceDate }}</small>
          <hr />
          <div class="assets">
            <b>素材</b
            ><select v-model="p.need" @change="save(p)">
              <option v-for="n in needs">{{ n }}</option>
            </select>
            <div class="spacer"></div>
            <button title="粘贴图片" @click="paste(p)">
              <ClipboardPaste /></button
            ><button
              v-if="p.attachments.length"
              title="打开素材所在文件夹"
              @click="showFile(p.attachments[0].key)"
            >
              <FolderOpen />
            </button>
          </div>
          <div class="gallery">
            <div
              class="tile"
              v-for="(a, i) of p.attachments"
              :key="a.key + i"
              draggable="true"
              @dragstart="attachment = i"
              @dragend="attachment = -1"
              @drop="reorder(p, i)"
              :title="a.name"
            >
              <button
                @click="
                  preview = i;
                  popup = 'media';
                "
                title="查看素材"
              >
                <video v-if="video(a)" :src="base + a.key" muted /><img
                  v-else
                  :src="base + a.key"
                  draggable="false"
                /></button
              ><button title="删除附件" @click="remove(p, i)"><X /></button>
            </div>
            <button
              title="添加素材"
              aria-label="添加素材"
              class="add"
              :class="{ wide: !p.attachments.length }"
              @click="add(p, call('files'))"
            >
              <ImagePlus />{{
                p.attachments.length ? "" : "点击添加、拖入或粘贴素材"
              }}
            </button>
          </div>
          <div class="materialStatus" v-if="!p.deleted && !published(p)">
            <div class="materialLine">
              <strong>自动配图</strong>
              <span :class="{ warn: job?.why }">{{
                p.noMedia
                  ? "此帖已禁用"
                  : !media.enabled
                    ? "已暂停"
                    : job?.status || "待检查"
              }}</span>
              <div class="spacer"></div>
              <button
                v-if="!p.noMedia"
                :disabled="!media.enabled || media.manualBusy"
                :title="
                  !media.enabled
                    ? '请先在设置中恢复配图'
                    : media.manualBusy
                      ? '正在处理上一次请求'
                      : '重新检查素材，保留手动调整'
                "
                @click="material('redo', p.id)"
              >
                <RefreshCw />重做
              </button>
              <button
                @click="
                  p.noMedia = !p.noMedia;
                  save(p);
                  toast(
                    p.noMedia
                      ? '已禁用此帖的自动配图'
                      : media.enabled
                        ? '已启用此帖的自动配图'
                        : '此帖已启用，恢复全局配图后生效',
                  );
                "
              >
                {{ p.noMedia ? "启用此帖" : "禁用此帖" }}
              </button>
            </div>
            <div class="why" v-if="!p.noMedia && job?.why">{{ job.why }}</div>
            <details v-if="p.attachments.some((a) => sourceOf(p!, a))">
              <summary>素材出处与顺序</summary>
              <div v-for="(a, i) in p.attachments" :key="a.key + i">
                {{ i + 1 }} · {{ a.name }} · {{ sourceOf(p, a) || "手动添加" }}
              </div>
            </details>
            <button
              v-if="p.attachments.some((a) => a.automatic)"
              @click="removeAuto(p)"
            >
              移除自动素材
            </button>
          </div>
          <label class="note"
            ><Images />配图建议<textarea
              v-model="p.mediaHint"
              rows="1"
              placeholder="添加配图建议"
              @input="save(p)"
            />
          </label>
          <label class="note"
            ><Film />视频建议<textarea
              v-model="p.videoHint"
              rows="1"
              placeholder="添加视频建议"
              @input="save(p)"
            />
          </label>
          <label class="note"
            ><PenLine />私人备注<textarea
              v-model="p.notes"
              rows="1"
              placeholder="仅自己可见"
              @input="save(p)"
            />
          </label>
        </fieldset>
      </div>
      <footer v-if="p.deleted">
        <button @click="trash(p)"><ArchiveRestore />恢复帖子</button>
      </footer>
      <footer v-else>
        <button
          class="outline"
          :disabled="!p.body.trim()"
          :title="p.body.trim() ? '打开 X 并预填正文' : '请先填写正文'"
          @click="
            link('https://x.com/intent/post?text=' + encodeURIComponent(p.body))
          "
        >
          <b>𝕏</b>打开 X 发帖<ArrowUpRight />
        </button>
        <div class="spacer"></div>
        <button class="primary" v-if="!published(p)" @click="popup = 'publish'">
          <Check />标记已发布</button
        ><button v-else @click="status(p, '草稿')">退回草稿</button>
      </footer>
    </section>
    <section v-else class="empty">
      <FileText /><b>选择一条帖子查看详情</b
      ><small v-if="hot && filtered.length"
        >点击日期选择热点，或直接拖到日期排期</small
      >
    </section>
    <div v-if="popup === 'more'" class="scrim" @click="popup = ''"></div>
    <div class="veil" v-if="modal" @click.self="popup = ''">
      <div role="dialog" aria-modal="true" :class="['dialog', popup]">
        <button class="close" title="关闭" @click="popup = ''"><X /></button>
        <template v-if="popup === 'settings' || popup === 'inbox'">
          <h2>{{ popup === "inbox" ? "收件设置" : "设置与数据" }}</h2>
          <template v-if="popup === 'settings'">
            <h3>外观</h3>
            <div class="buttons">
              <button
                v-for="[k, v, ic] of [
                  ['auto', '跟随系统', Monitor],
                  ['light', '浅色', Sun],
                  ['dark', '深色', Moon],
                ] as const"
                :class="{ active: theme === k }"
                :aria-pressed="theme === k"
                :disabled="theme === k"
                @click="setTheme(k)"
              >
                <component :is="ic" />{{ v }}
              </button>
            </div>
            <hr />
          </template>
          <h3>今日热点 · {{ sync.state }}</h3>
          <p>
            {{
              (sync.folder !== "auto" && sync.folder) ||
              ((sync.mode === "auto" || sync.folder === "auto") &&
                "自动查找 Google Drive / 我的云端硬盘 / PostList-Inbox") ||
              sync.mode ||
              "未选择目录"
            }}
          </p>
          <p v-if="sync.mode">
            上次本地扫描
            {{
              sync.last
                ? new Date(sync.last).toLocaleString("zh-CN", { hour12: false })
                : "尚未扫描"
            }}　{{ sync.total || 0 }} 个日包　{{
              sync.check ? "已找到本地测试文件" : "未检测到测试文件"
            }}
          </p>
          <p>仅检查本地文件。云端投递进度请在 Google Drive 客户端查看。</p>
          <p class="warn" v-if="sync.error">{{ sync.error }}</p>
          <div class="buttons">
            <button :disabled="syncBusy" @click="inbox('pick')">
              <FolderOpen />选择目录
            </button>
            <button :disabled="syncBusy" @click="inbox('auto')">
              自动查找
            </button>
            <button
              v-if="sync.mode"
              :disabled="syncBusy"
              @click="inbox('scan')"
            >
              重新扫描
            </button>
            <button
              v-if="sync.mode || sync.folder"
              :disabled="syncBusy"
              @click="inbox(sync.mode ? 'pause' : 'resume')"
            >
              {{ sync.mode ? "暂停收件" : "恢复收件" }}
            </button>
          </div>
          <p v-if="syncBusy" role="status">正在处理本地收件目录…</p>
          <hr />
          <h3>
            自动配图 ·
            {{ !media.enabled ? "已暂停" : media.busy ? "处理中" : "已启用" }}
          </h3>
          <p>新稿自动检查。只补缺少的素材，不修改正文和发布状态。</p>
          <p v-if="media.lastError" class="warn">{{ media.lastError }}</p>
          <div class="buttons">
            <button @click="material(media.enabled ? 'pause' : 'resume')">
              {{ media.enabled ? "暂停配图" : "恢复配图" }}
            </button>
            <button
              :disabled="!media.enabled || media.busy || media.manualBusy"
              :title="
                !media.enabled
                  ? '请先恢复配图'
                  : media.busy || media.manualBusy
                    ? '正在处理素材'
                    : '检查新增或有变化的素材任务'
              "
              @click="material('scan')"
            >
              立即扫描素材
            </button>
          </div>
          <div class="advisor">
            <label
              ><input
                type="checkbox"
                :checked="media.advisor"
                @change="
                  material(
                    'advisor',
                    undefined,
                    ($event.target as HTMLInputElement).checked,
                  )
                "
              />会员辅助排版</label
            >
            <label
              >每日上限<select
                :value="media.limit"
                @change="
                  material(
                    'limit',
                    undefined,
                    Number(($event.target as HTMLSelectElement).value),
                  )
                "
              >
                <option v-for="n in 6" :value="n - 1">{{ n - 1 }}</option>
              </select></label
            >
            <span>今日已用 {{ media.used }} 批</span>
          </div>
          <p>
            开启后仅把排版关键词和行数交给已登录的
            Codex。不会发送正文、图片或私人备注。
          </p>
          <template v-if="popup === 'settings'">
            <hr />
            <h3>本地数据</h3>
            <p>{{ home }}</p>
            <div class="buttons">
              <button @click="dataAction('backup')">完整备份</button
              ><button @click="dataAction('restore')">恢复备份</button
              ><button @click="dataAction('export', 'json')">导出 JSON</button
              ><button @click="dataAction('export', 'md')">
                导出 Markdown
              </button>
            </div>
          </template>
        </template>
        <form v-if="popup === 'category'" @submit.prevent="category">
          <h2>新建分类</h2>
          <input v-model="catName" placeholder="分类名称" required /><button
            :disabled="!catName.trim() || duplicateCategory"
            class="primary"
          >
            添加分类
          </button>
          <p v-if="duplicateCategory" role="status">
            这个分类已存在，请换个名称。
          </p>
          <p v-else-if="catName && !catName.trim()" role="status">
            分类名称不能全是空格。
          </p>
        </form>
        <form v-if="popup === 'schedule'" @submit.prevent="confirmPlan">
          <h2>
            {{
              !filtered.length
                ? "新建排期草稿"
                : hot
                  ? "热点排期"
                  : "重新安排时间"
            }}
          </h2>
          <p v-if="!filtered.length">
            当前列表没有可排期的热点。可以新建一条普通草稿，取消不会创建帖子。
          </p>
          <select
            v-else-if="hot"
            aria-label="选择热点"
            v-model="planId"
            required
          >
            <option disabled value="">请选择要排期的热点</option>
            <option v-for="row in filtered" :value="row.id" :key="row.id">
              {{ row.title || row.body.slice(0, 45) }}
            </option>
          </select>
          <p v-else>{{ planned?.title || "未命名帖子" }}</p>
          <input
            type="date"
            aria-label="日期"
            required
            max="9999-12-31"
            v-model="calendar"
          />
          <input type="time" aria-label="时间" required v-model="clock" />
          <p role="status" v-if="planHint">{{ planHint }}</p>
          <div class="buttons">
            <button class="primary" :disabled="!!planHint">
              {{ filtered.length ? "安排到这天" : "新建排期草稿" }}
            </button>
            <button type="button" @click="popup = ''">取消</button>
          </div>
        </form>
        <template v-if="p">
          <template v-if="popup === 'publish'"
            ><h2>标记为已发布？</h2>
            <p>
              「{{
                p.title || "未命名帖子"
              }}」将移至已发布，记录当前时间。此操作仅在本地归档。
            </p>
            <button class="primary" @click="publish(p)">
              确认归档
            </button></template
          >
          <template v-if="popup === 'preview'"
            ><h2>帖子预览</h2>
            <p v-if="!p.body.trim() && !p.attachments.length">
              还没有正文或附件，添加后就能在这里预览。
            </p>
            <div class="text">{{ p.body }}</div>
            <div class="grid">
              <template v-for="a of p.attachments"
                ><video controls v-if="video(a)" :src="base + a.key" /><img
                  v-else
                  :src="base + a.key"
              /></template>
            </div>
            <small>仅供预览，实际排版以 X 为准</small></template
          >
          <template v-if="popup === 'media' && p.attachments[preview]"
            ><div v-for="a of [p.attachments[preview]]">
              <video controls v-if="video(a)" :src="base + a.key" /><img
                v-else
                :src="base + a.key"
              />
              <div class="buttons">
                <button
                  title="上一个附件"
                  @click="preview--"
                  :disabled="preview === 0"
                >
                  <ArrowLeft /></button
                >{{ preview + 1 }} / {{ p.attachments.length
                }}<button
                  title="下一个附件"
                  @click="preview++"
                  :disabled="preview === p.attachments.length - 1"
                >
                  <ArrowRight /></button
                ><button v-if="!video(a)" @click="copyImage(a.key)">
                  <Copy />复制图片</button
                ><button @click="showFile(a.key)">
                  <FolderOpen />显示文件
                </button>
              </div>
            </div></template
          >
        </template>
      </div>
    </div>
    <div
      class="toast feedback"
      :class="{ withError: error || modal }"
      :key="noticeId"
      role="status"
      v-if="msg"
    >
      {{ msg }}
    </div>
    <div class="errorBar" role="alert" v-if="error">
      <span>{{ error }}</span>
      <button v-if="!pending.size" @click="error = ''">关闭提示</button>
      <button @click="reload">重新载入</button>
    </div>
  </main>
</template>
