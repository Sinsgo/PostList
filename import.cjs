const fs = require("node:fs"),
  path = require("node:path");
try {
  const { batch, root } = require("./store.cjs");
  const file = path.resolve(process.argv[2]),
    apply = process.argv.includes("--apply");
  const r = batch(JSON.parse(fs.readFileSync(file, "utf8")), {
    base: path.dirname(file),
    apply,
  });
  console.log(root);
  console.table(
    r.report.map(([id, action, detail, time, changes]) => ({
      ID: id,
      操作: action,
      标题或说明: detail,
      排期: time || "",
      变更: changes || "",
    })),
  );
  if (r.conflicts.length) {
    console.error("存在冲突，整批未写入");
    process.exitCode = 2;
  } else console.log(apply ? "已写入" : "预览，追加 --apply 写入", r.count);
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
