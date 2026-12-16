const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { setting, batch } = require("./store.cjs");
const { setTimeout: delay } = require("node:timers/promises");
const daily = /^postlist-(\d{4}-\d\d-\d\d)\.json$/;
async function list(dir, root, entries, errors, depth = 0) {
  if (depth > 24) throw Error("目录层数超过限制");
  if ((await fs.promises.realpath(dir)) !== dir) throw Error("目录指向变化");
  let timer;
  const children = await Promise.race([
    fs.promises.readdir(dir, { withFileTypes: true }),
    new Promise((_, reject) => {
      timer = setTimeout(
        () =>
          reject(Object.assign(Error("目录读取超时"), { code: "ETIMEDOUT" })),
        8000,
      );
    }),
  ]).finally(() => clearTimeout(timer));
  for (const ent of children) {
    if (ent.name.startsWith(".") || /^(?:~|tmp[-_])|[~]$/i.test(ent.name))
      continue;
    const file = path.join(dir, ent.name),
      name = path.relative(root, file);
    if (ent.isSymbolicLink()) {
      if (/^postlist-.*[.]json$/.test(ent.name))
        errors.push(name + " · 仅允许普通 JSON 文件，已忽略链接");
      continue;
    }
    if (ent.isDirectory()) {
      try {
        await list(file, root, entries, errors, depth + 1);
      } catch (e) {
        errors.push(
          name +
            " · " +
            (e.code === "ETIMEDOUT"
              ? "本地目录读取超时，请检查文件是否可离线使用。将自动重试"
              : e.code || e.message),
        );
      }
    } else if (
      ent.isFile() &&
      (name === "_postlist-check.json" ||
        (/^postlist-[^/\\]+[.]json$/u.test(ent.name) &&
          !/(?:^|[-_.])(?:test|check|demo|sample|temp|tmp|partial|part|测试)(?:[-_.]|$)/i.test(
            ent.name,
          ) &&
          ent.name !== "postlist-2000-01-01.json"))
    )
      entries.push({ name, file });
  }
}
function discover() {
  const dir = path.join(os.homedir(), "Library/CloudStorage");
  const roots = fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter((n) => n.startsWith("GoogleDrive-"))
        .map((n) => path.join(dir, n))
    : [];
  if (process.platform === "win32")
    for (let c of "DEFGHIJKLMNOPQRSTUVWXYZ") roots.push(c + ":\\");
  let matches = roots
    .flatMap((r) =>
      ["My Drive", "我的云端硬盘", "我的云端硬碟", "マイドライブ"].map((n) =>
        path.join(r, n, "PostList-Inbox"),
      ),
    )
    .filter((p) => fs.existsSync(p));
  if (matches.length > 1) throw Error("找到多个收件箱，请手动选择");
  return matches[0];
}
function start(notify) {
  const retried = new Set();
  let recheck,
    watcher,
    waiting = [],
    timer,
    stopped = false,
    busy = false,
    again = false,
    version = 0,
    mode = setting("inbox") ?? "auto",
    folder = "",
    cache = new Map();
  let info = {
    mode,
    folder,
    last: setting("last") || "",
    state: "检查中",
    error: "",
    check: false,
  };
  async function scan(force = false) {
    if (stopped) return;
    if (busy) {
      again = true;
      return new Promise((resolve) => waiting.push(resolve));
    }
    busy = true;
    const run = version;
    let errors = [],
      added = 0,
      check = false,
      total = 0;
    try {
      if (!mode) {
        info = {
          mode,
          state: "已暂停",
          last: info.last,
          folder: setting("pausedInbox") || "",
          check,
          error: "",
        };
        return;
      }
      if (!folder) {
        const found = mode === "auto" ? discover() : mode;
        if (!found)
          throw Error(
            "等待 Google Drive 同步「我的云端硬盘 / PostList-Inbox」",
          );
        folder = fs.realpathSync(found);
        if (mode === "auto") {
          mode = folder;
          setting("inbox", folder);
        }
      }
      if (fs.realpathSync(folder) !== folder)
        throw Error("目录指向发生变化，请重新选择");
      if (!watcher) {
        try {
          watcher = fs.watch(folder, { recursive: true }, () => {
            clearTimeout(timer);
            timer = setTimeout(() => scan(true), 500);
          });
          watcher.on("error", () => {
            watcher?.close();
            watcher = null;
            scan();
          });
        } catch {
          /* network drives may only support polling */
        }
      }
      const names = [];
      await list(folder, folder, names, errors);
      names.sort((a, b) => a.name.localeCompare(b.name));
      for (const { name, file: f } of names) {
        if (run !== version) return;
        const m = daily.exec(path.basename(name)),
          probe = name === "_postlist-check.json";
        let handle;
        try {
          if ((await fs.promises.realpath(f)) !== f) throw Error("忽略链接");
          const stat = await fs.promises.lstat(f);
          if (run !== version) return;
          if (!stat.isFile() || stat.nlink > 1 || stat.size > 8 * 1024 * 1024)
            throw Error("文件不是独立文件或超过 8 MB");
          const tag = stat.ino + "-" + stat.mtimeMs + "-" + stat.size;
          if (!probe) total++;
          if (!force && cache.get(name) === tag) {
            if (probe) check = true;
            continue;
          }
          if (cache.get(name) !== tag) {
            await delay(350);
            if (run !== version) return;
          }
          handle = await fs.promises.open(
            f,
            fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0),
          );
          const opened = await handle.stat();
          if (
            opened.ino !== stat.ino ||
            opened.dev !== stat.dev ||
            opened.size !== stat.size ||
            opened.mtimeMs !== stat.mtimeMs ||
            fs.realpathSync(f) !== f ||
            !opened.isFile() ||
            opened.nlink > 1 ||
            fs.realpathSync(folder) !== folder
          )
            throw Error("文件已变更，将稍后重试");
          const raw = await handle.readFile("utf8");
          if (run !== version) return;
          const final = await handle.stat();
          if (run !== version) return;
          if (
            final.size !== opened.size ||
            final.mtimeMs !== opened.mtimeMs ||
            fs.realpathSync(f) !== f
          )
            throw Error("文件仍在写入");
          const doc = JSON.parse(raw.replace(/^\uFEFF/, ""));
          if (probe) {
            if (doc?.schema !== "postlist.v1" || !Array.isArray(doc.posts))
              throw Error("连接文件格式错误");
            check = true;
            cache.set(name, tag);
            continue;
          }
          if (m && doc.date !== m[1]) throw Error("date 与文件名日期不一致");
          const r = batch(doc, { apply: true, hot: true });
          retried.delete(name);
          added += r.count;
          if (r.conflicts.length)
            throw Error(
              "重复正文已跳过 " + r.conflicts.map((c) => c[0]).join("、"),
            );
          cache.set(name, tag);
        } catch (e) {
          if (run !== version) return;
          errors.push(
            name +
              " · " +
              (e instanceof SyntaxError
                ? "JSON 格式错误或尚未写完"
                : e.message),
          );
          if (!retried.has(name)) {
            retried.add(name);
            clearTimeout(recheck);
            recheck = setTimeout(() => scan(true), 2000);
          }
        } finally {
          await handle?.close();
        }
      }
      if (run !== version) return;
      info = {
        mode,
        folder,
        last: new Date().toISOString(),
        check,
        total,
        added,
        state: errors.length
          ? "部分失败"
          : watcher
            ? "本地监听中"
            : "本地轮询中",
        error: errors.join("\n"),
      };
      setting("last", info.last);
    } catch (e) {
      if (run !== version) return;
      watcher?.close();
      watcher = null;
      info = {
        mode,
        folder,
        last: info.last,
        state: "未连接",
        error: e.message,
        check: false,
      };
      folder = "";
    } finally {
      busy = false;
      if (!stopped && run === version) notify(info);
      if (again) {
        again = false;
        const pending = waiting.splice(0);
        scan(true).finally(() => pending.forEach((resolve) => resolve()));
      }
    }
  }
  const loop = setInterval(() => scan(), 300000);
  scan(true);
  return {
    scan,
    info: () => info,
    choose(dir) {
      if (dir === "resume") dir = setting("pausedInbox") || "auto";
      if (dir === "auto" && mode !== "auto") {
        const found = discover();
        if (!found)
          throw Error("未找到 PostList-Inbox，已保留原设置，请手动选择目录");
        dir = found;
      }
      if (dir && dir !== "auto") {
        dir = fs.realpathSync(dir);
        if (!fs.statSync(dir).isDirectory()) throw Error("请选择文件夹");
        fs.accessSync(dir, fs.constants.R_OK);
      }
      if (!dir && mode) setting("pausedInbox", mode);
      clearTimeout(timer);
      version++;
      mode = dir;
      folder = "";
      clearTimeout(recheck);
      retried.clear();
      cache.clear();
      if (mode && mode !== info.folder) setting("last", "");
      info = {
        mode,
        folder,
        state: "检查中",
        last: setting("last") || "",
        check: false,
        error: "",
      };
      notify(info);
      setting("inbox", mode);
      watcher?.close();
      watcher = null;
      return scan(true);
    },
    stop() {
      stopped = true;
      clearTimeout(recheck);
      clearTimeout(timer);
      version++;
      clearInterval(loop);
      watcher?.close();
    },
  };
}
module.exports = { start };
