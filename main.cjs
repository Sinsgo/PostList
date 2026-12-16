const {
  app,
  BrowserWindow,
  ipcMain,
  clipboard,
  nativeImage,
  shell,
  dialog,
  Menu,
} = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url");
const s = require("./store.cjs");
app.setPath("userData", s.root);
let win, sync, materials;
function open() {
  win = new BrowserWindow({
    width: 1390,
    height: 904,
    minWidth: 1050,
    minHeight: 680,
    backgroundColor: "#f6f7fa",
    title: "PostList",
    ...(process.platform === "darwin"
      ? { titleBarStyle: "hiddenInset", trafficLightPosition: { x: 19, y: 19 } }
      : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  const review = process.argv
    .find((a) => a.startsWith("--show-post="))
    ?.slice(12);
  win.loadFile(
    "dist/index.html",
    review && /^[a-z0-9._-]{1,240}$/i.test(review)
      ? { query: { post: review } }
      : {},
  );
  win.on("closed", () => {
    win = null;
    app.quit();
  });
}
function notify() {
  if (win && !win.isDestroyed()) win.webContents.send("change");
}
function file(key) {
  if (!/^[a-f0-9]{64}\.(png|jpe?g|webp|gif|mp4|mov|webm|m4v)$/.test(key))
    throw Error("无效附件");
  return path.join(s.media, key);
}
function existingFile(key) {
  const target = file(key);
  if (!fs.statSync(target, { throwIfNoEntry: false })?.isFile())
    throw Error("找不到附件，请从备份恢复或重新添加");
  return target;
}
function folder(title) {
  return dialog.showOpenDialogSync(win, {
    title,
    properties: ["openDirectory", "createDirectory"],
  })?.[0];
}
const commands = {
  data: () => ({
    posts: s.all(),
    categories: s.setting("categories"),
    base: pathToFileURL(s.media).href + "/",
    sync: sync.info(),
    media: materials.info(),
    root: s.root,
  }),
  blank: () => s.blank(require("node:crypto").randomUUID()),
  save: (list) => {
    const rev = s.save(list);
    materials.enqueue();
    return rev;
  },
  material: (args) => materials.action(args),
  categories: (x) => {
    s.setting("categories", x);
  },
  copy: (t) => clipboard.writeText(t),
  image: (key) => {
    const img = nativeImage.createFromPath(existingFile(key));
    if (img.isEmpty()) throw Error("无法复制此格式，请打开文件夹");
    clipboard.writeImage(img);
  },
  reveal: (key) => shell.showItemInFolder(existingFile(key)),
  paste: () => {
    const img = clipboard.readImage();
    if (img.isEmpty()) throw Error("剪贴板中没有图片");
    const p = path.join(s.root, "粘贴-" + Date.now() + ".png");
    fs.writeFileSync(p, img.toPNG(), { flag: "wx" });
    try {
      return s.attach(p);
    } finally {
      fs.unlinkSync(p);
    }
  },
  files: (paths) =>
    (
      paths ||
      dialog.showOpenDialogSync(win, {
        properties: ["openFile", "multiSelections"],
        filters: [
          {
            name: "图片与视频",
            extensions: [
              "png",
              "jpg",
              "jpeg",
              "webp",
              "gif",
              "mp4",
              "webm",
              "mov",
              "m4v",
            ],
          },
        ],
      }) ||
      []
    ).map((f) => s.attach(f)),
  backup: () => {
    const d = folder("选择备份存放位置");
    return d && s.backup(d);
  },
  restore: () => {
    const d = folder("选择含 posts.json 和 media 的备份目录");
    if (
      d &&
      dialog.showMessageBoxSync(win, {
        type: "warning",
        message: "恢复备份将替换当前帖子及分类。恢复前会先自动备份当前内容。",
        buttons: ["取消", "恢复"],
        defaultId: 0,
        cancelId: 0,
      }) === 1
    ) {
      const before = s.restore(
        d,
        ({ path, missing }) =>
          dialog.showMessageBoxSync(win, {
            type: "warning",
            message:
              "当前库有 " + missing + " 个附件已缺失或损坏，是否继续恢复？",
            detail:
              "已将现有稿件和其余附件保存到 " +
              path +
              "。缺失记录保留在 original.json。取消会保留当前帖子。",
            buttons: ["取消", "继续恢复"],
            defaultId: 0,
            cancelId: 0,
          }) === 1,
      );
      if (!before) return;
      materials.reset();
      sync.scan(true);
      return before.path;
    }
  },
  export: (fmt) => {
    if (!["json", "md"].includes(fmt)) return;
    const dest = dialog.showSaveDialogSync(win, {
      defaultPath: "PostList." + fmt,
    });
    if (!dest) return;
    const snap = s.snapshot();
    fs.writeFileSync(
      dest,
      fmt === "json"
        ? JSON.stringify(snap, null, 2)
        : snap.posts
            .map((p) =>
              [
                "## " + (p.title || "无标题"),
                p.body,
                ...Object.entries(p)
                  .filter(
                    ([k, v]) =>
                      v && !["title", "body", "attachments"].includes(k),
                  )
                  .map(([k, v]) => "- " + k + " · " + v),
                ...p.attachments.map(
                  (a) =>
                    "[" + a.name + "](" + pathToFileURL(file(a.key)).href + ")",
                ),
              ].join("\n\n"),
            )
            .join("\n\n---\n\n"),
    );
    return dest;
  },
};
ipcMain.on("postlist", (e, k, value) => {
  try {
    if (!Object.hasOwn(commands, k)) throw Error("未知操作");
    e.returnValue = { value: commands[k](value) };
  } catch (err) {
    e.returnValue = { error: err.message };
  }
});
ipcMain.handle("inbox", async (_e, action) => {
  try {
    if (action === "pick") {
      const result = await dialog.showOpenDialog(win, {
        title: "选择本地 PostList-Inbox 文件夹",
        properties: ["openDirectory"],
      });
      if (result.canceled || !result.filePaths.length)
        return { canceled: true };
      await sync.choose(result.filePaths[0]);
    } else if (action === "scan") {
      if (!sync.info().mode) throw Error("本地收件已暂停");
      await sync.scan(true);
    } else if (["pause", "resume", "auto"].includes(action)) {
      await sync.choose(action === "pause" ? "" : action);
    } else throw Error("未知收件操作");
    return sync.info();
  } catch (err) {
    return { error: err.message };
  }
});
ipcMain.handle("link", async (e, url) => {
  const u = new URL(url);
  if (!["https:", "http:"].includes(u.protocol)) throw Error("仅支持网页链接");
  await shell.openExternal(u.href);
});
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    win?.show();
    win?.focus();
  });
  app.whenReady().then(() => {
    materials = require("./materials.cjs").start(notify);
    sync = require("./sync.cjs").start(() => {
      notify();
      materials.enqueue(200);
    });
    require("electron").powerMonitor.on("resume", () => {
      sync.scan(true);
      materials.enqueue(1);
    });
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        ...(process.platform === "darwin" ? [{ role: "appMenu" }] : []),
        { role: "editMenu" },
        { role: "viewMenu" },
        { role: "windowMenu" },
      ]),
    );
    open();
    let version = 0;
    setInterval(() => {
      const v = s.db.prepare("PRAGMA data_version").get().data_version;
      if (v !== version) {
        version = v;
        materials.enqueue();
        notify();
      }
    }, 1500);
  });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => {
    sync?.stop();
    materials?.stop();
  });
}
