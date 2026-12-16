// The optional classifier can request review or suggest a layout, never choose arbitrary files.
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const exec = require("node:util").promisify(
  require("node:child_process").execFile,
);
const s = require("./store.cjs");
const config = () => ({
  enabled: s.setting("autoMedia") !== false,
  advisor: s.setting("advisor") === true,
  limit: s.setting("adviceLimit") ?? 5,
});
function quota() {
  const date = new Date().toLocaleDateString("sv-SE");
  const { day, used } = s.setting("adviceQuota") || {};
  return { day: date, used: day === date ? used : 0 };
}
const words = [
  "趋势",
  "柱状图",
  "对比",
  "变化",
  "占比",
  "时间",
  "分布",
  "数量",
  "金额",
  "耗时",
  "速度",
  "检查",
  "分组",
  "回归",
  "结构",
  "比例",
  "表格",
  "图表",
  "数据",
  "配图",
];
function tokens(hint) {
  return words.filter((w) => hint.includes(w));
}
async function advise(requests) {
  const { limit, advisor } = config(),
    q = quota();
  if (!requests.length || !advisor) return [];
  if (q.used >= limit) throw Error("今日会员分析已到上限，等待人工复核");
  const bin = [
    "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex",
    "/opt/homebrew/bin/codex",
    "/usr/local/bin/codex",
  ].find((f) => fs.existsSync(f));
  if (!bin) throw Error("没有可用的 Codex CLI");
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "postlist-advice-"));
  const env = {
    HOME: os.homedir(),
    PATH: "/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin",
    TMPDIR: os.tmpdir(),
  };
  const run = (args, timeout = 6000) =>
    exec(bin, args, { env, cwd, timeout, maxBuffer: 100000 });
  try {
    const help = (await run(["exec", "--help"])).stdout;
    const features = (await run(["features", "list"])).stdout;
    const login = await run(["login", "status"]);
    const disable = [
      "shell_tool",
      "unified_exec",
      "plugins",
      "apps",
      "hooks",
      "multi_agent_v2",
    ];
    if (
      !/Logged in using ChatGPT/.test(login.stdout + login.stderr) ||
      ![
        "--ignore-user-config",
        "--ignore-rules",
        "--ephemeral",
        "--output-schema",
        "--sandbox",
      ].every((k) => help.includes(k)) ||
      !disable.every((k) =>
        features.split("\n").some((line) => line.startsWith(k + " ")),
      )
    )
      throw Error("CLI 安全选项或会员登录不可用");
    const schema = {
      type: "object",
      additionalProperties: false,
      required: ["layout"],
      properties: {
        layout: {
          type: "array",
          items: { type: "string", enum: ["bars", "table", "review"] },
        },
      },
    };
    fs.writeFileSync(path.join(cwd, "schema.json"), JSON.stringify(schema));
    const input = requests.map(({ hint, rows }) => ({
      terms: tokens(hint),
      columns: rows,
    }));
    const prompt =
      "按顺序为匿名数据图选择 bars（数量比较）、table（精确值）或 review（不明确）。仅返回布局数组。不得使用工具。输入 " +
      JSON.stringify(input);
    if (!config().advisor || !config().enabled) return [];
    s.setting("adviceQuota", { ...q, used: q.used + 1 });
    await run(
      [
        "exec",
        "--ignore-user-config",
        "--ignore-rules",
        "--ephemeral",
        "--skip-git-repo-check",
        "--sandbox",
        "read-only",
        "-c",
        'web_search="disabled"',
        ...disable.flatMap((k) => ["--disable", k]),
        "--output-schema",
        "schema.json",
        "-o",
        "answer.json",
        prompt,
      ],
      90000,
    );
    const result = JSON.parse(
      fs.readFileSync(path.join(cwd, "answer.json"), "utf8"),
    );
    if (
      !Array.isArray(result.layout) ||
      Object.keys(result).length !== 1 ||
      result.layout.length !== input.length ||
      !result.layout.every((x) =>
        schema.properties.layout.items.enum.includes(x),
      )
    )
      throw Error("格式无效");
    return result.layout;
  } catch (e) {
    throw Error(
      /quota|limit|usage/i.test(e.message)
        ? "会员额度不足或不可用，待人工复核"
        : "会员分析不可用或结果未通过校验，待人工复核",
    );
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}
module.exports = { config, quota, advise, tokens };
