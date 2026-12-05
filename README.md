# Lexilume（词律）

一个可自行部署的单词学习网站：按记忆曲线调度复习，学习流程对标百词斩。纯静态、零构建、零依赖（前端无 npm、无框架、无后端），数据存在浏览器本地，用 GitHub 仓库里的一个 JSON 做跨设备同步。

- 线上：https://starryeeeeee.github.io/Lexilume/
- 仓库：`Starryeeeeee/Lexilume`（Pages 从 `main` 根目录发布）
- 本地目录：`C:\Users\Win10\Desktop\lexilume`

## 快速上手

```bash
# 本地预览（不要直接双击 file://，登录门与同步需要 http）
python -m http.server 8000     # 然后开 http://localhost:8000

# 改完必跑：核心逻辑自检（79 项，纯 Node，不需要浏览器）
node tools/selftest.js

# 每日时文词生成器的单元测试（81 项）
python -m unittest discover -s scripts/tests -t .
```

部署：改完推 `main` 即可，GitHub Pages 约一分钟自动发布。若改动了 `app.js`、`store.js`、`style.css` 或任何被 SW 缓存的资源，**必须把 `sw.js` 里的 `CACHE` 版本号 +1**，否则用户拿到的还是旧代码（这条踩过两次）。改了 `sw.js` 必然等于改缓存清单里的文件，所以它本身就是最后一步的版本闸门。

## 功能现状（2026-11-28）

| 模块 | 说明 |
|---|---|
| 调度 | 简化 FSRS：每词维护难度 D、稳定度 S，`R = 1/(1 + t/9S)`；目标保留率 90% 时下次复习 = `上次 + S 天`；答错缩水不清零。双通道：认词 `r` / 产出 `p`，按 `weakestChannel` 挑更弱的出题 |
| 学习流程 | 复习到期词 → 新学（看一张卡 → 立刻测该词的看词选义）→ 拼写环节（**复习过的词与新学的词都进队列**，可跳过；拼错就地重拼、纠正后重排确认） |
| 题型 | 看词选义、看义选词（设置里可切换）；拼写在拼写环节；听音辨义、语境填词已留接口未启用 |
| 练习模式 | 首页入口，抽 10 个已学词；范围（全部/错词/风险词）与题型各一档；错题排队尾直到答对；**不动调度**，计入练习量与连续天数 |
| 考前冲刺 | 首页入口，范围未来 7/14/30 天到期或全部已学，按到期紧迫排序，一轮上限 60；**答对不动调度**（避免虚抬间隔），**答错写遗忘记录**；可斩词 |
| 斩词 | 学习卡、复习、练习、拼写、冲刺都能斩；调度/预测/练习池全部跳过；统计页可恢复。**例外：「我的积累」里按钮是「删除」，点了直接从词书移除**（内置词也记得住，刷新不复活） |
| 激励 | 首页今日完成度圆环（已学 ÷ 今日计划）；连胜保护（完成当日目标得一枚，上限 2，漏卡自动补并提示） |
| 统计 | 累计（新学/复习/练习/天数/用时）、掌握分布、30 天复习负载、24 周热力图、遗忘风险、错词本、已斩；可导出 Markdown 报告 |
| 其他 | 断点续学（会话快照）、登录门（Fine-grained token）、跨设备同步、备份导出/恢复、自建词书、CSV 导入、PWA 离线 |
| 每日时文词 | GitHub Actions 定时抓 China Daily → Agnes 选词 → 校验后写 `data/daily/*.json`，网站自动并入《时文积累》词书（按词去重，不再一天一本） |
| 查词 | Agnes 讲解：首轮出结构化词条（音标/词性/释义/例句/翻译/记忆提示），之后可**连续追问**（带最近 8 条上下文）；首轮可一键收藏到「我的积累」。密钥只在本机临时保存，退出登录即清除 |

## 架构

```
src/srs.js    调度内核：纯函数，无 DOM、无存储依赖（最容易写测试的一层）
src/store.js  localStorage 封装 + 日志 + 连胜保护 + 备份恢复 + 自建词书 + 查词收藏/删除名单
src/quiz.js   题型生成与通道映射（build / chooseType / speak）
src/sync.js   GitHub Contents API 读写 + 合并 + 无变化跳过
src/app.js    视图与会话状态机（3700+ 行，所有 UI 与流程都在这里，含查词对话与时文词导入）
data/         词库（books.js 手工三本 / books-generated.js 三本大书，勿手改）
scripts/      每日时文词生成器（Python 标准库，无依赖）
```

数据全部在 `localStorage`，键前缀 `wl.`：

| 键 | 内容 |
|---|---|
| `wl.progress.v1.<bookId>` | 每个词的学习状态（调度 + 斩词标记） |
| `wl.log.v1` | 每日打卡日志（新学/复习/练习/用时） |
| `wl.config.v1` | 当前词书、配额、题型、**查词密钥 `lookupKey`**（+ `cfgStamp` 配置改动时刻，供跨设备合并） |
| `wl.sync.v1` | 同步配置（token/owner/repo） |
| `wl.session.v1` | 未完成会话快照（断点续学） |
| `wl.books.v1` | 用户自建词书（含《时文积累》这本 `id='daily'`） |
| `wl.daily.v1` | 已导入的时文词文件名（防重复导入） |
| `wl.lookup.v1` | 查词收藏的词条（启动时并入「我的积累」） |
| `wl.mineDel.v1` | 「我的积累」里被删掉的词（内置词靠它才不会刷新复活） |

`progress.json` 跨设备同步的内容：词进度（每个词的状态）、打卡日志、**学习配置**（词书、每日配额、复习上限、题型等，2026-12-05 起）。词书定义（自建词书清单）、查词收藏、删除名单仍只在本机；**查词密钥 `lookupKey` 永不进同步文件**（四个出口之一，见下方约定）。

### 会话状态机（改流程前必读）

`S.session.phase` 的取值与流转：

```
review ──队列空──▶ learn（有 new）──▶ quiz ──▶ spellask ──▶ spell ──▶ done
   │                    └──无 new──▶ spellask ──▶ done
   └── 模式 'new' 时跳过 review
practice（首页进入）──▶ done
sprint（首页进入）──▶ done
```

- `cur.from` 决定题型与记账：`review` / `new` / `practice` / `sprint` / `spell`
- 每个 phase 结束走 `queueDrained()` 分流，不要把跳转写死在题目里
- 会话快照 `render()` 时写入，`boot()` 时检测并询问「继续本轮 / 重新开始」

### 加一个功能，按这个顺序改（下个 agent 从这里起步）

1. **先定逻辑放哪**：能脱离 DOM 的（调度、合并、解析、去重）写成纯函数，并在 `tools/selftest.js` 补用例；要碰 localStorage 的，在 `src/store.js` 加 `K.xxx` 键 + `getX/saveX`，再挂到 `WL.store` 导出表上。
2. **新页面**：在 `src/app.js` 写 `viewXxx()`，然后在两处登记——`render()` 的 `if/else` 路由、`topbar()` 里 `defs` 的标签数组（当前顺序：学习 / 查词 / 词表 / 统计 / 设置）。
3. **要持久化的数据，必须同时补三处**：① 新增 `wl.xxx` 键；② `exportAll()` / `importAll()`（不补就会在换设备时丢）；③ 如果是敏感值（密钥），导出时显式剔除。
4. **要联网**：只有两个入口，别另写 `fetch`——GitHub 用 `ghApi()`，模型用 `agnesChat()`（都在 `app.js` 内，自带错误分支）。
5. **要改「斩」的行为**：斩有两条分支，`markCut()`（普通书，打标记）与 `cutMineWord()`（我的积累，真删+记名单）。加新书种时想清楚走哪条。
6. **收尾**：`node tools/selftest.js` 全过 → `sw.js` 的 `CACHE` +1 → 推送后到线上 `grep` 一次确认新代码真的上去了。

### 三种「不计调度」的规则（最容易搞错）

| 场景 | 调度状态 | 日志 |
|---|---|---|
| 正常学习/复习 | 全量写入（`srs.review`） | `ok`/`bad`/`nw`/`rv`/`ms` |
| 练习 practice | **完全不写** | 只计 `pr`（练习题次） |
| 冲刺 sprint | 答对**不写**，答错**只写遗忘** | 只计 `pr` |

## 改代码前的硬约定

1. **跑自检**：`node tools/selftest.js`，79 项全过再谈改完。改调度/合并/连胜保护/词书增删必须补用例（store 层有独立 localStorage 桩的测试；`WL.daily`、`WL.lookup` 两处纯逻辑可直接调用）。
2. **bump 缓存**：任何前端资源改动都要 `sw.js` 的 `CACHE +1`，并在推送后用线上地址 grep 验证。
   - **为什么光 bump 还不够**：`sw.js` 的 fetch 是 **cache-first**——命中缓存就直接 `return hit`，新版本只在后台静默写入。所以**客户端第一次打开必定还是旧代码**，第二次才生效。bump 只保证"缓存会被换掉"，不保证"当次就换"。
   - **`index.html` 已加更新提示**：发现新 SW 时右下角弹「有新版本，点此刷新」，点击会 `postMessage({type:'SKIP_WAITING'})` 再 `reload()`。判据是 `navigator.serviceWorker.controller` 非空（首次安装没有旧版本，不提示）。
   - **用户报「某个功能在别的机器上没有」时，先问是不是没刷新**，再看代码——2026-12-03 查词卡"消失"就是这么来的：设置页代码一直在，机器上是旧 `app.js`。
3. **日志字段是白名单**：`sync.js` 的 `mergeLog()` 逐字段列出，往日志加新字段（如 `pr`、`fzg`/`fz`）必须同步补进去，否则同步一次就被清掉。
4. **提交只 add 明确文件**：这个目录可能同时有别的会话在工作（`scripts/`、`data/daily/`、共享的 `app.js`），禁止 `git add -A`；提交后 `git show --stat HEAD` 核对；push 前 `git pull --rebase --autostash`（远端持续有进度同步提交）。
5. **UI 规范**：新拟态（底色 `#E0E5EC`，凸起/内凹阴影），主色正蓝 `#2F6ED4`，禁渐变、禁彩色光晕、禁装饰性分隔符与教学式提示；纵向 flex 卡片里的独立控件必须显式 `align-self: center`（踩过）。
6. **一次只改一件事**：题型、间隔算法、每日配额不要同时动，否则无法判断效果来源。

## 常见坑（完整清单见 `HANDOVER.md` 第六节）

- `#app` 容器必须带 `.app` 类，否则布局全坏
- 预览窗口（iframe 沙箱）的 localStorage 是一次性的，测持久化要双击 `index.html` 或用 http 服务
- `build('spell')` 没有选项，若沿用「选项数 < 2 就回退」的检查会被静默吞掉
- 词卡按钮里多写一次 `s.li++` 会错位（`advanceFromCard` 自己按 li 取词）
- **内置词书的词删了会复活**：`data/books.js` 每次启动重建，删词必须写进 `wl.mineDel.v1`，合并时过滤
- **模型输出不能直接塞 innerHTML**：追问回答先 `esc()` 转义，再只放开 `**加粗**`（`lkRich()`）
- **查词密钥有四个出口要堵**：代码、仓库、同步、备份导出——`exportAll()` 里已 `delete cfg.lookupKey`
- Edge 无头截图在本机已失效（退出码 0 但不产出文件），视觉验收靠用户，逻辑验收靠 selftest
- **「新功能在某台机器上不见了」先怀疑缓存，再怀疑代码**：`sw.js` 是 cache-first，旧 `app.js` 会一直被返回。2026-12-03 案例——学校端设置页**没有**「查词」卡，代码里却一直有（`viewSettings()` 无条件渲染）。根因是那台机器缓存停留在旧版，不是漏推送。排查顺序：① 线上 `grep` 该功能的关键字 → ② 有就是缓存问题，Ctrl+F5 硬刷新 → ③ 仍不行才看代码
- **Edge 无头验证 SW 有硬限制**：本机无头模式下 `navigator.serviceWorker.controller` 始终为 NULL、`updatefound` 不触发，**跑不通「点提示→SKIP_WAITING→刷新生效」的完整链路**。无头只能验「首次加载不误弹提示」「锁屏/页面正常渲染」，SW 接管行为必须真浏览器验收

## 文档地图

- `README.md`（本文）——现状、上手、约定、加功能的改动路径
- `HANDOVER.md`——设计决策的来龙去脉、完整踩坑清单（**改调度或流程前先读**；第八节是自动化产线，第九节是查词与我的积累）
- `改进方向.md`——滚动待办，做完即删，不当存档
- `AGNES.md`——每日时文词的数据契约与安全约束

## 使用与部署

### 直接打开（U 盘 / 离线）

把整个目录拷走，双击 `index.html`。不装任何东西、不联网也能学，数据存在本机浏览器。

### 部署成网站

```bash
git remote add origin ssh://git@ssh.github.com:443/<用户名>/Lexilume.git
git push -u origin main
```

仓库 Settings → Pages → Source 选 `Deploy from a branch`，`main` + `/ (root)`。

### 登录与同步

打开网站先粘贴 Fine-grained token（Repository access 只选本仓库，Permissions 只给 **Contents: Read and write**）。这个令牌同时是登录凭证与同步凭证。

同步规则：每个词取「最后一次复习时间更晚」的那份；日志按天取各字段较大值；**学习配置按 `cfgStamp`「谁更晚改过谁生效」**（两台设备都改过则后改的赢，改完下一次同步即传播到另一台）；内容无变化不提交。已知边界：本机「清空进度」不会传播到远端（合并只有并集）；两台机器同一天各学 20 词，日志记 20 而不是 40；**查词密钥永远不参与同步**（出口之一，见上方约定）。

仓库若为公开，`progress.json` 可被读取；介意就把数据文件指向私有仓库（设置里可改仓库名）。

### 导入词表

每行一个词，逗号或 Tab 分隔：`word, 音标, 词性, 释义, 例句, 例句翻译`，除 word 外都可留空。

### 备份

「设置 → 导出备份」存 JSON：包含进度、日志、配置、自建词书、查词收藏与删除名单，**不含查词密钥**。换设备、清缓存前先导出。

### 查词密钥

「设置 → 查词」粘贴 Agnes Key（`sk-` 开头，`api.agnes-ai.cn` 获取）。只存本机 `wl.config.v1`，不随同步上传、不进备份、退出登录即清除；浏览器里存的是明文，别在公共电脑上长期留着。
