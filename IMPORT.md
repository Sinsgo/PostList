# PostList 批量导入

在项目根目录运行以下命令。先预览，核对数据库目录、排期、附件和冲突后，再执行写入。

```sh
npm run posts:import -- private/batch.json
npm run posts:import -- private/batch.json --apply
npm run posts:import -- private/batch.json
```

导入文件使用 UTF-8 JSON。顶层提供 schema（postlist.v1）、date（YYYY-MM-DD）和 posts 数组。每条新增记录提供稳定的 id 和非空 body。可选字段包括 title、category、series、tags、priority、status、notes、mediaHint、videoHint、sourceUrl 和 sourceDate。

scheduled 使用本地时间 YYYY-MM-DDTHH:mm。scheduledAt 可用带时区的 ISO 8601 时间。files 为相对导入文件或绝对路径的数组，传入会替换整组附件，省略则保留。请只导入可信文件。导入前先备份本地数据。

自动收件目录使用 postlist-*.json，日包的日期需与文件名一致。自动收件忽略外部文件路径，保留已有 ID。可信素材索引和配图资源保存在本机，不随仓库提供。
