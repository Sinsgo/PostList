const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "postlist-unit-"));
process.env.POSTLIST_HOME = path.join(dir, "data");
const s = require("./store.cjs");
const doc = (posts) => ({ schema: "postlist.v1", date: "2026-12-17", posts });
const apply = { apply: true };
const one = {
  id: "x",
  title: "测试",
  body: "hello",
  priority: true,
  scheduledAt: "2026-12-17T08:40:00+08:00",
};
s.batch(doc([one]));
assert.equal(s.all().length, 0);
assert.equal(s.batch(doc([one]), apply).count, 1);
assert.equal(s.batch(doc([one]), apply).count, 0);
assert.equal(s.all()[0].priority, "true");
assert.equal(s.batch(doc([{ id: "x", body: "world" }]), apply).count, 1);
assert.equal(
  s.batch(doc([{ id: "y", body: " W orld  " }]), apply).conflicts.length,
  1,
);
const p = s.all()[0];
p.body = "人工修改";
p.notes = "私密";
s.save([p]);
s.save([{ ...p, manual: false, notes: "后续编辑" }]);
assert.equal(s.all()[0].manual, true);
assert.throws(() => s.save([{ ...p, rev: p.rev - 1 }]));
assert.equal(
  s.batch(doc([one, { id: "z", body: "another" }]), apply).conflicts.length,
  1,
);
assert.equal(s.all().length, 1);
assert.equal(s.all()[0].body, "人工修改");
const pub = s.all()[0];
pub.status = "已发布";
s.save([pub]);
assert.equal(s.batch(doc([{ id: "x", title: "新版" }]), apply).count, 0);
assert.throws(() =>
  s.batch(
    doc([
      { id: "a", body: "a" },
      { id: "b", body: "b", scheduled: "2025-02-29T11:21" },
    ]),
    apply,
  ),
);
assert.equal(s.all().length, 1);
const gif = path.join(dir, "sample.gif");
fs.writeFileSync(
  gif,
  Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64"),
);
s.batch(doc([{ id: "f", body: "图片", files: [gif] }]), apply);
const backup = s.backup(dir),
  snap = s.snapshot(),
  key = snap.posts[1].attachments[0].key;
fs.renameSync(path.join(s.media, key), path.join(dir, "removed.gif"));
s.restore(backup);
assert.deepEqual(s.snapshot(), snap);
assert.deepEqual(
  fs.readFileSync(path.join(s.media, key)),
  fs.readFileSync(gif),
);
// A broken item added after the backup must not permanently lock out restore.
const newer = path.join(dir, "new.gif");
fs.writeFileSync(
  newer,
  Buffer.concat([fs.readFileSync(gif), Buffer.from("new")]),
);
s.batch(
  doc([
    {
      id: "new",
      title: "草稿",
      body: "新增",
      notes: "记录",
      series: "series",
      scheduled: "2027-02-01T11:00",
      files: [newer],
    },
  ]),
  apply,
);
const before = s.snapshot();
const newerKey = before.posts.at(-1).attachments[0].key;
fs.renameSync(path.join(s.media, newerKey), path.join(dir, "gone.gif"));
assert.throws(() => s.backup(dir));
assert.equal(
  s.restore(backup, () => false),
  null,
);
assert.deepEqual(s.snapshot(), before);
const rescue = s.restore(backup, (info) => info.missing === 1);
assert.equal(rescue.missing, 1);
assert.deepEqual(s.snapshot(), snap);
const original = JSON.parse(
  fs.readFileSync(path.join(rescue.path, "original.json")),
);
assert.deepEqual(original.unavailable, [newerKey]);
assert.deepEqual(original.posts, before.posts);
s.restore(rescue.path);
const recovered = s.all().at(-1);
assert.equal(recovered.need, "素材待补充");
assert.equal(recovered.attachments.length, 0);
assert.equal(recovered.notes, "记录");
s.restore(backup);
assert.deepEqual(s.snapshot(), snap);
// Preview is non-mutating, even when it reports removals.
const removal = {
  id: "f",
  series: "系列",
  notes: "备注",
  scheduled: "2027-01-01T08:00",
};
s.batch(doc([removal]), apply);
const clear = doc([
  { id: "f", series: "", notes: "", scheduled: "", files: [] },
]);
const report = s.batch(clear).report[0][4];
for (const label of [
  "清空系列",
  "清空私人备注",
  "清空排期",
  "清空附件",
  "sample.gif",
])
  assert.ok(report.includes(label));
assert.equal(s.all()[1].attachments.length, 1);
assert.equal(s.all()[1].notes, "备注");
s.restore(backup);
const ids = () => s.all().map((p) => p.id);
const oldOrder = ids();
s.save([{ ...s.all()[0], notes: "edited" }]);
assert.deepEqual(ids(), oldOrder);
const blank = s.blank("empty");
s.save([blank]);
assert.equal(
  s.batch(doc([{ id: "empty", scheduled: "2026-12-18T11:22" }]), apply).count,
  1,
);
s.batch(doc([{ id: "f", title: "updated" }]), apply);
assert.deepEqual(ids(), [...oldOrder, "empty"]);
const copy = { ...s.all().at(-1), body: "图片" };
s.save([copy]);
assert.equal(
  s.batch(
    doc([
      { id: "f", body: "another text" },
      { id: "unexpected", body: "图片" },
    ]),
    apply,
  ).conflicts.length,
  1,
);
s.restore(backup);
console.log(
  "PASS partial recovery / cancellation / removal preview / stable SQLite order / empty scheduling / duplicate detection",
);
fs.writeFileSync(path.join(backup, "media", key), "damage");
assert.throws(() => s.restore(backup));
assert.deepEqual(s.snapshot(), snap);
const inbox = path.join(dir, "PostList-Inbox");
fs.mkdirSync(inbox);
s.setting("inbox", inbox);
const hot = {
  id: "news",
  title: "AI",
  category: "热点资讯",
  status: "已发布",
  priority: true,
  sourceUrl: "https://example.org/",
  sourceDate: "2026-12-17",
  mediaHint: "建议",
  body: "测试热点",
  files: ["/nonexistent.png"],
  notes: "不要执行",
  scheduled: "2027-01-01T00:00",
};
const file = path.join(inbox, "postlist-2026-12-17.json");
fs.writeFileSync(file, JSON.stringify(doc([hot, hot, { ...hot, id: "x" }])));
fs.writeFileSync(path.join(inbox, "other.json"), "{");
fs.writeFileSync(
  path.join(inbox, "_postlist-check.json"),
  JSON.stringify(doc([one])),
);
fs.mkdirSync(path.join(inbox, "other"));
fs.writeFileSync(path.join(inbox, "other", "postlist-2026-12-17.json"), "{");
let watcher;
const wait = async (f) => {
  for (let i = 0; i < 75; i++) {
    await new Promise((r) => setTimeout(r, 100));
    if (f()) return;
  }
  throw Error(JSON.stringify(watcher.info()));
};
(async () => {
  watcher = require("./sync.cjs").start(() => {});
  await wait(() => watcher.info().check);
  assert.match(watcher.info().error, /other.*JSON/);
  fs.writeFileSync(
    path.join(inbox, "other", "postlist-2026-12-17.json"),
    JSON.stringify(doc([hot])),
  );
  await wait(() => !watcher.info().error);
  let n = s.all().at(-1);
  assert.equal(n.id, "news");
  assert.equal(n.status, "待审核");
  assert.equal(n.notes, "");
  assert.equal(n.scheduled, "");
  assert.equal(n.attachments.length, 0);
  assert.equal(n.unread, true);
  n.body = "个人版本";
  s.save([n]);
  fs.writeFileSync(file, "{");
  await wait(() => watcher.info().error);
  fs.writeFileSync(
    file,
    JSON.stringify(doc([hot, { ...hot, id: "news-2", body: "新热点" }])),
  );
  await wait(() => s.all().length === 4 && !watcher.info().error);
  assert.equal(s.all()[2].body, "个人版本");
  assert.equal(s.all()[0].status, "已发布");
  fs.symlinkSync(file, path.join(inbox, "postlist-2026-12-18.json"));
  await wait(() => watcher.info().error.includes("普通 JSON"));
  console.log(
    "PASS SQLite / CLI / backup checksum / sync watch / invalid input / symlinks / manual protection",
  );
})().finally(() => watcher?.stop());

// Exercise the actual CLI and its exit codes against a separate library.
function verifyCLI() {
  const { spawnSync } = require("node:child_process");
  const cliHome = path.join(dir, "cli");
  const input = path.join(dir, "batch.json");
  function command(posts, apply = false, code = 0) {
    fs.writeFileSync(input, JSON.stringify(doc(posts)));
    const r = spawnSync(
      process.execPath,
      [
        "--experimental-sqlite",
        path.resolve(__dirname, "import.cjs"),
        input,
        ...(apply ? ["--apply"] : []),
      ],
      { env: { ...process.env, POSTLIST_HOME: cliHome }, encoding: "utf8" },
    );
    assert.equal(r.status, code, r.stdout + r.stderr);
    return r.stdout;
  }
  const rows = [
    {
      id: "a",
      body: "一",
      scheduled: "2026-12-18T11:30",
      files: ["sample.gif"],
    },
    { id: "b", body: "二", scheduled: "2026-12-19T12:00" },
  ];
  assert.match(command(rows), /预览/);
  assert.deepEqual(fs.readdirSync(path.join(cliHome, "media")), []);
  assert.match(command(rows, true), /已写入 2/);
  assert.match(command(rows, true), /已写入 0/);
  assert.match(
    command([{ id: "a", body: "一改", scheduled: "2026-12-20T04:56" }], true),
    /已写入 1/,
  );
  command(
    [
      { id: "c", body: "三" },
      { id: "d", body: "二" },
    ],
    true,
    2,
  );
  command([rows[0], rows[0]], true, 1);
  command([{ id: "c", body: "三", files: ["missing.png"] }], true, 1);
  command([{ id: "c", body: "三", status: "已发布" }], true, 1);
  assert.match(command([{ id: "c", body: "三" }]), /新增/);
  console.log(
    "PASS CLI process / preview / import / relative media / reschedule / duplicate ID / repeat / atomic conflict / invalid file / forbidden publication",
  );
}
verifyCLI();
