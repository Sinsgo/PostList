const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const https = require("node:https"),
  dns = require("node:dns").promises;
const { promisify } = require("node:util");
const exec = promisify(require("node:child_process").execFile);
const { pathToFileURL } = require("node:url");
const publishers = new Map([
  ["openai.com", "/index/"],
  ["www.anthropic.com", "/news/"],
  ["anthropic.com", "/news/"],
  ["deepmind.google", "/blog/"],
  ["blog.google", "/"],
  ["huggingface.co", "/blog/"],
  ["blogs.microsoft.com", "/blog/"],
  ["ai.meta.com", "/blog/"],
  ["www.apple.com", "/newsroom/"],
  ["www.microsoft.com", "/en-us/research/blog/"],
]);
function sourceURL(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw Error("请提供公开的 HTTPS 原文");
  }
  const prefix = publishers.get(u.hostname);
  if (
    !prefix ||
    u.protocol !== "https:" ||
    u.port ||
    u.username ||
    u.password ||
    u.search ||
    !u.pathname.startsWith(prefix) ||
    !/^\/[a-zA-Z0-9/_-]+$/.test(u.pathname) ||
    /\/(?:account|users?|login|profile|author|downloads?)\b/i.test(u.pathname)
  )
    throw Error("原文不在已核实的 HTTPS 公开文章范围");
  u.hash = "";
  return u;
}
function publicIP(ip) {
  if (require("node:net").isIP(ip) !== 4) return false;
  const [a, b, c] = ip.split(".").map(Number);
  return !(
    [0, 10, 127].includes(a) ||
    a >= 224 ||
    (a === 100 && b >= 64 && b < 128) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && [0, 88, 168].includes(b)) ||
    (a === 198 && ([18, 19].includes(b) || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113)
  );
}
async function article(url, hops = 0) {
  const u = sourceURL(url);
  const addresses = await dns.lookup(u.hostname, { all: true, family: 4 });
  if (!addresses.length || !addresses.every((a) => publicIP(a.address)))
    throw Error("拒绝非公开地址");
  const address = addresses[0].address;
  const result = await new Promise((resolve, reject) => {
    const req = https.get(
      {
        hostname: address,
        port: 443,
        servername: u.hostname,
        path: u.pathname,
        agent: false,
        headers: {
          Host: u.hostname,
          Accept: "text/html",
          "Accept-Encoding": "identity",
        },
        signal: AbortSignal.timeout(15000),
      },
      (res) => {
        res.on("error", reject);
        if (
          [301, 302, 303, 307, 308].includes(res.statusCode) &&
          res.headers.location
        ) {
          res.destroy();
          resolve({ redirect: res.headers.location });
          return;
        }
        if (
          res.statusCode !== 200 ||
          !/^text\/html\b/i.test(res.headers["content-type"] || "") ||
          res.headers["content-disposition"] ||
          res.headers["content-encoding"]
        ) {
          res.destroy();
          reject(Error("访问受限或不是公开 HTML 页面"));
          return;
        }
        let size = 0,
          parts = [];
        res.on("data", (b) => {
          if ((size += b.length) > 4000000) res.destroy(Error("原文过大"));
          else parts.push(b);
        });
        res.on("end", () =>
          resolve({ html: Buffer.concat(parts).toString("utf8"), url: u.href }),
        );
      },
    );
    req.on("error", reject);
  });
  if (!result.redirect) return result;
  const next = sourceURL(new URL(result.redirect, u));
  if (hops >= 2 || next.hostname !== u.hostname) throw Error("拒绝外部重定向");
  return article(next, hops + 1);
}
// Ephemeral, offline renderer. Only plain data crosses into this document.
async function surface(fn, args, capture = false) {
  const { BrowserWindow, session } = require("electron");
  const ses = session.fromPartition("media-" + crypto.randomUUID(), {
    cache: false,
  });
  ses.setPermissionRequestHandler((_w, _p, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  ses.on("will-download", (e) => e.preventDefault());
  ses.webRequest.onBeforeRequest((details, cb) =>
    cb({ cancel: !details.url.startsWith("data:text/html") }),
  );
  const w = new BrowserWindow({
    show: false,
    width: 1200,
    height: 1500,
    webPreferences: {
      session: ses,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      offscreen: false,
    },
  });
  const wc = w.webContents;
  wc.setWindowOpenHandler(() => ({ action: "deny" }));
  wc.on("will-navigate", (e) => e.preventDefault());
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Error("渲染超时")), 15000);
  });
  try {
    await Promise.race([
      timeout,
      wc.loadURL(
        "data:text/html;charset=utf-8," +
          encodeURIComponent(
            "<!doctype html><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'\"><body>",
          ),
      ),
    ]);
    const result = await Promise.race([
      wc.executeJavaScript(
        "(" + fn.toString() + ")(" + JSON.stringify(args) + ")",
      ),
      timeout,
    ]);
    if (!capture) return result;
    await Promise.race([
      timeout,
      wc.executeJavaScript(
        "new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))",
      ),
    ]);
    const image = await Promise.race([
      timeout,
      wc.capturePage(
        { x: 0, y: 0, width: 1200, height: result },
        { stayHidden: true },
      ),
    ]);
    if (image.isEmpty()) throw Error("原文截图失败");
    return image.toPNG();
  } finally {
    clearTimeout(timer);
    w.destroy();
  }
}
function draw(c) {
  const el = document.createElement("canvas");
  el.width = 2400;
  el.height = 3000;
  const pen = el.getContext("2d");
  pen.scale(2, 2);
  const text = (s, x, y, size, color = "#162537", weight = 500, max = 1000) => {
    pen.fillStyle = color;
    pen.font = weight + " " + size + "px -apple-system, sans-serif";
    if (pen.measureText(s).width > max) throw Error("图表文字过长，需复核排版");
    pen.fillText(s, x, y);
  };
  pen.fillStyle = "#f7f9fc";
  pen.fillRect(0, 0, 1200, 1500);
  text("DATA   /   " + c.date, 90, 116, 29, "#416ed2", 700);
  text(c.title, 90, 243, 58, "#172846", 700);
  text("样本 " + c.sample + "   ·   单位 " + c.unit, 90, 324, 33, "#526079");
  const max = Math.max(...c.rows.map((x) => x[1]));
  c.rows.forEach(([label, v], i) => {
    const y = 456 + i * Math.min(260, 730 / c.rows.length);
    text(label, 90, y, 38, "#172846", 600, 730);
    text(String(v), 870, y, 43, "#172846", 700, 230);
    if (c.layout === "table") {
      pen.fillStyle = "#e2e9f5";
      pen.fillRect(90, y + 32, 1010, 2);
      return;
    }
    pen.fillStyle = "#e2e9f5";
    pen.fillRect(90, y + 32, 1010, 50);
    pen.fillStyle = i === 0 ? "#3c6edb" : "#249689";
    pen.fillRect(90, y + 32, (1010 * v) / max, 50);
  });
  text(c.scope, 90, 1280, 29, "#3a4d66");
  text("来源  " + c.source, 90, 1388, 26, "#526079");
  text(c.date, 90, 1433, 26, "#526079");
  return el.toDataURL("image/png").split(",")[1];
}
function chart(c) {
  if (
    !c ||
    ![c.title, c.date, c.source, c.scope, c.unit].every(
      (x) => typeof x === "string" && x.trim(),
    ) ||
    !require("./store.cjs").date(c.date) ||
    !Number.isSafeInteger(c.sample) ||
    c.sample <= 0 ||
    !Array.isArray(c.rows) ||
    c.rows.length < 2 ||
    c.rows.length > 5 ||
    !c.rows.every(
      (x) =>
        Array.isArray(x) &&
        typeof x[0] === "string" &&
        x[0].trim() &&
        Number.isFinite(x[1]) &&
        x[1] >= 0,
    ) ||
    !c.rows.some((x) => x[1] > 0)
  )
    throw Error("缺少已核实的数据、日期、样本、单位或统计口径");
  return surface(draw, c).then((data) => Buffer.from(data, "base64"));
}
function excerpt({ html, phrase, url, snippet }) {
  const areaStyle = document.body.style;
  areaStyle.cssText =
    "margin:0;padding:64px;background:#fff;color:#15273b;font:34px/1.65 -apple-system,sans-serif;overflow-wrap:anywhere";
  function add(tag, text, style) {
    const el = document.createElement(tag);
    el.style.cssText = style;
    el.textContent = text;
    document.body.appendChild(el);
  }
  if (snippet) {
    add("pre", snippet, "white-space:pre-wrap;font:26px/1.55 Menlo,monospace");
  } else {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const area = doc.querySelector("article") || doc.querySelector("main");
    if (
      !area ||
      doc.querySelector("input[type=password]") ||
      /sign in to continue|subscribe to read|登录后阅读|验证码|access denied/i.test(
        doc.body.textContent.slice(0, 10000),
      )
    )
      throw Error("登录墙或未找到公开正文");
    area
      .querySelectorAll(
        'nav,form,script,style,noscript,iframe,template,svg,footer,aside,[hidden],[aria-hidden=true],button,[style*="display:none"],[style*="display: none"]',
      )
      .forEach((n) => n.remove());
    const nodes = [...area.querySelectorAll("h1,h2,h3,p,li")].filter((n) =>
      n.textContent.trim(),
    );
    const i = nodes.findIndex((n) =>
      n.textContent.trim().replace(/\s+/g, " ").includes(phrase),
    );
    if (i === -1) throw Error("原文中未找到指定标题或短句");
    const selected = nodes.slice(Math.max(0, i - 1), i + 2);
    if (selected.length < 2) throw Error("原文上下文不足");
    for (const n of selected)
      add(
        n.localName,
        n.textContent.trim(),
        "margin:0 0 34px;font-size:" +
          (n.localName.startsWith("h") ? "45px" : "34px"),
      );
  }
  if (
    /[\w.-]+@[\w.-]+|(?:\d[ -]*){9,}|password|phone number|address:|电话|住址|身份证|\/Users\/|api[_ -]?key|个人资料|bearer |credential|private key/i.test(
      document.body.textContent,
    )
  )
    throw Error("上下文可能含个人信息");
  add(
    "footer",
    url,
    "font-size:26px;border-top:2px solid #ccd5df;padding-top:28px;color:#435e75",
  );
  const height = Math.ceil(document.body.getBoundingClientRect().height);
  if (height > 1490 || document.body.scrollWidth > 1200)
    throw Error("原文过长，无法完整保留上下文");
  return height;
}
async function website(hint, url) {
  const phrase = hint.match(/[「“"]([^」”"\n]{4,140})[」”"]/)?.[1];
  if (!phrase) throw Error("请用引号标出原文标题或短句");
  const page = await article(url);
  return {
    image: await surface(excerpt, { ...page, phrase }, true),
    source: page.url,
  };
}
async function trim(file, out, start, duration) {
  if (process.platform !== "darwin" || !fs.existsSync("/usr/bin/avconvert"))
    throw Error("此电脑缺少受支持的本地视频转换器");
  if (
    !Number.isFinite(start) ||
    start < 0 ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    duration > 600
  )
    throw Error("缺少明确的视频起点或时长");
  await exec(
    "/usr/bin/avconvert",
    [
      "--source",
      file,
      "--output",
      out,
      "--preset",
      "PresetHighestQuality",
      "--start",
      String(start),
      "--duration",
      String(duration),
    ],
    { timeout: 120000 },
  ).catch(() => {
    throw Error("无法裁切原片，请检查格式和时长");
  });
}
async function validate(file) {
  if (/\.(mp4|mov|webm|m4v)$/i.test(file)) {
    const { BrowserWindow, session } = require("electron");
    const url = pathToFileURL(fs.realpathSync(file)).href;
    const player = pathToFileURL(path.join(__dirname, "video-check.html")).href;
    const ses = session.fromPartition("preview-" + crypto.randomUUID());
    ses.webRequest.onBeforeRequest((d, cb) =>
      cb({ cancel: d.url !== url && d.url !== player }),
    );
    const w = new BrowserWindow({
      show: false,
      webPreferences: {
        sandbox: true,
        session: ses,
        nodeIntegration: false,
        contextIsolation: true,
        backgroundThrottling: false,
      },
    });
    try {
      await w.loadURL(player);
      const ok = await w.webContents.executeJavaScript(
        'new Promise(resolve=>{const v=document.querySelector("video");if(!v)return resolve(false);v.src=' +
          JSON.stringify(url) +
          ";v.muted=true;v.ontimeupdate=()=>{if(v.currentTime>0&&v.videoWidth>0)resolve(v.duration)};v.play().catch(()=>resolve(false));setTimeout(()=>resolve(false),8000)})",
      );
      if (!ok) throw Error("录像无法播放");
      return ok;
    } finally {
      w.destroy();
    }
  }
  if (require("electron").nativeImage.createFromPath(file).isEmpty())
    throw Error("图片无法解码");
}
module.exports = {
  sourceURL,
  publicIP,
  chart,
  website,
  trim,
  validate,
  surface,
  excerpt,
};
