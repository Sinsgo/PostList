const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const root =
  process.env.POSTLIST_HOME ||
  path.join(
    process.env.APPDATA ||
      (process.platform === "darwin"
        ? path.join(os.homedir(), "Library/Application Support")
        : path.join(os.homedir(), ".config")),
    "PostList",
  );
const media = path.join(root, "media");
fs.mkdirSync(media, { recursive: true });
const db = new DatabaseSync(path.join(root, "posts.sqlite"));
db.exec(
  "PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS posts(id TEXT PRIMARY KEY,data TEXT NOT NULL);CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY,v TEXT)",
);
function transaction(f) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const r = f();
    db.exec("COMMIT");
    return r;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
const all = () =>
  db
    .prepare("SELECT data FROM posts ORDER BY rowid")
    .all()
    .map((x) => JSON.parse(x.data));
const get = (id) =>
  JSON.parse(
    db.prepare("SELECT data FROM posts WHERE id=?").get(id)?.data || "null",
  );
const put = (p) =>
  db
    .prepare(
      "INSERT INTO posts(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
    )
    .run(p.id, JSON.stringify(p));
const setting = (k, v) =>
  v === undefined
    ? JSON.parse(
        db.prepare("SELECT v FROM settings WHERE k=?").get(k)?.v || "null",
      )
    : db
        .prepare("INSERT OR REPLACE INTO settings VALUES(?,?)")
        .run(k, JSON.stringify(v));
const fields = [
  "title",
  "body",
  "category",
  "series",
  "tags",
  "sourceUrl",
  "sourceDate",
  "mediaHint",
  "videoHint",
  "notes",
  "scheduled",
  "status",
  "need",
  "priority",
  "actual",
  "url",
  "views",
  "likes",
  "replies",
  "reposts",
  "bookmarks",
];
const states = ["草稿", "待确认", "待审核", "待发布", "已发布"];
const needs = ["纯文字", "需要配图", "需要视频", "素材已准备", "素材待补充"];
function check(ok, why) {
  if (!ok) throw Error(why);
}
function date(s) {
  return (
    typeof s === "string" &&
    /^\d{4}-\d\d-\d\d$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s
  );
}
function blank(id) {
  return {
    ...Object.fromEntries(fields.map((k) => [k, ""])),
    id,
    status: "草稿",
    need: "纯文字",
    attachments: [],
    rev: 0,
    manual: false,
    deleted: false,
    rank: 0,
  };
}
function valid(p) {
  check(
    typeof p.id === "string" && p.id.trim() && p.id.length <= 240,
    "无效 ID",
  );
  for (let k of fields)
    check(typeof p[k] === "string", p.id + " 字段错误 " + k);
  for (let t of [p.scheduled, p.actual])
    check(
      !t ||
        (date(t.slice(0, 10)) &&
          /T([01]\d|2[0-3]):[0-5]\d$/.test(t) &&
          t.length === 16),
      "时间格式错误 " + t,
    );
  check(
    states.includes(p.status) && needs.includes(p.need),
    "无效状态 " + p.id,
  );
  check(
    Array.isArray(p.attachments) &&
      p.attachments.every(
        (a) =>
          typeof a.name === "string" &&
          typeof a.key === "string" &&
          /^[a-f0-9]{64}\.(png|jpe?g|webp|gif|mp4|mov|webm|m4v)$/i.test(a.key),
      ),
    "无效附件",
  );
  check(Number.isFinite(p.rank) && Number.isSafeInteger(p.rev), "无效版本");
  return p;
}
// Remember deliberate removals even after a restart or a newer delivery.
function rememberRemoved(old, p) {
  if (!old) return;
  const removed = old.attachments.filter(
    (a) => !p.attachments.some((b) => b.key === a.key),
  );
  if (old.manualHint || old.mediaHint !== p.mediaHint) p.manualHint = true;
  if (old.omitPlans || removed.some((a) => a.planId))
    p.omitPlans = [
      ...new Set([
        ...(old.omitPlans || []),
        ...removed.map((a) => a.planId).filter(Boolean),
      ]),
    ];
  if (removed.length || old.omitMedia)
    p.omitMedia = [
      ...new Set([...(old.omitMedia || []), ...removed.map((a) => a.key)]),
    ];
}
function save(list) {
  return transaction(() =>
    list.map((p) => {
      valid(p);
      const old = get(p.id);
      check(
        (old?.rev || 0) === p.rev,
        "此帖已被外部更新，请复制保留当前编辑后重新载入",
      );
      rememberRemoved(old, p);
      if (old?.manual || (old?.body || "") !== p.body) p.manual = true;
      p.rev++;
      put(p);
      return p.rev;
    }),
  );
}
function hash(f) {
  const h = crypto.createHash("sha256"),
    fd = fs.openSync(f, "r"),
    b = Buffer.alloc(1024 * 1024);
  try {
    let n;
    while ((n = fs.readSync(fd, b, 0, b.length, null)))
      h.update(b.subarray(0, n));
    return h.digest("hex");
  } finally {
    fs.closeSync(fd);
  }
}
function attach(file, write = true) {
  const ext = path.extname(file).toLowerCase();
  check(
    /^\.(png|jpe?g|webp|gif|mp4|mov|webm|m4v)$/.test(ext) &&
      fs.statSync(file).isFile(),
    "不支持的素材 " + file,
  );
  const key = hash(file) + ext,
    dest = path.join(media, key);
  if (write && (!fs.existsSync(dest) || hash(dest) !== key.slice(0, 64))) {
    const tmp = dest + "." + crypto.randomUUID();
    fs.copyFileSync(file, tmp);
    check(hash(tmp) === key.slice(0, 64), "复制时文件发生变化");
    fs.renameSync(tmp, dest);
  }
  return { name: path.basename(file), key };
}
const fieldNames = {
  title: "内部标题",
  body: "正文",
  category: "分类",
  series: "系列",
  tags: "标签",
  sourceUrl: "来源链接",
  sourceDate: "原文日期",
  mediaHint: "配图建议",
  videoHint: "视频建议",
  notes: "私人备注",
  scheduled: "排期",
  status: "状态",
  need: "素材需求",
  priority: "推荐",
};
function describeUpdate(old, p) {
  const changes = [];
  for (const [key, label] of Object.entries(fieldNames)) {
    if (old[key] === p[key]) continue;
    if (!p[key]) changes.push("清空" + label);
    else if (
      ["status", "need", "scheduled", "category", "series"].includes(key)
    )
      changes.push(label + " " + (old[key] || "无") + " → " + p[key]);
    else changes.push((old[key] ? "修改" : "新增") + label);
  }
  if (JSON.stringify(old.attachments) !== JSON.stringify(p.attachments)) {
    const remaining = p.attachments.map((a) => a.key);
    const removed = old.attachments.filter((a) => {
      const i = remaining.indexOf(a.key);
      if (i < 0) return true;
      remaining.splice(i, 1);
      return false;
    });
    changes.push(
      (p.attachments.length ? "变更附件" : "清空附件") +
        " " +
        old.attachments.length +
        " → " +
        p.attachments.length +
        (removed.length
          ? "，移除关联 " + removed.map((a) => a.name).join("、")
          : ""),
    );
  }
  return changes.join("；");
}
function batch(doc, { hot = false, base = "", apply = false } = {}) {
  check(
    doc?.schema === "postlist.v1" && date(doc.date) && Array.isArray(doc.posts),
    "需要 postlist.v1、有效 date 和 posts 数组",
  );
  return transaction(() => {
    let posts = new Map(all().map((p) => [p.id, p])),
      seen = new Set(),
      changes = [],
      report = [];
    const toCopy = [];
    const norm = (s) => s.normalize("NFKC").replace(/\s/g, "").toLowerCase();
    const bodies = new Map();
    function indexBody(p) {
      const k = norm(p.body);
      if (!bodies.has(k)) bodies.set(k, new Set());
      bodies.get(k).add(p.id);
    }
    posts.forEach(indexBody);
    for (let x of doc.posts) {
      check(x && typeof x.id === "string" && x.id.trim(), "缺少 ID");
      let id = x.id,
        old = posts.get(id);
      if (seen.has(id)) {
        if (hot) continue;
        throw Error("批次内 ID 重复 " + id);
      }
      seen.add(id);
      if (old && !hot && (old.deleted || old.status === "已发布")) {
        report.push([id, "跳过", hot ? "已有 ID" : "已发布或在回收站"]);
        continue;
      }
      let p = old ? { ...old } : blank(id);
      if (hot) {
        for (let k of [
          "title",
          "body",
          "category",
          "sourceUrl",
          "sourceDate",
          "mediaHint",
          "priority",
          "status",
        ])
          check(Object.hasOwn(x, k), id + " 缺少 " + k);
        check(!x.sourceDate || date(x.sourceDate), "原文日期有误");
        check(
          !x.sourceUrl ||
            (URL.canParse(x.sourceUrl) && /^https?:\/\//i.test(x.sourceUrl)),
          "原文链接有误",
        );
        for (const key of [
          "title",
          "body",
          "category",
          "sourceUrl",
          "sourceDate",
          "mediaHint",
          "status",
        ])
          check(typeof x[key] === "string", id + " 字段错误 " + key);
        check(
          x.body.trim() &&
            id.length <= 240 &&
            ["boolean", "string", "number"].includes(typeof x.priority),
          "无效来稿 " + id,
        );
        if (apply && !old?.deleted && old?.status !== "已发布") {
          const request = {
            bodyHash: crypto.createHash("sha256").update(x.body).digest("hex"),
            hint: x.mediaHint,
            url: x.sourceUrl,
            date: x.sourceDate,
            notes: typeof x.notes === "string" ? x.notes.slice(0, 4096) : "",
            delivered: doc.date,
          };
          const prev = setting("request:" + id);
          if (!prev || prev.delivered <= request.delivered)
            setting("request:" + id, request);
        }
        if (old) {
          report.push([id, "跳过", "已有 ID"]);
          continue;
        }
        Object.assign(p, {
          hot: true,
          unread: true,
          batchDate: doc.date,
          status: "待审核",
          need: /^【?纯文字|^不用配图|^无需配图/.test(x.mediaHint.trim())
            ? "纯文字"
            : /^【视频】/.test(x.mediaHint)
              ? "需要视频"
              : x.mediaHint
                ? "需要配图"
                : "素材待补充",
        });
      }
      for (let k of hot
        ? [
            "title",
            "body",
            "category",
            "sourceUrl",
            "sourceDate",
            "mediaHint",
            "priority",
          ]
        : fields.slice(0, fields.indexOf("actual"))) {
        if (Object.hasOwn(x, k))
          p[k] = k === "priority" ? (x[k] === false ? "" : String(x[k])) : x[k];
      }
      if (
        !hot &&
        Object.hasOwn(x, "scheduledAt") &&
        !Object.hasOwn(x, "scheduled")
      ) {
        if (x.scheduledAt === null) p.scheduled = "";
        else {
          const t = new Date(x.scheduledAt);
          check(
            typeof x.scheduledAt === "string" &&
              date(x.scheduledAt.slice(0, 10)) &&
              Number.isFinite(+t),
            "scheduledAt 无效",
          );
          p.scheduled = new Date(+t - t.getTimezoneOffset() * 60000)
            .toISOString()
            .slice(0, 16);
        }
      }
      check(p.status !== "已发布", "不允许导入发布记录");
      check(
        typeof p.body === "string" &&
          (p.body.trim() || (old && !Object.hasOwn(x, "body"))),
        id + " 缺少正文",
      );
      if (old?.manual && p.body !== old.body) {
        report.push([id, "冲突", "人工编辑过正文"]);
        continue;
      }
      const duplicate =
        p.body.trim() &&
        p.body !== old?.body &&
        Array.from(bodies.get(norm(p.body)) || []).find(
          (other) => other !== id,
        );
      if (duplicate && duplicate !== id) {
        report.push([id, "冲突", "正文重复 " + duplicate]);
        continue;
      }
      if (!hot && x.files !== undefined) {
        check(Array.isArray(x.files), "files 应为数组");
        p.attachments = x.files.map((f) => {
          const file = path.resolve(base, f),
            a = attach(file, false);
          toCopy.push([file, a.key]);
          return a;
        });
        if (!x.need)
          p.need = p.attachments.length ? "素材已准备" : "素材待补充";
      }
      rememberRemoved(old, p);
      if (hot && !p.category) p.category = "热点资讯";
      if (p.scheduled !== old?.scheduled) p.rank = 0;
      valid(p);
      if (JSON.stringify(old) === JSON.stringify(p)) {
        report.push([id, "跳过", "无变化"]);
        continue;
      }
      if (old) bodies.get(norm(old.body))?.delete(id);
      indexBody(p);
      p.rev++;
      posts.set(id, p);
      changes.push(p);
      report.push([
        id,
        old ? "更新" : "新增",
        p.title,
        p.scheduled,
        old ? describeUpdate(old, p) : "附件 " + p.attachments.length + " 个",
      ]);
    }
    const conflicts = report.filter((r) => r[1] === "冲突");
    if (apply && (hot || !conflicts.length)) {
      for (const [file, key] of toCopy)
        check(attach(file).key === key, "预览后文件发生变化");
      changes.forEach(put);
    }
    return { report, count: changes.length, conflicts };
  });
}
function snapshot() {
  return {
    schema: "postlist.backup.1",
    categories: setting("categories") || [],
    posts: all(),
  };
}
function writeSnapshot(parent, snap, rescue = false) {
  const d = fs.mkdtempSync(
    path.join(
      parent,
      "PostList-" + new Date().toISOString().replace(/[:.]/g, "-") + "-",
    ),
  );
  const damaged = new Set();
  fs.mkdirSync(path.join(d, "media"));
  for (let key of new Set(
    snap.posts.flatMap((p) => p.attachments.map((a) => a.key)),
  )) {
    const out = path.join(d, "media", key);
    const src = path.join(media, key);
    if (rescue) {
      try {
        if (hash(src) !== key.slice(0, 64)) {
          damaged.add(key);
          continue;
        }
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
        damaged.add(key);
        continue;
      }
    }
    fs.copyFileSync(src, out);
    check(hash(out) === key.slice(0, 64), "备份校验失败 " + key);
  }
  if (damaged.size) {
    // Retain the original references for forensic recovery and a usable snapshot separately.
    fs.writeFileSync(
      path.join(d, "original.json"),
      JSON.stringify({ ...snap, unavailable: [...damaged] }, null, 2),
    );
    for (const p of snap.posts) {
      if (!p.attachments.some((a) => damaged.has(a.key))) continue;
      p.attachments = p.attachments.filter((a) => !damaged.has(a.key));
      p.need = "素材待补充";
    }
  }
  fs.writeFileSync(path.join(d, "posts.json"), JSON.stringify(snap, null, 2));
  return { path: d, missing: damaged.size };
}
function backup(parent) {
  return writeSnapshot(parent, snapshot()).path;
}
function restore(dir, confirmPartial = () => false) {
  const s = JSON.parse(fs.readFileSync(path.join(dir, "posts.json"), "utf8"));
  check(
    s.schema === "postlist.backup.1" &&
      Array.isArray(s.posts) &&
      Array.isArray(s.categories) &&
      s.categories.every((k) => typeof k === "string") &&
      new Set(s.posts.map((p) => p.id)).size === s.posts.length,
    "无效备份",
  );
  const sources = new Map();
  for (let p of s.posts)
    for (let a of valid(p).attachments) {
      const f = path.join(dir, "media", a.key);
      check(
        fs.lstatSync(f).isFile() && hash(f) === a.key.slice(0, 64),
        "附件校验失败 " + a.name,
      );
      sources.set(a.key, f);
    }
  // Validate the full incoming archive before touching the current library.
  for (const [key, file] of sources)
    check(attach(file).key === key, "备份文件发生变化");
  return transaction(() => {
    const before = writeSnapshot(root, snapshot(), true);
    if (before.missing && !confirmPartial(before)) return null;
    db.exec(
      "DELETE FROM posts; DELETE FROM settings WHERE k LIKE 'task:%' OR k LIKE 'request:%'",
    );
    s.posts.forEach(put);
    setting("categories", s.categories);
    return before;
  });
}
module.exports = {
  get,
  hash,
  all,
  save,
  batch,
  attach,
  media,
  root,
  setting,
  backup,
  restore,
  snapshot,
  blank,
  valid,
  db,
  date,
};
