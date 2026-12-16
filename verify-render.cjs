// Run via electron verify-render.cjs. Only offline HTML is passed to the renderer.
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
const { app, nativeImage } = require("electron");
process.env.POSTLIST_HOME = fs.mkdtempSync(
  path.join(os.tmpdir(), "postlist-render-qa-"),
);
app.setPath("userData", process.env.POSTLIST_HOME);
app.on("window-all-closed", () => {});
const r = require("./render-media.cjs");
app
  .whenReady()
  .then(async () => {
    const keeper = new (require("electron").BrowserWindow)({ show: false });
    console.log("isolated renderer ready");
    const url = "https://openai.com/index/example/";
    assert.equal(r.sourceURL(url).href, url);
    for (const bad of [
      "http://openai.com/index/a",
      "https://127.0.0.1/",
      "https://openai.com@localhost/",
      "https://[::1]/",
      "https://openai.com/index/a?key=bad",
      "file:///etc/passwd",
      "https://openai.com/index/../../download",
    ])
      assert.throws(() => r.sourceURL(bad));
    for (const ip of [
      "0.0.0.0",
      "127.0.0.1",
      "10.2.3.4",
      "100.64.0.1",
      "169.254.1.7",
      "192.168.1.1",
      "172.31.1.1",
      "198.19.0.1",
      "::1",
      "224.1.2.3",
    ])
      assert.equal(r.publicIP(ip), false);
    const phrase = "隔离测试标题";
    const html =
      "<main><h1>" +
      phrase +
      "</h1><p>这是一段用于验证截取原文范围的本地测试内容。</p><script>throw Error('must not execute')</script></main>";
    const shot = await r.surface(r.excerpt, { html, phrase, url }, true);
    console.log("captured", shot.length);
    const img = nativeImage.createFromBuffer(shot);
    assert.ok(!img.isEmpty() && new Set(img.toBitmap()).size > 30);
    fs.writeFileSync(path.join(process.env.POSTLIST_HOME, "reader.png"), shot);
    for (const raw of [
      html.replace(phrase, "缺少标题"),
      html.replace("这是一段", "user@example.org 这是一段"),
      html + "<input type=password>",
    ])
      await assert.rejects(
        r.surface(r.excerpt, { html: raw, phrase, url }, true),
      );
    await assert.rejects(
      r.surface(
        r.excerpt,
        { snippet: "/Users/example/private", url: "example" },
        true,
      ),
    );
    console.log(
      "PASS public HTTPS allowlist, network restrictions, offline article screenshot, missing phrase, private context, login wall",
      process.env.POSTLIST_HOME,
    );
  })
  .then(
    () => app.quit(),
    (e) => {
      console.error(e);
      app.exit(1);
    },
  );
