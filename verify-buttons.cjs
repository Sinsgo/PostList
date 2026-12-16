// Exercise an unmodified build. No direct renderer actions, DOM click() or force clicks.
const { _electron } = require("playwright");
const { parse } = require("@vue/compiler-sfc");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const version = require("./package.json").version;
const bin =
  process.env.POSTLIST_TEST_BIN ||
  path.resolve(
    "release",
    version,
    "mac-arm64/PostList.app/Contents/MacOS/PostList",
  );
const source = fs.readFileSync("App.vue", "utf8");
const buttons = [];
function index(node) {
  if (node.tag === "button")
    buttons.push({
      line: node.loc.start.line,
      handler:
        node.loc.source
          .match(/@click(?:\.stop)?="([^"]+)"/)?.[1]
          .trim()
          .replace(/\s+/g, " ") || "submit",
    });
  node.children?.forEach(index);
}
index(parse(source).descriptor.template.ast);
assert.equal(buttons.length, 66, "按钮模板有变化，请同步更新验收清单");
const names =
  "主导航|系列|在新帖中添加系列|新建分类入口|分类导航|设置与数据|侧栏收件设置|清除搜索|筛选开关|顶部新建帖子|热点标题栏同步|全部折叠或展开|清除筛选条件|扫描状态栏收件设置|上周|热点日期|下周|任意日期|日期分组|列表归档圆圈|空列表清除搜索和筛选|空列表选择或更改收件目录|空列表新建帖子|帖子预览|更多操作|菜单安排到明天|菜单重新安排时间|菜单回收或恢复|复制正文|计划时间旁的快捷按钮|优先推荐|打开原文|粘贴图片|打开素材所在文件夹|查看素材|删除附件|添加素材|重做配图|单帖配图开关|移除自动素材|底栏恢复帖子|打开 X 发帖|底栏标记已发布|退回草稿|关闭弹窗|切换主题|设置内选择目录|自动查找|重新扫描|收件开关|自动配图开关|立即扫描素材|完整备份|恢复备份|导出 JSON|导出 Markdown|提交新分类|确认排期|取消排期弹窗|确认归档|上一个附件|下一个附件|复制图片|显示文件|关闭提示|重新载入".split(
    "|",
  );
assert.equal(names.length, buttons.length);
const root = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), "postlist-buttons-")),
);
const home = path.join(root, "app"),
  inbox = path.join(
    root,
    "Library/CloudStorage/GoogleDrive-QA/My Drive/PostList-Inbox",
  ),
  first = path.join(root, "first");
const env = { ...process.env, POSTLIST_HOME: home };
for (const d of [inbox, first]) fs.mkdirSync(d, { recursive: true });
execFileSync(
  process.execPath,
  ["--experimental-sqlite", "-e", "require('./store.cjs').setting('inbox','')"],
  { env },
);
const base = path.resolve("release", version);
fs.mkdirSync(base, { recursive: true });
const out = fs.mkdtempSync(path.join(base, "buttons-"));
console.log(out);
const report = {
  version,
  bin,
  sourceHash: hash(source),
  started: new Date().toISOString(),
  buttons: buttons.map((b, i) => ({ id: i + 1, name: names[i], ...b })),
  events: [],
  errors: [],
};
let app, w, clip;
const loc = (s) => w.locator(s);
const named = (label, scope = "main") =>
  loc(scope).getByRole("button", { name: label, exact: true });
const read = () => w.evaluate(() => window.api.call("data"));
const row = async (id) => (await read()).posts.find((p) => p.id === id);
const shown = async (s) => loc(s).waitFor({ state: "visible" });
const gone = async (s) => loc(s).waitFor({ state: "detached" });
const toast = async (text) =>
  loc(".feedback").filter({ hasText: text }).waitFor();
const textIs = async (s, expected) =>
  assert.equal(await loc(s).innerText(), expected);
const dialogs = (file, confirm = 1) =>
  app.evaluate(
    ({ dialog }, [file, confirm]) => {
      dialog.showOpenDialogSync = () => (file ? [file] : undefined);
      dialog.showOpenDialog = async () => ({
        canceled: !file,
        filePaths: file ? [file] : [],
      });
      dialog.showSaveDialogSync = () => file;
      dialog.showMessageBoxSync = () => confirm;
    },
    [file, confirm],
  );
const external = () => app.evaluate(() => globalThis.calls);
const save = () =>
  fs.writeFileSync(
    path.join(out, "events.json"),
    JSON.stringify(report, null, 2),
  );
const snap = async (name) =>
  w.screenshot({
    path: path.join(out, name),
    type: "jpeg",
    quality: 76,
    scale: "css",
  });
async function hit(id, where, expected, verify) {
  const b = typeof where === "string" ? named(where) : where;
  const seq = report.events.length + 1,
    key = String(seq).padStart(3, "0");
  const record = {
    seq,
    id,
    name: names[id - 1],
    expected,
    before: key + "-before.jpg",
    after: key + "-after.jpg",
    pass: false,
  };
  report.events.push(record);
  try {
    assert.ok(record.name);
    await b.waitFor({ state: "visible" });
    assert.equal(await b.count(), 1);
    await b.scrollIntoViewIfNeeded();
    await b.hover();
    await snap(record.before);
    // Capture in the target window, before Vue has a chance to remove a clicked node.
    await b.evaluate((el) => {
      if (el.tagName !== "BUTTON") throw Error("预期按钮");
      window.clickProof = [];
      for (const kind of ["pointerdown", "pointerup", "click"]) {
        window.addEventListener(
          kind,
          (e) => {
            const target = e.target.closest("button");
            window.clickProof.push({
              kind: e.type,
              trusted: e.isTrusted,
              mouse: e.pointerType,
              button: e.button,
              detail: e.detail,
              x: e.clientX,
              y: e.clientY,
              matched: el === target,
              at: new Date().toISOString(),
              label:
                target?.innerText.trim() ||
                target?.getAttribute("aria-label") ||
                target?.title,
              title: target?.title,
              area: target?.parentElement.className,
            });
          },
          { once: true, capture: true },
        );
      }
    });
    await b.click();
    record.input = await w.evaluate(() => window.clickProof);
    assert.deepEqual(
      record.input.map((x) => x.kind),
      ["pointerdown", "pointerup", "click"],
    );
    assert.ok(
      record.input.every(
        (x) => x.trusted && x.matched && x.mouse === "mouse" && x.button === 0,
      ),
    );
    assert.ok(record.input[2].detail > 0);
    await verify();
    assert.deepEqual(report.errors, []);
    await snap(record.after);
    record.pass = true;
    console.log("✓", seq, id, record.name, record.input[2].label);
  } catch (e) {
    record.failure = e.message;
    await snap(record.after).catch(() => {});
    console.error("FAIL", seq, id, record.name, expected);
    throw e;
  } finally {
    save();
  }
}
const close = () =>
  hit(45, loc(".dialog .close"), "弹窗与遮罩关闭", () => gone(".veil"));
const settings = () =>
  hit(6, "设置与数据", "打开设置，显示备份与导出", () => shown(".settings"));
const more = () =>
  hit(25, "更多操作", "展开当前帖子的菜单", () => shown(".more"));
const nav = async (name) => {
  const button = loc("nav>button").filter({ hasText: name });
  await hit(1, button, "切换至" + name, async () => {
    await textIs("h1", name);
    assert.ok(await button.evaluate((el) => el.classList.contains("active")));
  });
};
async function setup() {
  app = await _electron.launch({ executablePath: bin, args: [], env });
  w = await app.firstWindow();
  w.setDefaultTimeout(6500);
  w.on("pageerror", (e) => report.errors.push(e.message));
  report.build = await app.evaluate(({ app, shell }, root) => {
    const os = process.getBuiltinModule("node:os");
    os.homedir = () => root;
    if (os.homedir() !== root) throw Error("无法隔离自动查找");
    globalThis.calls = [];
    shell.showItemInFolder = (file) => globalThis.calls.push({ file });
    shell.openExternal = async (url) => {
      globalThis.calls.push({ url });
    };
    return {
      version: app.getVersion(),
      path: app.getAppPath(),
      electron: process.versions.electron,
      arch: process.arch,
    };
  }, root);
  assert.equal(report.build.version, version);
  assert.ok(report.build.path.endsWith("app.asar"));
  report.packageHash = hash(fs.readFileSync(report.build.path));
  await shown("nav");
  assert.equal(fs.realpathSync((await read()).root), home);
  assert.equal((await read()).posts.length, 0);
  assert.equal((await read()).sync.mode, "");
  await dialogs(null);
}
async function exercise() {
  await setup();
  for (const name of [
    "今天",
    "明天",
    "最近7天",
    "全部待发",
    "灵感箱",
    "还没写完",
    "缺少素材",
    "已发布",
    "回收站",
    "今日热点",
  ])
    await nav(name);
  const rail = (i) => loc(".rail button").nth(i);
  const date = (i) => rail(i).getAttribute("title");
  const today = await date(1),
    tomorrow = await date(2);
  const shift = (n) => {
    const d = new Date(today + "T12:00Z");
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  await hit(15, "上周", "首日回退七天", async () =>
    assert.equal(await date(1), shift(-7)),
  );
  await hit(17, "下周", "首日恢复今天", async () =>
    assert.equal(await date(1), today),
  );
  for (let i = 1; i <= 7; i++) {
    await hit(
      16,
      rail(i),
      "空列表打开 " + shift(i - 1) + " 的新建排期弹窗",
      async () => {
        assert.equal(
          await loc(".schedule [type=date]").inputValue(),
          shift(i - 1),
        );
        await textIs(".schedule h2", "新建排期草稿");
      },
    );
    await hit(59, "取消", "关闭弹窗且没有创建草稿", async () => {
      await gone(".veil");
      assert.equal((await read()).posts.length, 0);
    });
  }
  await hit(18, "任意日期", "显示可编辑的日期和时间", async () => {
    await shown(".schedule [type=date]");
    await shown(".schedule [type=time]");
  });
  await loc(".schedule [type=date]").fill(tomorrow);
  await loc(".schedule [type=time]").fill("16:25");
  await hit(58, "新建排期草稿", "新增明天 16:25 的普通草稿", async () => {
    const rows = (await read()).posts;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].scheduled, tomorrow + "T16:25");
    assert.equal(rows[0].status, "草稿");
  });
  await nav("今日热点");
  const openInbox = async () => {
    await shown(".dialog.inbox");
    await textIs(".dialog h2", "收件设置");
  };
  await hit(11, loc(".headline button"), "未配置时转到收件设置", openInbox);
  await close();
  await hit(
    7,
    loc("aside footer [aria-label=收件设置]"),
    "侧栏打开收件设置",
    openInbox,
  );
  await close();
  await hit(14, loc(".notice button"), "扫描信息行打开收件设置", openInbox);
  await close();
  await hit(22, "选择收件目录", "撤销选择后仍未配置", async () => {
    await toast("已取消");
    assert.equal((await read()).sync.mode, "");
  });
  const choose = async (dir) => {
    await toast("新增 0 条");
    assert.equal((await read()).sync.mode, dir);
  };
  await dialogs(first);
  await hit(22, "选择收件目录", "绑定第一个临时目录", () => choose(first));
  await dialogs(inbox);
  await hit(22, "更改收件目录", "切换到模拟同步目录", () => choose(inbox));
  await hit(14, loc(".notice button"), "收件设置显示新目录", async () => {
    await openInbox();
    assert.ok((await loc(".dialog").innerText()).includes(inbox));
  });
  await dialogs(first);
  await hit(47, "选择目录", "从设置切换回第一个临时目录", () => choose(first));
  await hit(48, "自动查找", "从临时主目录发现唯一 PostList-Inbox", () =>
    choose(inbox),
  );
  await hit(50, "暂停收件", "停止本地收件并记住目录", async () => {
    await toast("已暂停");
    const s = (await read()).sync;
    assert.equal(s.mode, "");
    assert.equal(s.folder, inbox);
  });
  const packet = {
    date: today,
    schema: "postlist.v1",
    posts: [
      {
        id: "audit-news",
        title: "收件按钮测试",
        body: "隔离测试热点正文",
        category: "热点资讯",
        priority: "high",
        sourceDate: today,
        sourceUrl: "https://example.org/",
        mediaHint: "纯文字",
        status: "pending_review",
      },
    ],
  };
  fs.writeFileSync(
    path.join(inbox, "postlist-" + today + ".json"),
    JSON.stringify(packet),
  );
  await hit(50, "恢复收件", "补收一条，标为未读和待审核", async () => {
    await toast("新增 1 条");
    const p = await row("audit-news");
    assert.ok(p.unread);
    assert.equal(p.status, "待审核");
  });
  async function scan(id, b) {
    const last = (await read()).sync.last;
    await hit(id, b, "扫描时间更新，同一 ID 未重复导入", async () => {
      await toast("新增 0 条");
      const d = await read();
      assert.notEqual(d.sync.last, last);
      assert.equal(d.sync.total, 1);
      assert.equal(d.posts.filter((p) => p.id === "audit-news").length, 1);
    });
  }
  await scan(49, "重新扫描");
  await close();
  await scan(11, loc(".headline button"));
  await hit(18, "任意日期", "有稿时弹出热点选择框", () =>
    shown(".schedule select"),
  );
  await loc(".schedule select").selectOption("audit-news");
  await loc(".schedule [type=date]").fill(today);
  await loc(".schedule [type=time]").fill("11:18");
  await hit(58, "安排到这天", "热点排到今天 11:18，保留待审核", async () => {
    const p = await row("audit-news");
    assert.equal(p.scheduled, today + "T11:18");
    assert.equal(p.status, "待审核");
  });
  await more();
  await hit(
    26,
    named("延期到明天", ".more"),
    "移至明天且保留 11:18",
    async () =>
      assert.equal((await row("audit-news")).scheduled, tomorrow + "T11:18"),
  );
  await more();
  await hit(
    27,
    named("重新安排时间", ".more"),
    "弹窗回填原排期，无变化时禁止提交",
    async () => {
      assert.equal(await loc(".schedule [type=date]").inputValue(), tomorrow);
      assert.ok(await loc(".schedule .primary").isDisabled());
    },
  );
  await loc(".schedule [type=date]").fill(today);
  await hit(58, "安排到这天", "改回今天 11:18", async () =>
    assert.equal((await row("audit-news")).scheduled, today + "T11:18"),
  );
  await hit(
    30,
    loc(".planTime button"),
    "今日快捷延期到明天，保留时分",
    async () => {
      await toast(tomorrow + " 11:18");
      assert.equal((await row("audit-news")).scheduled, tomorrow + "T11:18");
    },
  );
  const saved = await row("audit-news");
  await hit(
    30,
    loc(".planTime button"),
    "明天显示改期，打开弹窗且未重复写入",
    async () => {
      await shown(".schedule");
      assert.deepEqual(await row("audit-news"), saved);
    },
  );
  await hit(59, "取消", "保留排期、排序、版本号", async () => {
    await gone(".veil");
    assert.deepEqual(await row("audit-news"), saved);
  });

  await nav("今天");
  const size = async () => (await read()).posts.length;
  let n = await size();
  await hit(
    23,
    loc(".middle .empty button"),
    "空列表新增今日中午草稿",
    async () => {
      assert.equal(await size(), n + 1);
      assert.equal((await read()).posts.at(-1).scheduled, today + "T12:00");
    },
  );
  await loc(".title").fill("今日空列表新稿");
  await hit(4, loc("nav [title=添加分类]"), "显示分类名称输入框", () =>
    shown(".category input"),
  );
  await loc(".category input").fill("模型对比");
  assert.ok(await loc(".category .primary").isDisabled());
  await loc(".category input").fill("按钮验收");
  await hit(57, loc(".category .primary"), "新分类持久化并选中", async () => {
    assert.ok((await read()).categories.includes("按钮验收"));
    await textIs("h1", "按钮验收");
  });
  n = await size();
  await hit(
    10,
    loc(".middle header .primary"),
    "顶部新建继承分类",
    async () => {
      assert.equal(await size(), n + 1);
      assert.equal((await read()).posts.at(-1).category, "按钮验收");
    },
  );
  await loc(".title").fill("分类测试");
  await nav("灵感箱");
  n = await size();
  await hit(3, "在新帖中添加系列", "新增草稿并聚焦系列输入框", async () => {
    assert.equal(await size(), n + 1);
    assert.ok(
      await loc("[list=series]").evaluate(
        (el) => el === document.activeElement,
      ),
    );
  });
  const id = (await read()).posts.at(-1).id,
    current = () => row(id);
  const body = "只复制这段正文\n测试符号 # & ?",
    title = "验收内部标题",
    url = "https://example.org/qa";
  await loc("[list=series]").fill("离线验证系列");
  await loc(".title").fill(title);
  await loc(".body").fill(body);
  await loc("[placeholder=粘贴原文链接]").fill(url);
  await loc(".field select").selectOption({ label: "按钮验收" });
  for (const cat of [
    "AI 实验",
    "模型对比",
    "热点资讯",
    "吐槽段子",
    "个人观点",
    "开发日常",
    "实用技巧",
    "灵感记录",
    "按钮验收",
  ]) {
    await hit(
      5,
      loc("nav>button:has(i)").filter({ hasText: cat }),
      "打开分类「" + cat + "」",
      async () => {
        await textIs("h1", cat);
        if (cat === "按钮验收") assert.equal(await loc("article").count(), 2);
      },
    );
  }
  await hit(
    2,
    loc("nav button[title=离线验证系列]"),
    "系列内显示唯一待发稿件",
    async () => {
      await textIs("h1", "离线验证系列");
      assert.equal(await loc("article").count(), 1);
      assert.equal(await loc(".title").inputValue(), title);
    },
  );
  for (const [num, selector] of [
    [12, ".headline button"],
    [19, ".date"],
  ]) {
    await hit(num, loc(selector), "折叠后列表不显示稿件", () =>
      gone("article"),
    );
    await hit(num, loc(selector), "展开后恢复原稿件", () =>
      textIs("article b", title),
    );
  }
  await loc(".search input").fill("找不到的关键字");
  await hit(8, "清除搜索", "搜索内容清空并恢复稿件", async () => {
    assert.equal(await loc(".search input").inputValue(), "");
    await textIs("article b", title);
  });
  await hit(9, "筛选", "展开两个筛选条件", async () =>
    assert.equal(await loc(".filters select").count(), 2),
  );
  await loc(".filters select").first().selectOption({ label: "待审核" });
  await hit(21, "清除搜索和筛选", "无结果时清除条件并显示原稿件", async () => {
    await gone(".filters");
    await textIs("article b", title);
  });
  await hit(9, "筛选", "再次打开筛选", () => shown(".filters"));
  await loc(".filters select").last().selectOption({ label: "按钮验收" });
  await hit(13, named("清除", ".filters"), "清空分类筛选并关闭筛选栏", () =>
    gone(".filters"),
  );
  await hit(9, "筛选", "展开状态选项", () => shown(".filters"));
  await loc(".filters select").first().selectOption({ label: "草稿" });
  await hit(9, "清除筛选", "工具栏移除生效的状态筛选", () => gone(".filters"));
  await hit(
    20,
    loc("article .ring"),
    "列表圆圈打开对应归档确认框",
    async () => {
      await shown(".dialog.publish");
      assert.ok((await loc(".dialog").innerText()).includes(title));
    },
  );
  await close();
  assert.equal((await current()).status, "草稿");
  await hit(31, "优先推荐", "设为高优先级，列表出现星标", async () => {
    assert.equal((await current()).priority, "high");
    await shown(".summary .star");
  });
  await hit(31, "优先推荐", "取消优先级并移除星标", async () => {
    assert.equal((await current()).priority, "");
    await gone(".summary .star");
  });
  await hit(32, "打开原文", "验证交给系统的原文链接，拦截外部跳转", async () =>
    assert.equal((await external()).at(-1).url, url),
  );
  await hit(
    42,
    loc(".detail footer .outline"),
    "验证 X 发帖网址只预填正文，拦截跳转",
    async () => {
      const u = new URL((await external()).at(-1).url);
      assert.equal(u.origin + u.pathname, "https://x.com/intent/post");
      assert.deepEqual([...u.searchParams], [["text", body]]);
    },
  );
  const file = path.join(root, "nav.png"),
    second = path.join(root, "title.png");
  await loc("aside").screenshot({ path: file, scale: "css" });
  await loc(".headline").screenshot({ path: second, scale: "css" });
  clip = await app.evaluate(({ clipboard: c }) =>
    c.availableFormats().map((k) => [k, c.readBuffer(k).toString("base64")]),
  );
  await hit(
    29,
    "复制正文",
    "剪贴板逐字符匹配正文，排除标题和私有字段",
    async () =>
      assert.equal(
        await app.evaluate(({ clipboard: c }) => c.readText()),
        body,
      ),
  );
  await hit(33, "粘贴图片", "纯文字剪贴板提供明确错误提示", async () => {
    await shown(".errorBar");
    assert.match(await loc(".errorBar").innerText(), /剪贴板中没有图片/);
  });
  await hit(65, "关闭提示", "错误栏关闭，当前稿件不变", async () => {
    await gone(".errorBar");
    assert.equal(await loc(".body").inputValue(), body);
  });
  await hit(33, "粘贴图片", "重复触发时仍显示错误栏", () => shown(".errorBar"));
  await hit(
    66,
    "重新载入",
    "重读本地数据后提示消失，显示已保存正文",
    async () => {
      await gone(".errorBar");
      await toast("已重新载入");
      assert.equal(await loc(".body").inputValue(), body);
    },
  );
  await dialogs(file);
  await hit(37, "添加素材", "选择本地图片后按原图内容复制入库", async () => {
    await shown(".tile");
    assert.equal(
      (await current()).attachments[0].key,
      hash(fs.readFileSync(file)) + ".png",
    );
  });
  const firstKey = (await current()).attachments[0].key;
  await app.evaluate(
    ({ clipboard: c, nativeImage: i }, f) => c.writeImage(i.createFromPath(f)),
    second,
  );
  await hit(33, "粘贴图片", "新增第二个不同图片附件", async () => {
    const p = await current();
    assert.equal(p.attachments.length, 2);
    assert.notEqual(p.attachments[1].key, firstKey);
    assert.equal(await loc(".tile").count(), 2);
  });
  const local = path.join(home, "media", firstKey);
  const checkReveal = async () => {
    const calls = await external();
    assert.equal(calls.at(-1).file, local);
    assert.ok(fs.existsSync(local));
  };
  await hit(
    34,
    "打开素材所在文件夹",
    "核对首图的本地路径与文件，拦截访达",
    checkReveal,
  );
  await hit(
    35,
    loc(".tile [title=查看素材]").first(),
    "第一张图片解码并打开预览",
    async () => {
      await w.waitForFunction(
        () => document.querySelector(".media img")?.naturalWidth > 0,
      );
      assert.ok(
        (await loc(".media img").getAttribute("src")).endsWith(firstKey),
      );
    },
  );
  const checkImage = async (k) => {
    await w.waitForFunction((key) => {
      const im = document.querySelector(".media img");
      return im && im.src.endsWith(key) && im.naturalWidth > 0;
    }, k);
  };
  await hit(62, "下一个附件", "预览切换到第二张图片", async () =>
    checkImage((await current()).attachments[1].key),
  );
  await hit(61, "上一个附件", "预览返回第一张图片", () => checkImage(firstKey));
  await hit(63, "复制图片", "剪贴板图像像素与第一张附件一致", async () =>
    assert.ok(
      await app.evaluate(
        ({ clipboard: c, nativeImage: i }, f) =>
          c.readImage().toBitmap().equals(i.createFromPath(f).toBitmap()),
        local,
      ),
    ),
  );
  await hit(64, "显示文件", "预览传出正确路径，拦截访达", async () => {
    await checkReveal();
    assert.equal((await external()).filter((c) => c.file === local).length, 2);
  });
  await close();
  await hit(24, "预览", "预览含正文和两张图片，不含内部标题", async () => {
    await textIs(".preview .text", body);
    assert.equal(await loc(".preview img").count(), 2);
    assert.ok(!(await loc(".preview").innerText()).includes(title));
  });
  await close();
  await loc(".tile").last().hover();
  await hit(
    36,
    loc(".tile [title=删除附件]").last(),
    "仅删除第二个附件，首张保留",
    async () =>
      assert.deepEqual(
        (await current()).attachments.map((x) => x.key),
        [firstKey],
      ),
  );
  await settings();
  for (const [name, theme] of [
    ["深色", "dark"],
    ["浅色", "light"],
    ["跟随系统", "auto"],
  ]) {
    await hit(46, name, "主题切换为" + name + "，选项显示已选中", async () => {
      assert.equal(await loc("main").getAttribute("class"), theme);
      assert.equal(await named(name).getAttribute("aria-pressed"), "true");
    });
  }
  await hit(51, "暂停配图", "配图暂停，立即扫描不可用", async () => {
    assert.equal((await read()).media.enabled, false);
    assert.ok(await named("立即扫描素材").isDisabled());
  });
  await hit(51, "恢复配图", "自动配图已恢复", async () =>
    assert.equal((await read()).media.enabled, true),
  );
  const seq = (await read()).media.result?.seq || 0;
  await hit(52, "立即扫描素材", "扫描完成，返回本次结果", async () => {
    await toast("扫描完成");
    assert.ok((await read()).media.result.seq > seq);
  });
  await close();
  await hit(39, "禁用此帖", "本帖禁用配图并隐藏重做", async () => {
    assert.equal((await current()).noMedia, true);
    await gone(".materialLine button[title]");
  });
  await hit(39, "启用此帖", "恢复单帖配图并显示重做", async () => {
    assert.equal((await current()).noMedia, false);
    await named("重做").waitFor();
  });

  // Create an independent, trusted image from this test window. No private assets or remote URL fetches.
  const picture = await loc(".detail header").screenshot({ scale: "css" });
  const key = hash(picture) + ".png",
    alias = "按钮测试插图";
  const approved = path.join(home, "approved");
  fs.mkdirSync(approved, { recursive: true });
  fs.writeFileSync(path.join(approved, key), picture);
  fs.writeFileSync(
    path.join(approved, "catalog.json"),
    JSON.stringify({
      assets: [
        {
          alias,
          key,
          source: "验收窗口",
          method: "本地截图",
          name: "验收窗口.png",
        },
      ],
    }),
  );
  await loc("[placeholder=添加配图建议]").fill("【本地素材】" + alias);
  await hit(38, "重做", "完成重做，自动图片与指定文件散列一致", async () => {
    await toast("重做结果：已就绪");
    assert.ok(
      (await current()).attachments.some((x) => x.key === key && x.automatic),
    );
  });
  await hit(40, "移除自动素材", "仅移除自动图片并保留手动附件", async () => {
    await toast("已移除自动素材");
    assert.deepEqual(
      (await current()).attachments.map((p) => p.key),
      [firstKey],
    );
  });
  await hit(38, "重做", "再次重做仍保留手动移除决定", async () => {
    await toast(/重做结果.*移除/);
    assert.deepEqual(
      (await current()).attachments.map((p) => p.key),
      [firstKey],
    );
  });
  await hit(
    43,
    loc(".detail footer .primary"),
    "底栏打开归档确认，未提前改变状态",
    async () => {
      await shown(".dialog.publish");
      assert.equal((await current()).status, "草稿");
    },
  );
  await hit(
    60,
    "确认归档",
    "写入已发布状态和实际时间，进入已发布",
    async () => {
      const p = await current();
      assert.equal(p.status, "已发布");
      assert.ok(p.actual);
      await textIs("h1", "已发布");
    },
  );
  await hit(44, "退回草稿", "恢复草稿并清空实际发布时间", async () => {
    const p = await current();
    assert.equal(p.actual, "");
    assert.equal(p.status, "草稿");
  });
  for (const entry of [28, 41]) {
    await more();
    await hit(28, "移入回收站", "软删除且保留附件", async () => {
      const p = await current();
      assert.equal(p.deleted, true);
      assert.equal(p.attachments[0].key, firstKey);
    });
    await nav("回收站");
    assert.equal((await read()).posts.filter((p) => p.deleted).length, 1);
    assert.equal(await loc("article").count(), 1);
    await textIs("article b", title);
    await textIs("nav > button.active small", "1");
    assert.equal(await loc(".title").inputValue(), title);
    if (entry === 28) await more();
    await hit(
      entry,
      named("恢复帖子", entry === 28 ? ".more" : ".detail footer"),
      "恢复原帖与附件引用",
      async () => {
        const p = await current();
        assert.equal(p.deleted, false);
        assert.equal(p.attachments[0].key, firstKey);
        assert.equal(await loc(".body").inputValue(), body);
      },
    );
  }
  await settings();
  const dest = path.join(root, "backup");
  fs.mkdirSync(dest);
  await dialogs(dest);
  let backup;
  await hit(53, "完整备份", "校验备份内所有帖子与附件文件散列", async () => {
    backup = path.join(dest, fs.readdirSync(dest)[0]);
    assert.deepEqual(
      JSON.parse(fs.readFileSync(path.join(backup, "posts.json"))).posts,
      (await read()).posts,
    );
    assert.equal(
      hash(fs.readFileSync(path.join(backup, "media", firstKey))) + ".png",
      firstKey,
    );
  });
  for (const [num, label, ext] of [
    [55, "导出 JSON", "json"],
    [56, "导出 Markdown", "md"],
  ]) {
    const target = path.join(root, "export." + ext);
    await dialogs(target);
    await hit(
      num,
      label,
      "读取导出文件并核对" + (num === 55 ? "全部记录" : "标题、正文和附件引用"),
      async () => {
        const contents = fs.readFileSync(target, "utf8");
        if (num === 55)
          assert.deepEqual(JSON.parse(contents).posts, (await read()).posts);
        else
          for (const expected of [title, body, firstKey])
            assert.ok(contents.includes(expected));
      },
    );
  }
  await close();
  await loc(".body").fill("仅在隔离库内修改，等待恢复");
  await settings();
  await dialogs(backup, 0);
  await hit(54, "恢复备份", "取消确认时保留修改", async () => {
    await toast("已取消");
    assert.ok((await current()).body.includes("等待恢复"));
  });
  await dialogs(backup, 1);
  await hit(
    54,
    "恢复备份",
    "确认后恢复原正文和附件，保留恢复前副本",
    async () => {
      await toast("恢复完成");
      const p = await current();
      assert.equal(p.body, body);
      assert.equal(p.attachments[0].key, firstKey);
      assert.equal(hash(fs.readFileSync(local)) + ".png", firstKey);
      assert.ok(
        fs
          .readdirSync(home)
          .some(
            (x) =>
              x.startsWith("PostList-") &&
              fs.existsSync(path.join(home, x, "posts.json")),
          ),
      );
    },
  );
  assert.deepEqual(report.errors, []);
}
exercise()
  .catch((e) => {
    report.errors.push(e.message);
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      if (app && clip)
        await app.evaluate(({ clipboard: c }, clip) => {
          c.clear();
          for (const [type, bytes] of clip)
            c.writeBuffer(type, Buffer.from(bytes, "base64"));
        }, clip);
    } finally {
      if (app) await app.close();
      report.finished = new Date().toISOString();
      const missing = report.buttons
        .filter((b) => !report.events.some((e) => e.id === b.id && e.pass))
        .map((b) => b.id);
      console.log("Covered", 66 - missing.length, "of 66. Missing", missing);
      if (
        missing.length ||
        report.errors.length ||
        report.events.some((e) => !e.pass)
      )
        process.exitCode = 1;
      report.missing = missing;
      save();
    }
  });
