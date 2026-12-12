# Tokens 个人统计（个人版）

这是 missuo/tokens 的个人版 fork：不做排行榜、不上传数据，只统计自己的 AI token 用量。UI 与原项目保持一致（导航、配色、卡片、贡献图、统计面板均沿用原设计），只增加多格式导入。原项目网页的本地查看器（`web/src/app/local`）也已接入同样的导入：`web/src/lib/personal-import.ts` + DataInput 的「导入文件」按钮与拖拽，界面组件不变。

## 网页版（推荐）

打开 `index.html`（或 GitHub Pages），把文件拖进去即可。支持一次导入多个文件并自动合并：

- JSON（数组、daily/data/records 等嵌套、modelBreakdowns）
- JSONL / NDJSON（每行一个 JSON，含 usage 嵌套）
- CSV / TSV（中英文表头都认）
- XML、XLSX、ZIP（包内文件递归导入）、GZ
- TXT / LOG（`日期 client=codex model=... input_tokens=...` 形式）

字段自动匹配：日期、客户端、模型、输入/输出/缓存读/缓存写/推理 tokens、费用。
导入后进入与原版一致的用户面板：头像/用户名/加入与更新时间、嵌入/分享/GitHub、Token/花费/活跃天数/提交次数、Token 构成条、今天/昨天卡片、全部时间/本月/本周切换，以及贡献、用量、Token 构成、习惯、模型、客户端各区块；另有明细表与 CSV/JSON 导出。原项目网页本地查看器导入后同样渲染原版 ProfileView 用户面板。
数据只存在浏览器本地存储，不联网。

## CLI 版

```bash
tokens import usage.json usage.csv more.jsonl            # 自动识别格式、多文件合并，输出 tokens JSON
tokens import usage.csv --format csv --output out.json
tokens import usage.json --output out.csv                # 输出 .csv 即导出 CSV
tokens import export.json --format clawdboard            # 原有格式仍支持
tokens import cc.json --format ccusage
```

导入只在本地归一化，不会上传到排行榜。
