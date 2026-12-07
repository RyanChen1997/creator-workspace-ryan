# 自媒体工作区 · 格式 v1

这里放作品，不放软件源码或账号凭证。每个作品使用 `作品/<作品文件夹>/`；工作台会自动读取已保存的作品清单、脚本、文案、文章和封面改动，也可点「刷新」立即重读。不要更改 `.workbench/workspace.json`。迁移前备份，不移动原件或覆盖同名作品。

## 作品文件

`作品.yaml` 示例（投稿 ID 请使用引号包裹的真实字符串；没有关联时使用空列表）：

```yaml
名称: 我怎样整理封面
创建日期: '2026-06-08'
平台投稿: []
# 确有发布记录时：
# 平台投稿:
#   - 平台: bilibili
#     投稿ID: '实际BV号'
# 可选：仅在确知没有发布时填写；不是默认值。
确认未发布: []
```

创建日期是选题创建日（YYYY-MM-DD），不是迁移、文件修改或投稿日期。缺失时不猜。`平台 + 投稿ID` 仅能归属一份作品；唯一关联来源是 `作品.yaml`，不要在数据库里另建映射表。没有关联或链接冲突，都不能当作已发布或确认未发布。

- `口播脚本.md`：作品根目录的脚本。`素材/`：本期原始素材，平放，不在工作台逐项展示。
- `成片/正片.mp4`、`成片/字幕.srt`：多平台共用成片；`文章/公众号正文.md`：本期公众号文章。
- 脚本不要求标题；公众号正文可使用 YAML front matter 的 `title`（也兼容 `标题`），或用文件开头的 `# 一级标题`。工作台将文章标题与正文分开编辑，新文稿默认保存 `title`。图片使用相对于当前 Markdown 文件的路径，例如文章中的 `![示例](配图/示例.png)` 或脚本中的 `![示例](封面/3x4.png)`；本地图片必须位于这件作品目录内。
- `封面/`：按 3x4、4x3、16x9、2.15x1 命名的封面；支持 PNG、JPEG、WebP，单张预览上限 8 MiB。
- `平台文案/<平台文件名>.md`：YAML front matter 写 `标题`、`标签`（列表）、`封面`（如 `../封面/3x4.png`），下方正文是简介。文案文件名（不含扩展名）与平台标识依次为：B站/bilibili、小红书/xiaohongshu、抖音/douyin、视频号/weixin_channels、公众号/weixin_mp、X/x、YouTube/youtube。
- 不需要的源文件可以不存在；扫描不追踪符号链接。不要用本地文案伪造线上记录。

## 平台数据库（只读查询）

SQLite 在 `.workbench/platform.sqlite`，`PRAGMA user_version` 为 1。工作台的采集层负责线上数据，AI 整理旧资料时只读查询，不改快照。配对 Chrome 扩展后可手动同步七个平台，也可对已开启的平台一键同步或按 1/6/12/24 小时间隔自动同步。用 `posts.post_id` 的完整值关联作品：例如公众号为 `账号:消息ID:篇序号`，视频号保留后台的十进制字符串或完整 `export/…` 作品标识，YouTube 为视频 ID。不要用标题推算投稿 ID。采集不会改动脚本或文案。工作台打开、刷新或同步后，同平台标题对标题、正文对正文（X 只比正文），先去除正文中的网址。可比的字段都须达到 80%（相邻双字符 Dice）；只有一项可比时才单独使用。归一化后不足 8 字符的标题只接受去首尾空白后原文一致，不足 16 字符的正文不作证据。双项达标优先于单项，最高档并列则跳过。仅在作品与投稿互为最高档唯一候选、ID 无其他归属、该平台尚未关联且未声明「确认未发布」时，追加真实投稿 ID 到 `作品.yaml`。

| 表 | 列与含义 |
|---|---|
| follower_snapshots | platform、account_id、day（YYYY-MM-DD）、captured_at（UTC ISO 时间）、followers；每账号每天一条，日期使用一致的工作区统计口径。|
| posts | platform、post_id、account_id、title、description、published_at、url、cover_file（.workbench/covers/ 下文件名）。复合主键为平台和投稿 ID；未关联的投稿也独立存在。|
| post_snapshots | platform、post_id、captured_at、metrics_json；指标 JSON 是平台原生的名称到值，如 `{"播放":18462,"点赞":0,"封面点击率":"6.8%"}`，无数据不要造零。|
| sync_state | platform、account_id、attempted_at、succeeded_at、error。|

例如：`SELECT platform, post_id, title, published_at FROM posts ORDER BY published_at DESC;` 对照本地标题和历史链接后，将确认的 ID 写入对应作品 YAML。不要按模糊标题静默关联。
