const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  os = require("node:os");
const s = require("./store.cjs"),
  render = require("./render-media.cjs"),
  assistant = require("./media-advisor.cjs");
const digest = (x) =>
  crypto
    .createHash("sha256")
    .update(typeof x === "string" ? x : JSON.stringify(x))
    .digest("hex");
const approved = path.join(s.root, "approved");
const video = (k) => /\.(mp4|mov|webm|m4v)$/.test(k);
function safe(name) {
  if (
    !/^(?:r20\.json|catalog\.json|[a-f0-9]{64}\.(?:png|jpe?g|gif|webp|mp4|mov|m4v|webm))$/.test(
      name,
    )
  )
    throw Error("素材未获授权");
  const f = path.join(approved, name);
  const stat = fs.lstatSync(f);
  if (
    !stat.isFile() ||
    stat.nlink !== 1 ||
    fs.realpathSync(f) !== path.join(fs.realpathSync(s.root), "approved", name)
  )
    throw Error("忽略链接或越界文件");
  return f;
}
function catalog() {
  const entries = [],
    charts = [],
    assets = [];
  for (const name of ["r20.json", "catalog.json"]) {
    try {
      const raw = JSON.parse(fs.readFileSync(safe(name), "utf8"));
      for (const [key, list] of Object.entries({ entries, charts, assets })) {
        if (raw[key] && !Array.isArray(raw[key])) throw Error();
        for (const entry of raw[key] || [])
          if (entry && typeof entry === "object") list.push(entry);
      }
    } catch (e) {
      if (e.code !== "ENOENT")
        throw Error("已核实素材目录无效，请检查 " + name);
    }
  }
  return { entries, charts, assets };
}
function request(p) {
  const r = s.setting("request:" + p.id);
  const note = [p.notes, r?.notes]
    .filter(Boolean)
    .join("\n")
    .match(/【(?:待补素材|本地素材|视频|数据图|网页截图)】[^\n]*/)?.[0];
  return {
    hint: (p.manualHint
      ? p.mediaHint
      : (p.hot && r?.hint) || p.mediaHint || r?.hint || note || ""
    ).trim(),
    url: p.sourceUrl || r?.url || "",
    date: p.sourceDate || r?.date || "",
    note: r?.notes || "",
    remote: r?.bodyHash,
    version: digest(r || {}),
  };
}
function plan(p, r, c) {
  const hint = r.hint,
    body = digest(p.body);
  const review = (why) => ({ why, status: "待复核" });
  if (r.remote && r.remote !== body)
    return review("来稿正文与本地不同，已保留原稿和附件");
  const known = c.entries.find((x) => x.id === p.id);
  if (known && known.bodyHash !== body)
    return review("正文与已核实版本不同，请复核素材");
  if (
    p.attachments.some(
      (a) =>
        a.automatic &&
        (a.bodyHash !== body ||
          (a.hintHash && a.hintHash !== digest([r.hint, r.url]))),
    )
  )
    return review("自动图生成后正文或来源有改动，请确认是否仍适用");
  if (/^【?纯文字|^不用配图|^无需配图/.test(hint)) return { status: "纯文字" };
  if (
    /^【待补素材】/.test(hint) &&
    p.attachments.length &&
    p.need === "素材已准备"
  )
    return { status: "已就绪" };
  if (/^【待补素材】/.test(hint))
    return {
      status: "待补充",
      why: hint.slice(6).trim() || "来稿标记待补素材",
    };
  if (known && (!hint || !known.hintHash || known.hintHash === digest(hint))) {
    if (!known.items?.length) return { status: "纯文字" };
    return { items: known.items };
  }
  if (known && known.hintHash !== digest(hint))
    return review("素材要求已变化，需要重新核对来源");
  if (!hint && p.attachments.length && p.need !== "素材待补充")
    return { status: "已就绪" };
  if (!hint && !p.videoHint && p.need === "纯文字") return { status: "纯文字" };
  if (!p.body.trim()) return { status: "待补充", why: "等待填写正文" };
  if (
    /(?:\.\.[/\\]|file:|[a-z]:\\|\/Users\/|\/etc\/|\/private\/|\/Volumes\/)/i.test(
      hint,
    )
  )
    return review("不读取来稿指定的本地路径");
  if (
    p.attachments.length &&
    p.need === "素材已准备" &&
    !p.attachments.some((a) => a.automatic) &&
    /^(?:【(?:网页截图|数据图)】|配一张简表)|原文截图|网页截图/.test(hint)
  )
    return { status: "已就绪" };
  if (/^【网页截图】|网页截图|原文截图/.test(hint)) {
    if (!r.url) return { status: "待补充", why: "缺少可核实的公开原文" };
    return { web: true };
  }
  if (/^【数据图】|绘制|数据图|配一张简表/.test(hint)) {
    const matches = c.charts.filter((x) => x.alias && hint.includes(x.alias));
    if (matches.length !== 1)
      return review("缺少唯一可核验的数据源、版本、样本、单位或口径");
    return {
      chart: matches[0],
      ambiguous: /排版未定|选择排版|帮我排版/.test(hint),
    };
  }
  const aliases = [
    ...c.assets,
    ...c.entries.flatMap((x) =>
      (x.items || [])
        .filter((a) => /^reports\/main20\/x\/0[1-4]\.png$/.test(a.source))
        .map((a) => ({ ...a, alias: a.source })),
    ),
  ];
  const matches = aliases
    .filter(
      (a) =>
        typeof a.alias === "string" &&
        a.alias.length >= 3 &&
        hint.includes(a.alias),
    )
    .sort((a, b) => hint.indexOf(a.alias) - hint.indexOf(b.alias));
  if (matches.length) {
    if (
      /^【视频】/.test(hint) &&
      matches.some((a) => !video(a.key) || !a.duration)
    )
      return review("需要已审核的原片和裁切区间");
    if (new Set(matches.map((a) => a.alias)).size !== matches.length)
      return review("多个来源同名，请手动确认");
    return {
      items: matches,
      partial:
        (hint.match(/\.(?:png|jpe?g|webp|gif|mov|mp4)\b/gi) || []).length >
        matches.length,
    };
  }
  if (
    p.attachments.length &&
    p.need !== "素材待补充" &&
    (p.need !== "需要视频" || p.attachments.some((a) => video(a.key)))
  )
    return { status: "已就绪" };
  if (/视频|录像|录屏/.test(hint) || p.videoHint || p.need === "需要视频")
    return { status: "待补充", why: "缺少已核实的原片或裁切区间" };
  if (
    /^week-/.test(p.id) &&
    !/图|录屏|视频|报错|附件|素材|截取|截图|可配/.test(hint)
  )
    return { status: "略过", why: "仅编辑提示" };
  if (
    /^(?:发帖注意|价格口径|编辑提示|仅作说明)/.test(hint) &&
    !/图|视频/.test(hint)
  )
    return { status: "略过", why: "仅编辑提示" };
  return { status: "待补充", why: "未匹配到已核实的本地素材，可手动补图" };
}
function signature(p, r, work) {
  return digest([
    4,
    p.id,
    p.title,
    p.body,
    p.sourceUrl,
    p.sourceDate,
    p.mediaHint,
    p.videoHint,
    p.notes,
    p.need,
    p.omitMedia,
    p.omitPlans,
    p.noMedia,
    p.attachments.map((a) => [a.key, fs.existsSync(path.join(s.media, a.key))]),
    r,
    work,
  ]);
}
async function produce(p, r, work, layout, valid) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "postlist-render-"));
  const done = [],
    failures = [];
  const outputId = (a) =>
    digest([p.id, r.hint, r.url, a.key || a.alias || "output"]);
  async function record(file, a) {
    const duration = await render.validate(file);
    if (a.duration && Math.abs(duration - a.duration) > 0.5)
      throw Error("裁切长度与要求不符");
    if (!valid()) return;
    const existing = p.attachments.find(
      (b) =>
        b.planId === outputId(a) && fs.existsSync(path.join(s.media, b.key)),
    );
    const attached = existing || s.attach(file);
    if (p.omitMedia?.includes(attached.key))
      throw Error("已按你的选择保留移除状态");
    done.push({
      ...attached,
      name: a.name || attached.name,
      source: a.source,
      method: a.method,
      automatic: true,
      planId: outputId(a),
      bodyHash: digest(p.body),
      hintHash: digest([r.hint, r.url]),
    });
  }
  try {
    if (work.items) {
      for (const a of work.items) {
        if (!valid()) return { done: [], failures: [] };
        try {
          if (!a.source || !a.name || !a.method) throw Error("未注明素材来源");
          if (p.omitPlans?.includes(outputId(a)))
            throw Error("已移除，未自动恢复");
          if (p.omitMedia?.includes(a.key)) throw Error("已移除，未自动恢复");
          if (a.snippet) {
            if (
              !a.reviewed ||
              typeof a.snippet !== "string" ||
              a.snippet.length > 1200
            )
              throw Error("片段尚未通过脱敏审核");
            const out = path.join(folder, "snippet-" + done.length + ".png");
            fs.writeFileSync(
              out,
              await render.surface(
                render.excerpt,
                { snippet: a.snippet, url: a.source },
                true,
              ),
            );
            await record(out, { ...a, method: "已审核片段 · 本地截图" });
            continue;
          }
          const f = safe(a.key);
          if (s.hash(f) !== a.key.slice(0, 64)) throw Error("原始证据校验失败");
          if (video(a.key) && a.duration) {
            const out = path.join(folder, "clip-" + done.length + ".mp4");
            await render.trim(f, out, a.start, a.duration);
            await record(out, {
              ...a,
              name: path.parse(a.name).name + ".mp4",
              method:
                "本地裁切 " + a.start + "–" + (a.start + a.duration) + " 秒",
            });
          } else await record(f, a);
        } catch (e) {
          failures.push(
            (a.name || "素材") +
              " · " +
              (e.code === "ENOENT" ? "原始文件缺失" : e.message),
          );
        }
      }
      if (work.partial) failures.push("仍有未匹配的素材");
    } else {
      if (p.omitPlans?.includes(outputId({})))
        throw Error("已移除，未自动恢复");
      const file = path.join(folder, work.web ? "原文截图.png" : "数据图.png");
      const output = work.web
        ? await render.website(r.hint, r.url)
        : {
            image: await render.chart({ ...work.chart, layout }),
            source: work.chart.source + " · " + work.chart.date,
          };
      fs.writeFileSync(file, output.image);
      await record(file, {
        source: output.source,
        method: work.web ? "公开原文 · 阅读模式截图" : "核实数据 · 本地制图",
      });
    }
    return { done, failures };
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}
function start(notify) {
  let stopped = false,
    busy = false,
    queued = false,
    timer,
    retry,
    epoch = 0,
    lastError = "";
  let requested,
    result,
    seq = 0;
  const task = (id) => s.setting("task:" + id);
  const visible = (p) => !p.deleted && p.status !== "已发布" && !p.noMedia;
  function info() {
    return {
      ...assistant.config(),
      ...assistant.quota(),
      busy,
      manualBusy: !!requested,
      result,
      lastError,
      tasks: Object.fromEntries(
        s
          .all()
          .map((p) => [p.id, p.noMedia ? { status: "已禁用" } : task(p.id)]),
      ),
    };
  }
  function enqueue(ms = 850) {
    if (stopped || !assistant.config().enabled) return;
    clearTimeout(timer);
    timer = setTimeout(run, ms);
  }
  async function run() {
    if (stopped || !assistant.config().enabled) return;
    if (busy) {
      queued = true;
      return;
    }
    busy = true;
    lastError = "";
    const runId = epoch,
      manual = requested;
    let count = 0;
    const live = () =>
      !stopped && epoch === runId && assistant.config().enabled;
    try {
      const c = catalog(),
        batch = [];
      for (const p of s.all()) {
        if (!visible(p)) continue;
        const r = request(p),
          work = plan(p, r, c),
          hash = signature(p, r, work),
          prev = task(p.id);
        const redo = manual?.op === "redo" && manual.id === p.id;
        if (
          !redo &&
          prev?.hash === hash &&
          prev.status !== "处理中" &&
          !(prev.next && prev.next <= Date.now())
        )
          continue;
        const attempts = prev?.hash === hash && !redo ? prev.attempts || 0 : 0;
        const job = { p, r, work, hash, attempts };
        batch.push(job);
        s.setting("task:" + p.id, { hash, status: "处理中", attempts });
      }
      count = batch.length;
      if (!count) return;
      notify();
      const ask = [];
      for (const j of batch.filter(
        (x) => x.work.ambiguous && assistant.config().advisor,
      )) {
        j.cacheKey = "layout:" + digest([j.p.id, j.r.hint, j.work.chart]);
        const layout = s.setting(j.cacheKey);
        if (layout === "review") {
          j.block = "已提交过分析，待人工复核";
          continue;
        }
        if (layout === "bars" || layout === "table") {
          j.layout = layout;
          continue;
        }
        if (ask.length < 20) ask.push(j);
        else j.block = "本批分析已到上限，待人工复核";
      }
      if (ask.length && assistant.config().advisor) {
        try {
          for (const j of ask) s.setting(j.cacheKey, "review");
          const layouts = await assistant.advise(
            ask.map((x) => ({
              hint: x.r.hint,
              rows: x.work.chart.rows.length,
            })),
          );
          ask.forEach((x, i) => {
            x.layout = layouts[i];
            if (x.layout) s.setting(x.cacheKey, x.layout);
            if (!x.layout || x.layout === "review")
              x.block = "排版建议不明确，待复核";
          });
        } catch (e) {
          for (const x of ask) x.block = e.message;
        }
      }
      for (const j of batch) {
        if (!live()) break;
        const { p, r, work, hash } = j;
        const valid = () =>
          live() &&
          s.get(p.id)?.rev === p.rev &&
          request(p).version === r.version;
        if (!valid()) {
          queued = true;
          continue;
        }
        const state = {
          hash,
          status: work.status || "已就绪",
          why: work.why || "",
          sources: [],
          attempts: j.attempts,
        };
        try {
          if (j.block) {
            state.status = "待复核";
            state.why = j.block;
          } else if (!work.status) {
            const { done, failures } = await produce(
              p,
              r,
              work,
              j.layout,
              valid,
            );
            if (!valid()) {
              queued = true;
              continue;
            }
            const keys = p.attachments.map((a) => a.key),
              matches = done.filter((a) => keys.includes(a.key));
            const order = matches.map((a) => keys.indexOf(a.key));
            if (order.some((n, i) => i > 0 && order[i - 1] > n))
              failures.push("已保留手动排序，请复核顺序");
            state.sources = done.map(({ key, source, method }) => ({
              key,
              source,
              method,
            }));
            for (const [index, a] of done.entries()) {
              if (
                p.attachments.some(
                  (b) => b.key === a.key || (a.planId && b.planId === a.planId),
                )
              )
                continue;
              const next = done
                .slice(index + 1)
                .find((b) => keys.includes(b.key));
              const i = next
                ? p.attachments.findIndex((b) => b.key === next.key)
                : p.attachments.length;
              p.attachments.splice(i, 0, a);
            }
            if (failures.length) {
              state.status = p.attachments.length ? "部分就绪" : "待补充";
              state.why = failures.join(" · ");
            }
            if (keys.length !== p.attachments.length) {
              p.need = failures.length ? "素材待补充" : "素材已准备";
              s.save([p]);
            }
            state.hash = signature(p, r, work);
          }
        } catch (e) {
          if (!valid()) {
            queued = true;
            continue;
          }
          state.why = e.message.slice(0, 200);
          state.status = "待补充";
          if (
            [
              "ETIMEOUT",
              "ETIMEDOUT",
              "ECONNRESET",
              "EAI_AGAIN",
              "ABORT_ERR",
              "EBUSY",
            ].includes(e.code) &&
            j.attempts < 2
          ) {
            state.status = "等待重试";
            state.attempts++;
            state.next = Date.now() + state.attempts * 30000;
          }
        }
        if (live()) s.setting("task:" + p.id, state);
      }
    } catch (e) {
      lastError = e.message.slice(0, 200);
    } finally {
      busy = false;
      if (manual && manual === requested && live()) {
        requested = undefined;
        let message;
        if (lastError) message = "素材处理失败：" + lastError;
        else if (manual.op === "scan")
          message = count
            ? "扫描完成，发现 " + count + " 条待处理任务"
            : "扫描完成，没有新增或变化的素材任务";
        else {
          const row = s.get(manual.id);
          const state = task(manual.id);
          if (!row || !visible(row)) message = "此帖已不再参与配图";
          else if (!state || state.status === "处理中")
            message = "帖子已更改，将重新检查素材";
          else
            message =
              "重做结果：" +
              state.status +
              (state.why ? " · " + state.why : "");
        }
        result = { seq: ++seq, message };
      }
      if (!stopped) {
        notify();
        clearTimeout(retry);
        const next = Math.min(
          ...s
            .all()
            .filter(visible)
            .map((p) => task(p.id)?.next || Infinity),
        );
        if (Number.isFinite(next))
          retry = setTimeout(
            () => enqueue(1),
            Math.max(500, next - Date.now()),
          );
        if (queued) {
          queued = false;
          enqueue();
        }
      }
    }
  }
  const loop = setInterval(() => enqueue(1), 300000);
  enqueue(300);
  return {
    info,
    enqueue,
    run,
    action({ op, id, value }) {
      if (op === "pause" || op === "resume") {
        epoch++;
        requested = undefined;
        s.setting("autoMedia", op === "resume");
        clearTimeout(timer);
      } else if (op === "advisor") s.setting("advisor", value === true);
      else if (
        op === "limit" &&
        Number.isInteger(value) &&
        value >= 0 &&
        value <= 5
      )
        s.setting("adviceLimit", value);
      else if (op === "scan" || op === "redo") {
        if (!assistant.config().enabled) throw Error("请先恢复自动配图");
        if (requested) throw Error("上一次素材请求仍在处理中");
        if (op === "redo" && (!s.get(id) || !visible(s.get(id))))
          throw Error("此帖不可重做");
        requested = { op, id };
      } else throw Error("无效的素材操作");
      if (["scan", "redo", "resume"].includes(op)) enqueue(1);
      notify();
      return info();
    },
    reset() {
      epoch++;
      requested = result = undefined;
      enqueue(1);
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(retry);
      clearInterval(loop);
    },
  };
}
module.exports = { start, plan, catalog, safe, digest };
