const { _electron } = require("playwright"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  { execFileSync } = require("node:child_process");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "postlist-ui-")),
  env = { ...process.env, POSTLIST_HOME: path.join(root, "app") },
  dir = path.join(
    root,
    "Library/CloudStorage/GoogleDrive-test/My Drive/PostList-Inbox",
  );
fs.mkdirSync(dir, { recursive: true });
// Never auto-discover a real Drive folder in the isolated test profile.
execFileSync(
  process.execPath,
  ["--experimental-sqlite", "-e", "require('./store.cjs').setting('inbox','')"],
  { env },
);

const f = path.resolve("private/probe/_postlist-check.json");
fs.writeFileSync(
  path.join(dir, "_postlist-check.json"),
  fs.existsSync(f)
    ? fs.readFileSync(f)
    : JSON.stringify({ schema: "postlist.v1", date: "2026-12-17", posts: [] }),
);
const fixture = {
  id: "hot1",
  title: "热点测试A",
  body: "仅用于验证A",
  sourceUrl: "https://example.org/",
  sourceDate: "2026-12-15",
  mediaHint: "图片",
  category: "热点资讯",
  status: "pending_review",
  priority: true,
};
function deliver(date, posts) {
  fs.writeFileSync(
    path.join(dir, "postlist-" + date + ".json"),
    JSON.stringify({ schema: "postlist.v1", date, posts }),
  );
}
let a, w, clip;
const errors = [];
const setDialog = async (dir, answer = 1) =>
  a.evaluate(
    ({ dialog }, [dir, answer]) => {
      dialog.showOpenDialogSync = () => (dir ? [dir] : undefined);
      dialog.showOpenDialog = async () => ({
        canceled: !dir,
        filePaths: dir ? [dir] : [],
      });
      dialog.showMessageBoxSync = () => answer;
      dialog.showSaveDialogSync = () => dir;
    },
    [dir, answer],
  );
const toast = (text) =>
  w.locator(".feedback").filter({ hasText: text }).waitFor();
const close = () => w.locator(".dialog .close").click();
const rail = (n) => w.locator(".rail button").nth(n);
const shot = (name) =>
  w.screenshot({ path: path.join(root, name + ".png"), scale: "css" });
const input = (label) => w.getByPlaceholder(label, { exact: true });
const item = (title) => w.locator("article").filter({ hasText: title });
const post = async (id) => (await data()).posts.find((row) => row.id === id);

const click = (label) =>
    w.getByRole("button", { name: label, exact: true }).first().click(),
  nav = (name) =>
    w.locator("nav>button").filter({ hasText: name }).first().click(),
  data = () => w.evaluate(() => window.api.call("data"));
async function launch() {
  a = await _electron.launch({
    ...(process.env.POSTLIST_TEST_BIN
      ? { executablePath: process.env.POSTLIST_TEST_BIN, args: [] }
      : { args: ["."] }),
    env,
  });
  w = await a.firstWindow();
  await a.evaluate(({ shell }, home) => {
    const os = process.getBuiltinModule("node:os");
    os.homedir = () => home;
    if (os.homedir() !== home) throw Error("无法隔离自动查找");
    globalThis.testCalls = [];
    shell.openExternal = async (url) => {
      globalThis.testCalls.push(url);
    };
    shell.showItemInFolder = (file) => {
      globalThis.testCalls.push(file);
    };
  }, root);
  w.setDefaultTimeout(5000);
  w.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  await w.locator("nav").waitFor();
}
async function run() {
  console.log(root);
  await launch();
  clip = await a.evaluate(({ clipboard: c }) =>
    c.availableFormats().map((k) => [k, c.readBuffer(k).toString("base64")]),
  );
  await nav("今日热点");
  assert.equal((await data()).sync.mode, "");
  await click("下周");
  const next = await rail(1).getAttribute("title");
  await click("上周");
  assert.notEqual(await rail(1).getAttribute("title"), next);
  for (let i = 1; i <= 7; i++) {
    const date = await rail(i).getAttribute("title");
    await rail(i).click();
    assert.equal(await w.locator(".schedule [type=date]").inputValue(), date);
    await click("取消");
  }
  await click("任意日期");
  await w.locator(".schedule [type=date]").fill("2028-02-29");
  await w.keyboard.press("Escape");
  assert.equal(await w.locator(".dialog").count(), 0);
  await setDialog(null);
  await click("选择收件目录");
  await toast("已取消");
  assert.equal((await data()).sync.mode, "");
  await setDialog(dir);
  await click("选择收件目录");
  await toast("新增 0 条");
  await click("更改收件目录");
  await w.locator(".notice button").click();
  assert.equal(await w.locator(".dialog h2").innerText(), "收件设置");
  assert.equal(await w.locator(".dialog").getByText("完整备份").count(), 0);
  await click("选择目录");
  const other = path.join(
    root,
    "Library/CloudStorage/GoogleDrive-other/My Drive/PostList-Inbox",
  );
  fs.mkdirSync(other, { recursive: true });
  await click("自动查找");
  await toast("多个收件箱");
  assert.equal((await data()).sync.mode, fs.realpathSync(dir));
  fs.renameSync(other, other + ".off");
  await click("自动查找");
  await toast("新增 0 条");
  await click("重新扫描");
  await toast("新增 0 条");
  await click("暂停收件");
  await toast("已暂停");
  assert.equal((await data()).sync.mode, "");
  assert.equal((await data()).sync.folder, fs.realpathSync(dir));
  await close();
  await w.locator(".headline button").click();
  await click("恢复收件");
  await toast("新增 0 条");
  assert.equal((await data()).sync.mode, fs.realpathSync(dir));
  await close();
  await w.locator(".headline button").click();
  await click("收件设置");
  await setDialog(path.join(root, "not-here"));
  await click("选择目录");
  await toast(/ENOENT/);
  assert.equal((await data()).sync.mode, fs.realpathSync(dir));
  await close();
  await nav("全部待发");
  console.log(
    "PASS empty list / all 7 days + week arrows / calendar cancel / picker cancel, accept, invalid / inbox controls",
  );
  await w.waitForFunction(() => window.api.call("data").sync.check);
  assert.equal((await data()).posts.length, 0);
  await click("在新帖中添加系列");
  assert.ok(
    await input("选择或输入系列").evaluate((x) => x === document.activeElement),
  );
  assert.ok(await w.locator(".counter button").isDisabled());
  assert.ok(await w.locator(".detail footer .outline").isDisabled());
  await click("预览");
  await w.getByText(/还没有正文或附件/).waitFor();
  await close();
  await setDialog(null);
  await click("添加素材");
  await toast("已取消添加素材");
  await w.locator(".title").fill("内部标题测试");
  await w.locator(".body").fill("正文一行\n第二行");
  await w.getByPlaceholder("仅自己可见").fill("私密");
  await input("添加标签，用空格分隔").fill("tag1 tag2");
  await input("选择或输入系列").fill("验证系列");
  await input("粘贴原文链接").fill("file:///tmp");
  await click("打开原文");
  await toast("无法打开");
  await input("粘贴原文链接").fill("https://example.org/test");
  await click("打开原文");
  await input("添加配图建议").fill("配图测试");
  await input("添加视频建议").fill("视频测试");
  await w.locator(".field select").selectOption("模型对比");
  await w.locator(".assets select").selectOption("需要视频");
  await click("优先推荐");
  await toast("已设为优先推荐");
  assert.ok(await w.locator(".summary .star").count());
  await click("优先推荐");
  await toast("已取消优先推荐");
  assert.equal(await w.locator(".counter small").innerText(), "8 字");
  await w.locator(".detail footer .outline").click();
  const calls = await a.evaluate(() => globalThis.testCalls);
  assert.equal(calls[0], "https://example.org/test");
  assert.equal(calls.length, 2);
  const intent = new URL(calls[1]);
  assert.equal(intent.origin + intent.pathname, "https://x.com/intent/post");
  assert.deepEqual([...intent.searchParams], [["text", "正文一行\n第二行"]]);
  await click("复制正文");
  assert.equal(
    await a.evaluate(({ clipboard }) => clipboard.readText()),
    "正文一行\n第二行",
  );
  await click("预览");
  assert.equal(await w.locator(".text").innerText(), "正文一行\n第二行");
  await click("关闭");
  const png = path.join(root, "test.png");
  await w.screenshot({ path: png, scale: "css" });
  await a.evaluate(
    ({ nativeImage, clipboard }, png) =>
      clipboard.writeImage(nativeImage.createFromPath(png)),
    png,
  );
  await click("粘贴图片");
  await w.locator(".tile").first().waitFor();
  await click("查看素材");
  assert(await w.locator(".media img").evaluate((x) => x.naturalWidth > 0));
  await click("复制图片");
  assert.ok(
    await a.evaluate(({ clipboard }) => !clipboard.readImage().isEmpty()),
  );
  await click("显示文件");
  await click("关闭");
  await click("打开素材所在文件夹");
  const reveals = await a.evaluate(() => globalThis.testCalls.slice(-2));
  assert.equal(reveals[0], reveals[1]);
  assert.ok(fs.existsSync(reveals[0]));
  await toast("已请求在文件夹中显示素材");
  const moved = reveals[0] + ".missing";
  fs.renameSync(reveals[0], moved);
  try {
    await click("打开素材所在文件夹");
    await w.getByRole("alert").filter({ hasText: "找不到附件" }).waitFor();
    await click("复制正文");
    await toast("正文已复制");
    assert.ok(await w.getByRole("alert").isVisible());
    await click("查看素材");
    await click("复制图片");
    await w.getByRole("alert").filter({ hasText: "找不到附件" }).waitFor();
    assert.equal(await w.locator(".feedback").count(), 0);
  } finally {
    fs.renameSync(moved, reveals[0]);
  }
  await click("复制图片");
  await toast("图片已复制");
  assert.equal(await w.getByRole("alert").count(), 0);
  await close();
  assert.equal(path.dirname(reveals[0]), path.join(env.POSTLIST_HOME, "media"));
  console.log(
    "PASS title, body, tags, series, notes, hints, category, priority, count, links + reveal (external calls intercepted)",
  );
  const bytes = await w.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 96;
    canvas.height = 64;
    const context = canvas.getContext("2d"),
      stream = canvas.captureStream(15),
      r = new MediaRecorder(stream, { mimeType: "video/webm" }),
      chunks = [];
    r.ondataavailable = (e) => chunks.push(e.data);
    const video = new Promise((resolve) => {
      r.onstop = async () =>
        resolve(
          Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer())),
        );
    });
    r.start();
    for (let i = 0; i < 8; i++) {
      context.fillStyle = "rgb(" + 30 * i + ",80,120)";
      context.fillRect(0, 0, 96, 64);
      await new Promise((r) => setTimeout(r, 80));
    }
    r.stop();
    return video;
  });
  const webm = path.join(root, "fixture.webm");
  fs.writeFileSync(webm, Buffer.from(bytes));
  await a.evaluate(
    ({ dialog }, f) => (dialog.showOpenDialogSync = () => [f]),
    webm,
  );
  await click("添加素材");
  await w.locator(".tile").nth(1).dragTo(w.locator(".tile").first());
  assert.equal((await data()).posts[0].attachments[0].name, "fixture.webm");
  await w.locator(".tile").first().locator("button").first().click();
  await w.waitForFunction(
    () => document.querySelector(".media video")?.videoWidth === 96,
  );
  await click("关闭");
  await w.locator(".tile").first().hover();
  await w.locator('[title="删除附件"]').first().click();
  assert.equal((await data()).posts[0].attachments.length, 1);
  console.log("PASS video preview / attachment sorting and deletion");
  console.log(
    "PASS new/edit/preview/body-only clipboard/paste/attachment preview/copy",
  );
  await w.getByPlaceholder("搜索当前列表").fill("内部标题测试");
  assert.equal(await w.locator("article").count(), 1);
  await w.locator("article").first().dragTo(w.locator("nav>button").nth(1));
  await w.waitForFunction(
    () => window.api.call("data").posts[0].scheduled !== "",
  );
  console.log("PASS search and cross-date drag");
  await click("标记已发布");
  await click("确认归档");
  for (let i = 0; i < 5; i++)
    await w
      .locator(".metrics input")
      .nth(i)
      .fill(String(123 + i));
  await w.locator(".metrics input").first().fill("-4");
  await toast("请填写非负整数");
  assert.equal(await w.locator(".metrics input").first().inputValue(), "123");
  await input("https://x.com/…").fill("https://x.com/example/status/123");
  const published = (await data()).posts[0];
  assert.deepEqual(
    ["views", "likes", "replies", "reposts", "bookmarks"].map(
      (k) => published[k],
    ),
    ["123", "124", "125", "126", "127"],
  );
  assert.equal(published.url, "https://x.com/example/status/123");
  await nav("验证系列");
  assert.match(await w.locator(".breakdown").innerText(), /已发布 1.*待发 0/);
  await click("更多操作");
  await click("移入回收站");
  await nav("回收站");
  assert.equal(await w.locator(".planTime button").count(), 0);
  await click("更多操作");
  await w.locator(".more").getByText("恢复帖子").click();
  await toast("已恢复帖子");
  await click("更多操作");
  await click("移入回收站");
  await nav("回收站");
  await click("恢复帖子");
  assert.equal((await data()).posts[0].views, "123");
  await setDialog(root);
  await click("设置与数据");
  for (const [label, theme] of [
    ["深色", "dark"],
    ["浅色", "light"],
    ["跟随系统", "auto"],
  ]) {
    await click(label);
    assert.equal(await w.locator("main").getAttribute("class"), theme);
    assert.ok(
      await w.getByRole("button", { name: label, exact: true }).isDisabled(),
    );
  }
  for (const [label, ext] of [
    ["导出 JSON", "json"],
    ["导出 Markdown", "md"],
  ]) {
    const file = path.join(root, "posts." + ext);
    await setDialog(file);
    await click(label);
    const text = fs.readFileSync(file, "utf8");
    if (ext === "json")
      assert.deepEqual(JSON.parse(text).posts, (await data()).posts);
    else
      for (const val of ["内部标题测试", "第二行", "私密", "file:", "验证系列"])
        assert.ok(text.includes(val));
  }
  await setDialog(null);
  for (const label of ["完整备份", "恢复备份", "导出 JSON", "导出 Markdown"]) {
    await click(label);
    await toast("已取消");
  }
  await setDialog(root);
  await click("完整备份");
  const backup = path.join(
    root,
    fs.readdirSync(root).find((n) => n.startsWith("PostList-20")),
  );
  await click("关闭");
  await w.locator(".body").fill("测试修改");
  await setDialog(backup, 0);
  await click("设置与数据");
  await click("恢复备份");
  assert.equal((await data()).posts[0].body, "测试修改");
  await setDialog(backup);
  await click("恢复备份");
  assert.equal((await data()).posts[0].body, "正文一行\n第二行");
  console.log(
    "PASS archive/metrics/trash and backup restore (native dialogs stubbed)",
  );
  const draft = path.join(root, "draft.json");
  fs.writeFileSync(
    draft,
    JSON.stringify({
      schema: "postlist.v1",
      date: "2026-12-12",
      posts: [{ id: "cli", body: "CLI 测试", files: [png] }],
    }),
  );
  execFileSync(
    process.execPath,
    ["--experimental-sqlite", "import.cjs", draft, "--apply"],
    { env },
  );
  await nav("全部待发");
  await w.getByText("CLI 测试").waitFor();
  // A non-save failure must not block background inbox updates.
  await w.locator("article").filter({ hasText: "CLI 测试" }).click();
  await setDialog(path.join(root, "missing.png"));
  await w.locator(".gallery .add").click();
  await w.getByText(/ENOENT/).waitFor();
  deliver("2026-12-15", [fixture]);
  await nav("今日热点");
  await w.getByText("热点测试A").waitFor();
  assert.equal(await w.locator("nav .badge").innerText(), "1");
  await click("关闭提示");
  await rail(4).click();
  assert.ok(await w.locator(".schedule .primary").isDisabled());
  await w.locator(".schedule select").selectOption("hot1");
  await click("取消");
  assert.ok((await post("hot1")).unread);
  await w.getByText("热点测试A").click();
  assert.equal(await w.locator("nav .badge").count(), 0);
  assert.equal(await input("添加配图建议").inputValue(), "图片");
  assert.equal(await input("粘贴原文链接").inputValue(), fixture.sourceUrl);
  await w.locator(".body").fill("热点人工编辑");
  deliver("2026-12-15", [
    fixture,
    {
      ...fixture,
      id: "hot2",
      title: "热点测试B",
      body: "仅用于验证B",
      priority: false,
    },
  ]);
  await w.getByText("热点测试B").waitFor();
  assert.equal(
    (await data()).posts.find((x) => x.id === "hot1").body,
    "热点人工编辑",
  );
  await w.locator("article").first().dragTo(w.locator(".rail button").last());
  await w.locator(".schedule [type=date]").fill("2027-09-01");
  await click("安排到这天");
  assert.equal(
    (await data()).posts.find((x) => x.id === "hot1").scheduled,
    "2027-09-01T12:00",
  );
  console.log(
    "PASS CLI refresh / live inbox / unread / no overwrite / arbitrary date drag",
  );
  await a.close();
  a = null;
  deliver("2026-12-16", [
    fixture,
    { ...fixture, id: "hot3", title: "补收测试", body: "仅用于验证C" },
  ]);
  await launch();
  await nav("今日热点");
  await w.getByText("补收测试").waitFor();
  const d = await data();
  assert.equal(d.posts.length, 5);
  assert.equal(d.posts.filter((p) => p.unread).length, 2);
  assert.equal(d.posts.filter((p) => p.status === "待审核").length, 3);
  assert.equal(d.posts[0].status, "已发布");
  await w.getByText("补收测试").click();
  await w.locator(".state").selectOption("已发布");
  await click("关闭");
  assert.equal(await w.locator(".state").inputValue(), "待审核");
  await w.locator(".state").selectOption("已发布");
  await click("确认归档");
  await w
    .locator('.edit input[type="datetime-local"]')
    .nth(1)
    .fill("2025-01-01T11:12");
  await w.locator('.edit input[type="datetime-local"]').nth(1).press("Tab");
  const getHot = async () => (await data()).posts.find((p) => p.id === "hot3");
  assert.equal((await getHot()).actual, "2025-01-01T11:12");
  await click("退回草稿");
  assert.equal((await getHot()).actual, "");
  assert.equal(await w.locator("h1").innerText(), "今日热点");
  assert.equal(await w.locator(".current b").innerText(), "补收测试");
  await w.locator(".detail footer .primary").click();
  await click("确认归档");
  assert.ok((await getHot()).actual);
  assert.notEqual((await getHot()).actual, "2025-01-01T11:12");
  await nav("今天");
  const length = (await data()).posts.length;
  await w.locator(".middle .empty button").click();
  assert.equal((await data()).posts.length, length + 1);
  await w.locator(".title").fill("临时排期");
  await nav("全部待发");
  const search = w.locator(".search input");
  await search.fill("CLI 测试");
  assert.equal(await w.locator(".body").inputValue(), "CLI 测试");
  await w.locator(".detail footer .primary").click();
  assert.match(await w.locator(".dialog").innerText(), /未命名帖子/);
  await click("关闭");
  await search.fill("不存在的稿件");
  assert.equal(await w.locator(".detail").count(), 0);
  await click("清除搜索");
  assert.equal(await search.inputValue(), "");
  await click("筛选");
  await w.locator(".filters select").first().selectOption("待审核");
  await click("清除筛选");
  assert.equal(await w.locator(".filters").count(), 0);
  await click("筛选");
  await w.locator(".filters select").first().selectOption("待审核");
  assert.equal(await w.locator(".title").inputValue(), "热点测试A");
  await click("清除");
  await w
    .locator("article")
    .filter({ hasText: "临时排期" })
    .locator(".ring")
    .click();
  assert.match(await w.locator(".dialog").innerText(), /临时排期/);
  await click("关闭");
  await nav("今日热点");
  console.log(
    "PASS search/filter selection / empty action / confirmation / re-publish timestamp / hot draft / refresh after file error",
  );
  await extra();
  assert.deepEqual(errors, []);
  await a.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(1050, 680),
  );
  await click("设置与数据");
  await click("深色");
  await click("关闭");
  await shot("narrow");
  await rail(6).click();
  await w.locator(".schedule").waitFor();
  await shot("schedule");
  await click("取消");
  await click("收件设置");
  await shot("inbox");
  await close();
  await nav("最近7天");
  await nav("明天");
  await w.locator(".planTime button").waitFor();
  await shot("timeline");
  await click("改期");
  await w.getByText(/当前排期未变/).waitFor();
  await click("取消");
  assert.deepEqual(errors, []);
  console.log(
    "PASS restart / offline catch-up / duplicate IDs / archive persisted",
  );
}
async function extra() {
  const date = (i) => rail(i).getAttribute("title");
  const today = await date(1),
    tomorrow = await date(2);
  const shortcut = process.platform === "darwin" ? "Meta+" : "Control+";
  await click("任意日期");
  await w.locator(".schedule select").selectOption("hot2");
  await w.locator(".schedule [type=date]").fill("2028-02-29");
  await w.locator(".schedule [type=time]").fill("15:31");
  await click("安排到这天");
  assert.equal((await post("hot2")).scheduled, "2028-02-29T15:31");
  assert.equal((await post("hot2")).unread, false);
  const leap = await post("hot2");
  await click("改期");
  assert.equal(
    await w.locator(".schedule [type=date]").inputValue(),
    "2028-02-29",
  );
  assert.ok(await w.locator(".schedule .primary").isDisabled());
  await click("取消");
  assert.deepEqual(await post("hot2"), leap);
  await click("更多操作");
  await click("重新安排时间");
  assert.equal(await w.locator(".schedule [type=time]").inputValue(), "15:31");
  await w.locator(".schedule [type=date]").fill(today);
  await click("安排到这天");
  await click("更多操作");
  await w.locator(".more").getByText("延期到明天").click();
  await toast(tomorrow + " 15:31");
  const scheduled = await post("hot2");
  assert.equal(scheduled.scheduled, tomorrow + "T15:31");
  await w.locator(".planTime button").press("Enter");
  await w.getByText(/当前排期未变/).waitFor();
  assert.ok(
    await w
      .locator(".schedule [type=date]")
      .evaluate((x) => document.activeElement === x),
  );
  assert.ok(await w.locator(".schedule .primary").isDisabled());
  await w.locator(".schedule [type=time]").fill("");
  await w.getByText("请填写日期和时间").waitFor();
  await w.keyboard.press("Escape");
  await click("更多操作");
  assert.equal(await w.locator(".more").getByText("延期到明天").count(), 0);
  await click("重新安排时间");
  await click("取消");
  assert.deepEqual(await post("hot2"), scheduled);
  await shot("tomorrow");
  await click("改期");
  await w.locator(".schedule [type=time]").fill("18:29");
  await click("安排到这天");
  await toast(tomorrow + " 18:29");
  assert.equal((await post("hot2")).scheduled, tomorrow + "T18:29");
  console.log(
    "PASS tomorrow and later date / keyboard / unchanged submit disabled / cancel preserves revision and rank / reschedule",
  );
  await w.locator(".edit input[type=datetime-local]").first().fill("");
  assert.equal((await post("hot2")).scheduled, "");
  await nav("今日热点");
  await item("热点测试B").click();
  await rail(2).click();
  assert.equal((await post("hot2")).scheduled, tomorrow + "T12:00");
  await nav("今日热点");
  await rail(5).click();
  await w.locator(".schedule [type=time]").fill("11:23");
  await click("新建排期草稿");
  await w.locator(".title").fill("排期新稿");
  assert.equal((await data()).posts.at(-1).scheduled.slice(11), "11:23");
  assert.equal((await data()).posts.at(-1).status, "草稿");
  assert.ok(!(await data()).posts.at(-1).hot);
  await nav("今日热点");
  await click("收件设置");
  await click("暂停收件");
  await toast("已暂停");
  await close();
  await a.close();
  a = null;
  deliver("2026-12-17", [
    { ...fixture, id: "hot4", title: "暂停时送达", body: "暂停收件测试" },
    { ...fixture, id: "hot3", body: "不能覆盖" },
  ]);
  await launch();
  await nav("今日热点");
  assert.equal((await data()).sync.mode, "");
  assert.equal(await post("hot4"), undefined);
  await click("设置与数据");
  await click("恢复收件");
  await toast("新增 1 条");
  await close();
  assert.equal((await post("hot3")).status, "已发布");
  assert.equal((await post("hot3")).body, "仅用于验证C");
  await item("暂停时送达").dragTo(rail(3));
  assert.equal((await post("hot4")).status, "待审核");
  assert.ok((await post("hot4")).scheduled);
  await nav("今日热点");
  const bad = path.join(dir, "postlist-2027-01-01.json");
  fs.writeFileSync(bad, "{");
  await w
    .locator(".notice")
    .filter({ hasText: "postlist-2027-01-01" })
    .waitFor();
  await w.locator(".notice button").click();
  assert.ok(await w.locator(".dialog .warn").count());
  fs.writeFileSync(
    bad,
    JSON.stringify({ schema: "postlist.v1", date: "2027-01-01", posts: [] }),
  );
  await click("重新扫描");
  await toast("新增 0 条");
  assert.equal((await data()).sync.error, "");
  await close();
  console.log(
    "PASS selected and unselected scheduling / leap day / time / postpone / remove schedule / empty new draft / pause restart, resume and dedup / invalid daily file recovery",
  );
  await nav("明天");
  await w.keyboard.press(shortcut + "n");
  await w.locator(".title").fill("明日新建");
  assert.equal((await data()).posts.at(-1).scheduled, tomorrow + "T12:00");
  await w.locator(".state").selectOption("待确认");
  await w.locator(".state").selectOption("待发布");
  await nav("最近7天");
  await click("全部折叠或展开");
  assert.equal(await w.locator("article").count(), 0);
  await click("全部折叠或展开");
  const first = w.locator(".group").first();
  await first.locator(".date").click();
  assert.equal(await first.locator("article").count(), 0);
  await first.locator(".date").click();
  await item("明日新建").dragTo(first.locator(".date"));
  const dayRows = () =>
    w.locator(".group").first().locator("article b").allInnerTexts();
  assert.ok((await dayRows()).includes("明日新建"));
  await item("明日新建").dragTo(item("临时排期"), {
    targetPosition: { x: 40, y: 8 },
  });
  assert.ok(
    (await dayRows()).indexOf("明日新建") <
      (await dayRows()).indexOf("临时排期"),
  );
  const ranked = (await data()).posts.find((p) => p.title === "临时排期");
  assert.ok(ranked.rank > 0);
  await item("临时排期").dragTo(first.locator(".date"));
  await toast("计划时间未变");
  assert.deepEqual(await post(ranked.id), ranked);
  await nav("今天");
  await item("临时排期").click();
  await w.locator('.edit [title="延期到明天"]').click();
  await nav("明天");
  await item("临时排期").dragTo(w.locator("nav>button").nth(4));
  await toast("已取消排期");
  await nav("灵感箱");
  await item("临时排期").click();
  await w.locator('.edit [title="安排到明天"]').click();
  await toast(tomorrow + " 12:00");
  assert.equal((await post(ranked.id)).scheduled, tomorrow + "T12:00");
  await item("临时排期").dragTo(w.locator("nav>button").nth(4));
  await nav("灵感箱");
  await item("临时排期").click();
  await w.locator(".assets select").selectOption("素材待补充");
  await nav("缺少素材");
  await item("临时排期").click();
  await w.locator(".assets select").selectOption("需要配图");
  await nav("还没写完");
  await item("临时排期").click();
  await w.locator(".assets select").selectOption("纯文字");
  await w.locator('nav [title="添加分类"]').click();
  await input("分类名称").fill("   ");
  assert.ok(await w.locator(".category .primary").isDisabled());
  await input("分类名称").fill(" 模型对比 ");
  await w.getByText(/这个分类已存在/).waitFor();
  assert.ok(await w.locator(".category .primary").isDisabled());
  await input("分类名称").fill("自定义验证");
  await w.locator(".category .primary").click();
  await click("新建帖子");
  await w.locator(".title").fill("分类新稿");
  await w.locator(".body").fill("特殊字符 🧰#&?+");
  await input("选择或输入系列").fill("验证系列");
  assert.equal(await w.locator(".field select").inputValue(), "自定义验证");
  await nav("验证系列");
  assert.match(await w.locator(".breakdown").innerText(), /已发布 1.*待发 1/);
  await click("筛选");
  await w.locator(".filters select").last().selectOption("自定义验证");
  assert.equal(await w.locator("article").count(), 1);
  await w.keyboard.press(shortcut + "f");
  assert.ok(
    await w
      .locator(".search input")
      .evaluate((el) => el === document.activeElement),
  );
  await w.keyboard.type("zzz");
  await click("清除搜索和筛选");
  assert.equal(await w.locator("article").count(), 2);
  await click("新建帖子");
  assert.equal(await input("选择或输入系列").inputValue(), "验证系列");
  await nav("自定义验证");
  await item("分类新稿").click();
  await w.locator(".detail footer .outline").click();
  const url = new URL(await a.evaluate(() => globalThis.testCalls.at(-1)));
  assert.equal(url.searchParams.get("text"), "特殊字符 🧰#&?+");
  console.log(
    "PASS all navigation / day grouping, collapse, ordering and drag / keyboard / states / needs / custom categories / series / combined filters / encoded X intent",
  );
  const gif = path.join(root, "test.gif");
  fs.writeFileSync(
    gif,
    Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64"),
  );
  const target = await w.locator(".body").boundingBox();
  const session = await w.context().newCDPSession(w);
  for (const type of ["dragEnter", "dragOver", "drop"])
    await session.send("Input.dispatchDragEvent", {
      type,
      x: Math.round(target.x + 3),
      y: Math.round(target.y + 3),
      data: {
        items: [],
        files: [
          gif,
          path.join(root, "test.png"),
          path.join(root, "fixture.webm"),
        ],
        dragOperationsMask: 1,
      },
    });
  await session.detach();
  await w.locator(".tile").nth(2).waitFor();
  fs.renameSync(gif, gif + ".moved");
  await click("查看素材");
  await w.waitForFunction(
    () => document.querySelector(".media img")?.naturalWidth === 1,
  );
  await w.locator(".media .buttons button").nth(1).click();
  await w.waitForFunction(
    () => document.querySelector(".media img")?.naturalWidth > 1,
  );
  await w.keyboard.press("ArrowRight");
  await w.waitForFunction(
    () => document.querySelector(".media video")?.videoWidth === 96,
  );
  await w.keyboard.press("ArrowLeft");
  await w.locator(".media .buttons button").first().click();
  await w.waitForFunction(
    () => document.querySelector(".media img")?.naturalWidth === 1,
  );
  await w.keyboard.press("Escape");
  await click("预览");
  assert.equal(await w.locator(".preview img").count(), 2);
  assert.equal(await w.locator(".preview video").count(), 1);
  await close();
  await w.locator(".body").focus();
  await a.evaluate(
    ({ clipboard, nativeImage }, f) =>
      clipboard.writeImage(nativeImage.createFromPath(f)),
    path.join(root, "test.png"),
  );
  await w.keyboard.press(shortcut + "v");
  await w.locator(".tile").nth(3).waitFor();
  await a.evaluate(({ clipboard }) => clipboard.writeText("测试"));
  await click("粘贴图片");
  await w.getByText(/剪贴板中没有图片/).waitFor();
  await click("重新载入");
  await toast("已重新载入本地数据");
  assert.equal(await w.getByRole("alert").count(), 0);
  console.log(
    "PASS OS file drag events for GIF, image and video / moved originals / gallery keys and arrows / post preview / paste shortcut / empty clipboard",
  );
  await nav("今日热点");
}
run()
  .catch(async (e) => {
    console.error(e);
    process.exitCode = 1;
    if (w && !w.isClosed())
      await w.screenshot({ path: path.join(root, "error.png"), scale: "css" });
  })
  .finally(async () => {
    if (a) {
      if (clip)
        await a.evaluate(({ clipboard: c }, clip) => {
          c.clear();
          for (let [k, b] of clip) c.writeBuffer(k, Buffer.from(b, "base64"));
        }, clip);
      await a.close();
    }
  });
