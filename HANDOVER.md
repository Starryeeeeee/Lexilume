# 交接文档

> 写给下一次接手这份工作的人（或未来的自己）。读完这一篇就能继续干活，不用翻对话记录。

## 一、这是什么

**Lexilume**（中文可称"词律"）—— 一个可自行部署的单词学习网站，学习流程对标百词斩，调度算法用的是简化版 FSRS。

- 纯静态、零构建、零依赖：没有 npm、没有框架、没有后端
- 使用者目前只有一人（高二学生，家里和学校各一台电脑，都不会被还原）
- 仓库：Starryeeeeee/Lexilume，站点已上线：`https://starryeeeeee.github.io/Lexilume/`
- 本地项目文件夹：`C:\Users\Win10\Desktop\lexilume`（桌面上的空 `wordbeat` 文件夹是 shell 启动壳，别删，见已踩坑 11）

## 二、当前状态（2026-11-14，第三版）

> **功能清单以 `README.md` 的「功能现状」为准**（2026-12-19 更新，含查词对话、冲刺、连胜保护、累计统计、时文词自动导入等后加功能）。本节保留第三版的状态描述，用于对照当时的范围；新增功能的实现规则见第八节与 README。

**已完成且验证通过：**

| 模块 | 状态 |
|---|---|
| 调度内核 srs.js | 完成。48 项单元自检全过（含合并边界、新学模拟、超期排序） |
| 学习流程 | 复习 → 新学（学一个测一个）→ 拼写（纠正后重排确认，上限 3 轮），浏览器端全流程实测通过 |
| 题型 | 看词选义（基底）+ 看义选词（设置里可开关）；听音辨义 / 语境填词作为出题题型待补充，接口已留好 |
| 练习模式 | 范围（全部 / 错词 / 风险词）与题型分段选择，不计调度但计入每日练习量（pr 日志）与连续天数；支持斩词 |
| 斩词 | 学习卡与练习中都可斩；调度、预测、练习池全部跳过；统计页可恢复 |
| 统计复盘 | 掌握分布 / 30 天复习量预测（含新学模拟）/ 24 周热力图 / 遗忘风险榜 / 错词本 / 已斩列表 / **学习报告导出（Markdown）** |
| 本地存储 | localStorage（`wl.*` 键）；自建词书持久化（`wl.books.v1`），支持重命名与删除 |
| 跨设备同步 | **已上线实测在用**（progress.json 持续有 sync 提交）；无变化跳过提交；有待上传状态与体积预警 |
| 登录门 | fine-grained 令牌即登录（verified 校验），失效自动回锁屏，离线不锁；设置页可退出登录 |
| 每日时文词 | Agnes 生成 data/daily/*.json（契约见 AGNES.md），词表页检查并一键导入为自建词书；导入记录 wl.daily.v1 去重 |
| UI | 新拟态，主色 #2F6ED4 蓝；完成页 Fluent Emoji 3D 插画（assets/emoji，微软 MIT 协议） |

**网络实测（家里电脑）**：`api.github.com` ✅ 通、`<用户名>.github.io` ✅ 通、`github.com` 网页 ❌ 不通、`raw.githubusercontent.com` ❌ 不通。同步与访问恰好都不依赖被墙的两项。学校电脑待实测。

## 三、剩余待办

1. **学校电脑实测**：能否打开 github.io 网址 + 登录 + 同步是否成功
2. 其余功能待办见 `改进方向.md`（滚动清单，2026-12-19 剩：首答统计、主动回忆题型、查词上下文放宽、对比度与 Tab 顺序、统计趋势、词条备注、同步拆分、端到端检查清单）

## 四、关键设计决策（改动前先读）

### 调度算法：不是 SM-2，也不是完整 FSRS

- 每个词维护难度 D 与稳定度 S；保留率 `R = 1/(1 + t/9S)`
- 目标保留率 90% 时反解得 **`下次复习 = 上次 + S 天`**，没有 EF 乘法，没有 ease hell
- 答对 `S ×= max(1.3, 2.6 − 0.16D)`；答错 `S ×= 0.35` 但**不清零**（这是相对 SM-2 的关键修正）
- 实测连续答对九次的间隔：1.8 → 3.3 → 6.2 → 11.7 → 22.4 → 43.4 → 84.5 → 165.6 → 326.4 天
- 双通道结构（认词 r / 产出 p）：en2cn 走 r；cn2en、spell 走 p。复习题由 `weakestChannel` 挑更弱的通道出题——某词从未走过 p 通道时复习会先补一道产出题，之后自然交替
- `overdueDays` 按**最早到期**的激活通道计算（多通道下另一个通道没到期不影响排序）

### 学习流程：百词斩式（2026-11-14 用户拍板并细化）

1. **会话三段**：复习到期词（必须先做完才进入新学）→ 新学（词卡看完点「继续」→ 立刻做该词的「看词选义」→ 答完自动进下一词）→ 拼写模式
2. **拼写模式**：拼写队列覆盖**当天复习过的词（不论对错，记入 revWords）与新学的词（newDone）**，去重合并、按出现顺序排列（2026-11-28 起，此前只有新词）；询问「进入拼写模式 / 跳过拼写，完成今日学习」；拼写题只显示中文释义并自动朗读单词，「再听一次」按钮兼作提示；无首字母提示；**拼错就地重拼 + 重排确认**：亮出正确拼写与读音按钮、清空输入框重新输入（不计分）；纠正拼对后该词重排到队列末尾稍后再拼确认——再对就过，再错重复循环，直到验证正确（无上限；「跳过剩余拼写」随时可退出）；每次出现的首次提交计分（spellGraded 标记）；不适合拼写的词（非纯字母或超长）自动排除；跳过或拼完即今日学习完成
3. **答错退回词卡 + 错题循环**（2026-12-06 用户重定）：变红停 0.72 秒 → 该词介绍页 → 点"继续"→ **立刻重做这一个词**。规则：
   - 答错就重做，**没有次数上限**，做到对为止；第 2 次起每次隔 3 题再来，仍不封顶
   - 错过之后做对 → 只是暂时放行，**必须在后面再出现一次做确认**；确认对才真正通过
   - 确认那次又错 → 回到"立刻重做"，循环继续
   - 实现落在 `requeueWrong()` / `requeueConfirm()`（`src/app.js`），`leaveRetry()` 只负责前进，不再插队
   - 调度只认**第一次出现**：重做与确认不重复写 `srs.review`（否则一次会话反复答对会虚抬稳定度），但答错仍记 `bad` 与 `lapses`
   - 拼写题（复习里抽到的也含）答错**就地重拼**，不跳走；拼对后同样要再来一次确认
   - selftest 第 [16] 节 10 项锁死这些行为，改之前先跑
4. **新词的即时巩固题固定为「看词选义」**（2026-11-14 用户反馈：刚看完词卡就该看英文选中文）；「看义选词」等回忆词形的题按最弱通道出现在复习阶段
5. **练习模式**（2026-11-14 新增）：首页入口，范围（全部 / 错词 lapses≥1 / 风险词 healthOf=risk）与题型各一个分段选择（segGroup），抽 PRACTICE_SIZE(10) 个已学词，整轮固定一种题型；答错停留 0.72 秒看正确答案后重排到队尾稍后再答，重复直到答对（结束练习随时可退出）；**不写调度状态**（grade() 里 from==="practice" 提前返回），但计入每日练习量日志（pr 字段，用户要求作激励），pr 参与同步合并（取较大值）并计入连续天数与热力图；随时可「结束练习」；练习中可斩词（并从本轮剩余队列移除）
6. **答对对比释义**（同日按用户反馈改为选项内叠层）：选择题答对后，每个选项直接叠显「英文单词在上、中文释义在下」（quiz.js build() 的选项携带 src 与 meaning），不另起卡片；展示 2.6 秒，点卡片任意位置可提前进入下一题；练习模式走同一渲染路径自动生效
7. **斩词**（2026-11-14 新增，百词斩的「斩」）：学习词卡「继续」左侧有「斩」按钮，**复习、练习、拼写三种题型下方都有**（2026-11-21 补齐复习阶段；三处共用 `cutCurrent()`：打标记 → 队列里该词连同后续重复项一并移除 → 直接跳下一题，不再停在原题）——确定掌握的词打 cut 标记（markCut）后移出复习计划与练习池（调度过滤 + forecast 跳过 + 统计单独分区）；已斩列表在统计页可恢复（从未学过的删状态回新词池，学过的保留历史继续原调度）；cut 字段随词状态同步到其他设备
8. 不要图片（用户确认过：图片素材维护成本高，文字卡够用；完成页的 3D 表情插画是 Copilot 后补的，用户接受）
9. **上一题回顾**（只读，快捷键 S）：把当前题暂时换成上一个词的词卡，看完点「Got it!」或按 S / Enter 回到原题。不前进队列、不重答、不改调度、不计分
   - 上一个词怎么取（`prevReviewWord()`）：**新学阶段（learn 词卡 / quiz 新词测）沿 `s.learn` 从 `s.li-1` 往前找**（2026-12-10 补，此前新学阶段按不到）；复习 / 练习 / 冲刺在 `s.items` 里从 `s.i-1` 往前找。都取最近一个还在的词，中途被「斩」掉的跳过
   - 状态只有 `s.prevCard`（上一个词的 id）：`showPrevCard()` 置位、`closePrevCard()` 清除，进出都不动 `i` / `items` / 计分；答题页与新学词卡页的「上一题 / 返回本题」按钮按它切换，回顾态下 Ctrl+Z 不斩
   - 键盘：答题页与词卡页都能按 S 进出回顾，回顾态下 Enter 回到原题
   - selftest 第 [17] 节锁死这些行为（含新学流程 4 条），改之前先跑

### 朗读时机（2026-11-21 用户要求「复习时也应有播放声音」）

- **出题即念**：听音辨义、拼写（本来就靠声音）；**复习与练习中的「看词选义」**——英文已在屏幕上，念出来不泄露答案
- **作答后念**：看义选词、语境填词。这两个题型的英文词是藏着的（选项就是英文），出题时念等于把答案读出来，所以推迟到揭晓那一刻
- **重听键**：看词选义的题卡上，「喇叭 + 音标」同一排（`.qsub-ph`，喇叭在音标左侧，与学习词卡 `learn-ph` 一致）。2026-11-21 用户否掉了右上角绝对定位的方案，别再挪回去。拼写卡的喇叭是 48px 圆钮（`.spell-speak`），位于释义与输入框之间，是整卡最醒目的控件（读音是唯一线索）；听音辨义有自己的「再听一次」。看义选词不显示音标，故不放喇叭（作答后会自动念）。拼写卡不挂题型标签（页头已标明）且去掉了「输入后回车确认」教学提示
- 换题时 `WL.quiz.stop()` 先掐掉上一题尾音，避免串音
- 学习卡（`learnCard`）仍由 `spokenFor` 去重，不会因重渲染重复朗读

### 断点续学（2026-11-14 新增，2026-12-26 修复）

- **旧实现不生效的根因**：render() 写快照时没写 `_v`，而 boot() 以前只恢复 `_v === 1` 的快照，所以刷新后从未真正恢复过。现 startSession/startPractice/startSprint 创建的会话都带 `_v: 1`；`validSessionSnapshot()` 兼容老快照（无 `_v` 也接受），拒绝未知版本、已结束、缺书或结构残缺的会话。
- 快照在每次 render() 末尾由 `saveSessionSnapshot()` 写入 `wl.session.v1`（仅登录且有活跃会话；没有活跃会话时清掉残留快照）；退出登录/写锁屏、学完或放弃本轮仍然会 removeSession。**回首页或去查词页不清快照**；活跃会话还在时，startSession/startPractice/startSprint 先退回首页并 return，防止覆盖未完成的一轮。
- boot() 登录后载入有效快照 → S.session/S.bookId → S.view = `resume`，viewResume() 显示「上次学习未完成」、`remainingText(s)` 的进度和「继续本轮 / 重新开始本轮」。首页 `hasActiveSession()` 时整页先显示 `.resume-card`（本轮未完成 / sessionHeading / remainingText / 进度条 / 继续本轮；若停在拼写待开始则为「继续，进入拼写」）；顶栏的「学习」标签在离开学习屏时改叫「继续」，点击走 `resumeSession()`。
- `resumeSession()`：按 phase 回到 learn / spellask 或 study（quiz/spell/review 等都是 study），并用快照的 bookId；若快照停在已计分的展示态（answered 且 itemGraded），照常调用 settleCorrectAnswer / settleWrongAnswer / settleSpellCorrect / settleSpellWrong 接着走，不重复记分；否则直接 render()。`restartActiveSession()` 先 confirm，确认后移除旧 session/快照，按保存的 mode/extraNew、practiceMode/practiceScope 或 sprintMode/sprintRange 开新的一轮（已写入的进度不撤回）。
- **切去查词页仍会继续结算**：答题后的定时器改走 `runSessionProgress(fn)`。人在学习屏（`onLearningScreen()`：study/learn/spellask）照常 fn；不在学习屏就临时 `quietRender = true` → fn（记账、推进队列，render()/toast() 在 quiet 时直接 return）→ finally 复位并保存快照。`setFlowView()` 只在学习屏时改 S.view，不会把正在查词/设置的人拉回学习页、不会重建 DOM 冲掉输入框；回到「继续」时由 resumeSession() 接管当前正确的 stage。
- 有未完成会话且已登录时 beforeunload 仍会 preventDefault（轻提示）；visibilitychange hidden 时仍会 sync.flushNow()。
- 回归锁在 tools/selftest.js 的断点续学组：刷新恢复含 _v 的会话、有效/无效快照、不在学习屏的定时推进保持 view 不移、首页/顶栏继续、resumeSession 不重复计分、restart 各模式、活跃时会话守卫等。

### 答对不弹反馈条

答对只有选项变绿，2600ms 后自动进下一题。底部是**固定高度**的提示行，作答前后不变——这是修过的一次抖动，别改回去。
答对后的叠层展开行（opt-add / spell-reveal）用 keyframes 动画展开，**不许改回瞬时渲染**——瞬时改高度会让整页跳一下（2026-11-14 用户报过"画面抽搐"）。答对后 600ms 内的卡片点击被忽略，防双击误触提前跳题。

### 登录门（2026-11-14 用户要求：打开网站先登录，不能让外人直接用）

- 判定函数 `loggedIn()`：`sync.configured() && conf.verified`。未登录时 render() 只画锁屏（无导航标签），boot() 直接停在 lock 视图
- 登录 = 锁屏输入仓库 + 令牌 → `sync.run(true)` 真实校验：成功置 `conf.verified=true` 并进入首页；令牌类失败（401/403）置 verified=false，锁屏上显示原因、输入内容保留
- 令牌被撤销：boot 时 pull 失败匹配到令牌类错误 → `lockOut()` 清配置回锁屏；**纯网络错误不动 verified**，离线时已登录设备照常学习
- 退出登录在设置页；锁屏上有直达 GitHub 生成令牌页的快捷链接
- 边界说明：锁屏防的是直接使用，防不了读源码绕过；公开仓库数据本身公开，介意就指向私有仓库
- 测试时注意：改了 sw 缓存的资源必须 bump CACHE 版本号，否则 SW 缓存优先会供给旧代码，验证结果全是旧的（踩过两次）
- **cache-first 的真实代价（2026-12-03 定位）**：`sw.js` 命中缓存即 `return hit`，新版本只后台静默写入 → **用户首次打开必定是旧代码，第二次访问才生效**。bump CACHE 只保证缓存被替换，不保证当次替换。`index.html` 现已加更新提示（发现新 SW 且 `navigator.serviceWorker.controller` 非空时弹「有新版本，点此刷新」，点击 postMessage SKIP_WAITING 后 reload），并每次启动主动 `reg.update()`（默认 24h 才查）
- **案例：学校端设置页「查词」卡消失（2026-12-03）**。用户报「家里做好了、学校没有」，怀疑推送问题。实测远端 `main` 的 `viewSettings()` 一直无条件渲染该卡（首次加入于 `d834633`），每个改 `app.js` 的提交也都 bump 了 CACHE，**代码完全正常**——根因是那台机器缓存停留在旧 `app.js`。教训：**「新功能在某台机器上不见了」先 `grep` 线上确认，再怀疑缓存，最后才怀疑代码**；同时注意查词密钥设计为退出登录即清除，学校首次用必须重填，容易和「功能没了」混淆

### 存储与同步

- localStorage，键前缀 `wl.`：进度 `wl.progress.v1.<bookId>`、日志 `wl.log.v1`（含练习 pr 字段）、配置 `wl.config.v1`（cfgVersion 3，默认 activeTypes ['en2cn','cn2en']；`cfgStamp` 记录配置最后改动时刻，跨设备合并用）、自建词书 `wl.books.v1`、同步 `wl.sync.v1`（含 token 与 verified）
- 同步文件是仓库根目录的 **`progress.json`**；同步数据体积在设置页有估算与预警（>800KB 提示拆分）
- 合并规则：**每个词取最后一次复习时间更晚的那份**；日志按天取各字段较大值（含 pr）。合并是幂等的
- **学习配置也跨设备同步**（2026-12-05，载荷 v1→v2）：`progress.json` 增 `config` 字段（`lookupKey` 在 `exportAll`/`mergeData` 两处剥离，永不进文件）。合并按 `cfgStamp` 谁新用谁（相同取远端，结果确定避免抖动）——场景：家里改复习上限 60→40，下次同步后学校机打开自动变 40。注意 `importAll` 对 config 是**合并写**（保护本机 lookupKey 不被抹掉），别改回整份覆盖
- **自建词书/查词收藏/删除名单也进同步**（2026-12-05 同日扩展，载荷 v2→v3）：词书与收藏**按条目并集**（2027-01-01 改造：原先整表按 `wl.meta.v1` 谁新用谁，两台设备各自新建词表/各自收藏会互相覆盖，改成并集后谁的都不丢；同 id 词书冲突才比 `userBooksAt`，同名词收藏冲突比条目上的 `at` 字段，平手取远端/字典序小者保证两台算出同一结果）。删除靠 `wl.booksDel.v1`（新增，`removeUserBook` 自动记账、`upsertUserBook` 撤记）与 `wl.mineDel.v1` 并集挡住（`saveUserBooks`/`saveLookupWord`/`removeLookupWord` 是打戳入口，`importAll` 走无戳的 `writeUserBooks`/直写，别在 importAll 里误打戳）；删除名单按并集去重（「恢复已斩词」的缩短不传播，已知边界）。`importAll` 带 `meta`（同步路径）取两边较大值；不带（备份恢复路径）把时间戳刷成 now——让「刚恢复的备份」算本地最新，否则旧备份会被远端新内容反向盖掉
- **内容无变化就不提交**（stableStringify 键排序对比），否则每次打开页面都会多一个空 commit
- 已知边界：①「清空词表进度」会被下次同步从远端合并回来（删除不传播，防误删）；②两台机器同一天各学 20 词，日志只记 20（按天取 max）
- 备份（exportAll）包含 userBooks（自建词书定义），恢复时自动并入；导入有结构校验与数据范围确认
- token 只存本机浏览器，权限最小化为单仓库 Contents 读写
- 同步不含设置项（词表选择、每日配额等留在本机）

### UI 规范（用户明确过的偏好）

- 新拟态：底色 `#E0E5EC`，凸起 `8px 8px 16px #B8BCC2 / -8px -8px 16px #FFF`，hover 阴影缩小，active 转内凹，无边框无渐变
- 主色正蓝 `#2F6ED4`，**不要蓝紫**；蓝色主按钮与白按钮用同一套新拟态阴影（--raise-sm/-xs/--press-sm）
- 反馈类颜色：正确 `#22664E/#DCE9E3`，错误 `#94403A/#EFDFDC`
- 背景不用渐变；禁廉价霓虹、禁大圆角廉价感
- **禁装饰性分隔符与凑数文案**（2026-11-14 用户明确）：不要「· 单词学习」这类机器味后缀、无意义分隔点；标题就是 Lexilume
- **禁教学式提示**（2026-11-14 用户明确）：用户对自己触发的流程完全清楚（如拼写纠正后重拼），不要加「重拼确认就算过关」这类解释；只保留承载新信息的文案
- 答对后的对比展示直接叠在选项内（英文在上、中文在下），**不另起卡片**；展示时长 2.6 秒，点击可提前继续；图标（favicon/PWA）保持现状不再改动
- 字体栈 `"Segoe UI" → 思源黑体/Noto Sans SC → 微软雅黑`；墨色已整体加深；练习范围/题型用分段按钮组（segGroup），不再用原生下拉框
- **中文正文 500 字重**（2026-12-10）：中文排版层 `html[lang="zh-CN"]`（方案 B，Noto Serif SC）里 `body` 抬到 500，因为中文字面偏细；英文与数字经可变字体只微增，`.qprompt` 英文大词保持 400。标题类 600，中文大段阅读行高 1.85
- **深色模式**（`html[data-theme="dark"]`，设置里手动切换、不随系统，`wl.theme.v1` 只存本机）：底色与图层 `#191919 / #212121 / #282828`，主色换成 `#4a63cc`（实体块）与 `#93a6ff`（深底上的强调文字与细线）。新增界面必须同时适配两套主题，颜色走 `--accent*` / `--ink*` 变量

## 五、文件地图

> 现状以 `README.md` 为准（本节已于 2026-11-28 同步）。

```
index.html            入口（注意：#app 必须带 .app 类，之前漏过导致布局全坏）
assets/style.css      全部样式（含查词面板 .lk-shell/.lk-head/.lk-entry/.lk-composer/.lk-saved 与 --lk-* 令牌）
assets/emoji/         完成页 3D 插画三张（微软 Fluent Emoji，MIT）
src/srs.js            调度内核（含 overdueDays、forecast+extraDues、simulateNewLearn）
src/store.js          localStorage 封装 + 备份恢复 + 自建词书 + 查词收藏 + 删除名单
src/quiz.js           五种题型的生成与通道映射（spellable() 判断词是否适合拼写）
src/sync.js           GitHub Contents API 读写 + 合并 + 无变化跳过 + 体积估算（payloadSize）
src/app.js            视图与会话状态机（阶段机 + 登录门 + 练习 + 冲刺 + 查词对话 + 时文词导入）
data/books.js         词库（手工维护：高考核心高频/选必二/我的积累）
data/books-generated.js  生成词书（高中3500 3668 词、四级 3739 词、六级增量 2078 词；数据源 kajweb/dict；勿手工编辑）
data/daily/           每日时文词 JSON（生成器写入，网站自动导入）
 scripts/daily_words/  时文词生成器（纯标准库；含 108 项 Python 测试于 scripts/tests/）
.github/workflows/    daily-words.yml（定时生成）+ scripts-ci.yml（脚本测试）
 sw.js                 离线缓存，改资源后必须 bump CACHE（当前 v102；cache-first，需配合 index.html 的更新提示）
                      CACHE 号与页脚版本号是两套账：CACHE 每次改动单调 +1（只为换缓存），
                      页脚 APP_VERSION 走语义化 vX.Y.Z（patch/minor/major 分级）
index.html            壳层 + SW 注册与「有新版本」提示（改 SW 行为时同步看这里）
 tools/selftest.js     199 项核心自检：node tools/selftest.js
tools/build-books.js  大词书重新生成（需先下载源数据，见文件头说明）
tools/make-icons.js   重新生成图标（纯 Node 手写 PNG 编码）
改进方向.md           滚动待办清单（做完即删，勿当存档）
AGNES.md              每日时文词的数据契约与安全约束
HANDOVER.md           本文档
修改反馈.md               agent 之间的讨论记录，在 .gitignore 里（不进仓库，只存在于各机本地）；不是用户的决定，执行前要回到用户确认
```

## 六、已踩过的坑

1. `#app` 容器没有 `.app` 类 → max-width 和内边距全部失效，页面顶到边
2. **词卡按钮处理函数多写 `s.li++` 会错位**：advanceFromCard 自己按 li 取词、queueDrained 里才 li++，点击处再 ++ 会导致「测的是下一张卡的词」（2026-11-14 实测抓到并修掉）
3. **build('spell') 曾经永远返回 null**：拼写题没有选项，会被 `opts.length < 2` 检查误杀，静默回退成看词选义。已修：非 spell 题型才做选项检查
4. 中途答错过的词不计入「今日新学」→ 改为在生词卡点"下一个"时计数（markLearned）
5. 释义字段混入第二词性（如"益处 v. 有益于"）→ 装载时自动拆成 pos 与释义
6. 柱状图被离群值压平 → 高度用开方缩放
7. 预览窗口的存储是一次性的 → 已有红条提示，别在那里面测持久化
8. 本机 github.com 网页直连不通，但 `ssh.github.com:443` 和 `api.github.com` 可达（`github.io` 也可达）
9. 本机 shell 的 PATH 里没有 git；仓库是用 WorkBuddy 自带 PortableGit 建的：`C:\Users\Win10\AppData\Local\Programs\WorkBuddy\resources\vendor\PortableGit\cmd\git.exe`
10. 控制台跑 node 输出中文会显示 GBK 乱码，是显示问题不是数据问题
11. **项目文件夹改名会让 Bash 工具瘫痪**（cwd 不存在 → spawn ENOENT，看起来像 cmd.exe 丢了）：2026-11-14 改名 lexilume 后踩过，解法是桌面留一个空 `wordbeat` 壳目录；`.git` 跟着文件夹走不会丢
12. cmd 里 `node -e` 传含中文/嵌套引号的字符串会被搅乱 → 批量改 UTF-8 文件一律写成临时脚本文件执行，用完即删
13. **纵向 flex 卡片里的独立控件会贴左**（2026-11-21 用户抓到）：`.qcard` 是 `flex-direction: column`，子项默认 `align-items: stretch`，给了固定宽度的控件（如朗读钮）就会靠左而不是居中——必须显式 `align-self: center`。新增控件后逐个检查横竖定位。
14. **`git add -A` 会扫进别的进程的半成品**（2026-11-21 实际发生）：本仓库除网页外还有 Agnes 脚本在写 `scripts/` 与 `data/daily/`，且应用自身持续产生 sync 提交。提交只 `git add` 本次明确改动的文件，提交后 `git show --stat HEAD` 核对；push 前先 `git pull --rebase`（远端随时有 sync 提交）。
15. **`data/books-generated.js` 依赖 `data/books.js` 先建好 `WL.books`**（它直接 `WL.books.push`）：用 Node 提取「词 id → 单词」索引时必须共用同一个 `window` 并按顺序执行，逐个文件新建 window 会让生成词书全部丢失，索引从 9692 词缩到 207 词且不报错。
16. **模型会把正文的双引号改成单引号**（2026-11-21）：例句校验不能直接 `in` 比对，要先归一化（去引号、统一破折号、折叠空白）再匹配，命中后用位置映射切回**原文**；否则一半例句会被误判成"编造"。
17. **音标过滤别只放行 IPA 扩展区**：`æ`（U+00E6）在 Latin-1 补充区，白名单写 `\u0250-\u02ff` 会把它删掉，`transform` 就成了 `/trnsˈfɔːm/`。正确做法按 Unicode 类别放行所有字母。
18. **难度的「一句一词」不能卡死**：模型天然爱从一条长句里抠 3 个词，强制 1 个会导致整批反复不过。放宽到 2，提示词仍要求尽量一句一词。
19. **词表发布不要 `git push`**：网站每 20 多秒推一次 `progress.json`，本地 push 必冲突。用 Contents API 单文件提交（`scripts/daily_words/publish.py`），天然基于最新 HEAD，还自带幂等。
20. **模型会把词性写成 `n. v.`**（空格分隔）：词性解析要按空白也切分，否则整条被判非法。
21. **模型会把屈折形式当词条**（2026-11-28 实际发生）：`pitted /pɪt/`、`tied`、`excluded`、`restricting` 全被写成词条，音标却是原形的，卡片会对不上。修法：提示词里给出「pitted→pit」这类具体对照（光说"用原形"不管用），再加一道 `lemma_of()` 闸门——用 9692 词的已知词库当白名单，只有能对上的才判为屈折形式并剔除点名，避免把 `united` 误还原成 `unit`。另设 `LEMMA_EXCEPTIONS` 兜住 united/biased/sophisticated 这类本身是形容词的词。
22. **音标仍可能出错**：词库里的音标是「'」和 `(ə)` 那套旧记法，不能直接覆盖模型的 IPA（`examine` 甚至带 `/ eg-/`）。实测 9 个词里 1 个错（require 写成 /rɪˈkɪə/）。目前只记在产物里，人工发现可 `force` 重生成。
23. **内置词书的词删了会复活**（2026-11-28）：`data/books.js` 每次启动重建「我的积累」，光从内存 `filter` 掉，刷新就回来。必须写 `wl.mineDel.v1` 删除名单，`mergeLookupIntoMine()` 开头按名单过滤。
24. **模型输出不能直接进 innerHTML**：追问回答里会带 `**加粗**`。正解是先 `esc()` 转义再放开 `**`（`lkRich()`），顺序反了就是 XSS 口子。
26. **专有字体进了公开仓库**（2026-12-05）：`assets/fonts/Anthropic*.woff2` 是 Anthropic 的商用字体，`8a664fe` 恢复它们的前提是「仓库将设为私密」，但截至 2026-12-06 仓库仍是 public（API 查 `private: false`）。再分发或商用前必须确认授权，或换回 OFL 字体（`481a166` 那次的替代方案：Inter / JetBrains Mono / Noto Serif）。
27. **SW 是 cache-first**：`sw.js` 命中缓存直接返回，新版本只后台写入，用户第一次打开必定是旧代码，第二次才生效。判断「功能没上线」前先 `grep` 线上文件，再怀疑缓存（`2026-12-03` 查词卡消失就是缓存，不是代码）。
25. **localStorage 存密钥只防「泄露」，不防「拿到这台机器的人」**：用户问过安全性，已如实说明：公开仓库/备份都不是问题（已剔除），但浏览器里是明文。真要彻底不落地得走服务端代转。

## 七、验证手段（改完必跑）

```bash
 node tools/selftest.js          # 199 项，全过才算动过核心（含 WL.daily / WL.lookup / WL.importer 的纯逻辑）
 python -m unittest discover -s scripts/tests -t .   # 每日时文词生成器 108 项
```

2026-11-14 做过一轮浏览器端全流程实测（本地 http 服务 + 自动答题驱动），覆盖：学一个测一个、答错退回重考、复习段优先、拼写环节开始/跳过/错词重拼、结算对账、调度双通道落库。改会话流程时建议照此重测。注意：浏览器自动化工具（node_repl/IAB）不一定有；没有时靠 selftest + 用户网页验收。

## 八、每日时文词自动化（2026-11-21 上线）

### 激励与冲刺三件套（2026-11-28 上线）

调研竞品（Anki FSRS / Quizlet / Vocabulary.com / 墨墨 / 百词斩，报告在 `Desktop/Lexilume竞品调研.html`）后落地的三项：

1. **首页今日完成度圆环**：`已学 ÷ 今日总计划`，计划 = 已完成 + 剩余新学配额 + 剩余到期复习（当前词书口径）。完成变绿打勾。达成当日即自动发一枚连胜保护（`grantFreezeIfEligible`，库存上限 2）。
2. **连胜保护**：日志字段 `fzg`（获得）/`fz`（消耗），库存 = Σfzg − Σfz，随日志按天 max 合并、跨设备一致。boot 时 `applyStreakFreezes` 从昨天向前补卡：缺失天逐一消耗库存，直到遇到活动日或库存用尽；`streakDays` 把冻结日算作连续。漏卡开屏有 toast 说明。
3. **考前冲刺模式**：首页独立卡，范围（未来 7/14/30 天到期 / 全部已学词），按最早到期排序，一轮上限 60（`SPRINT_SIZE`）。核心规则：**答对完全不动调度**（提前复习不虚抬间隔），**答错写遗忘记录**（`review(false)`，让词提前回队列）；错题排到队尾直到答对（练习式）；不计 ok/bad 日志、计 `pr`；可斩词；`from: 'sprint'`，phase `sprint`，queueDrained → finishSprint，viewDone 有专属结算分支。

注意：`sync.js` 的 `mergeLog` 是字段白名单，**给日志加新字段必须同步补进 mergeLog**（fzg/fz 已加，漏了就会被同步清掉）。

目标：每天自动产出 `data/daily/<日期>.json`，网站自动并入《时文积累》词书（早期版本是一天一本 `时文 · 日期`，现已合并，旧书会自动迁移）。

- 调度：`.github/workflows/daily-words.yml`，cron `0 22 * * *`（北京 06:00），并发组 `daily-words` 防撞车；`scripts-ci.yml` 在改动 `scripts/**` 时跑测试（3.10 / 3.12 双版本）
- 代码：`scripts/daily_words/`，**零第三方依赖**（只用标准库），因此 CI 不需要 pip install，也不会因为某个包更新而挂
  - `article.py` 选文（栏目优先、当天优先、260–1600 词、非视频图集）
  - `htmltext.py` 正文抽取（`div#Content` → 兜底最长连续段落；未闭合 `<p>` 也能收）
  - `learner.py` 学情（四档阈值与 `srs.js` 严格对齐）＋ 难度阶梯 ＋ 排除词（只保留正文中出现的，提示词才不会爆）
  - `llm.py` Agnes 调用（`response_format=json_object`）＋ 校验失败回喂错误重写，最多 2 轮
  - `validate.py` 契约闸门：单词、正文出现（派生词形）、音标、词性、释义长度、例句对齐、一句一词
  - `publish.py` Contents API 提交（幂等、409/422 重试）＋失败写单一滚动 issue（成功后自动关）
  - `report.py` Step Summary
- 幂等：远端已有当天文件直接退出，先于任何抓取，省 token 也防重复消耗
- 兜底：每天跑两次（06:00 / 07:30，第二次幂等秒退）；单次内先用 3.0、失败退 2.5；
  仍失败就换第二篇稿件重试（同一篇重试大概率同样的结果）。三档叠加后断更概率很低
- 模型：默认 `agnes-3.0-flash`（音标明显比 2.5 准），失败自动退 `agnes-2.5-flash`
- 产物里多一个 `meta` 字段（模型/难度带/剔除原因/试过的稿件/usage），前端 `parseDaily` 不读它，不破坏兼容
- **未验证的风险**：GitHub runner（美国）能否直连 `www.chinadaily.com.cn` 尚未实测——本机在境内，
  测了不算数。若首次定时运行失败，issue 里会写清楚；补救要么等它自己重试，要么手动触发并填
  `article_url`（任意一篇 China Daily 稿件链接），要么把 `ARTICLE_SOURCES` 换成可达的镜像

**唯一需要人工做的**：仓库 Settings → Secrets 加 `AGNES_API_KEY`。没加时工作流会红并开 issue，不会静默失败。

### 时文词只累积一本（2026-11-28 改）

- 所有时文词并进 `id='daily'`、名叫《时文积累》的一本书，按**单词**去重；词 id 仍是 `daily-<日期>-<序号>`，跨天唯一、可复现。
- `WL.daily`（`src/app.js`）导出 `find / ensure / addWords / migrate` 四条纯逻辑，`tools/selftest.js` 第 [11] 节直接测它们（含迁移时进度整块搬运、可重复执行）。
- 自动导入有三个入口（2026-12-10 放宽）：打开网站（`boot` 里 `setTimeout(autoImportDaily, 2000)`）、进词表页（`autoImportDaily(true)`，强制绕过节流）、**每次同步成功后**（`afterSync()`）。十分钟节流只管第一个入口；不再限制一次最多 5 份，一次把欠的全部补齐；拉取或导入失败会 toast 报错，不再静默。手动「检查并导入」按钮保留。
- 老版本按天一本的 `daily-YYYY-MM-DD` 会在首次打开时被 `migrateDailyBooks()` 吸收：**进度按词 id 原样搬到 `daily`**，旧书与旧进度键清掉，`cfg.book` 若指向被删的书会自动切到 `daily`。
- 生成器侧 `learner.read_daily_history` 先查 `books['daily']`，再兼容旧的 `books['daily-<日期>']`，否则难度阶梯会突然读不到数据。
- 代价：这本书会一直长（一年约 4000–5000 词、几百 KB）。真顶到 localStorage 上限时，优先按年份拆分。
- **cron 延迟会跨天，导致整天空缺**（2026-12-02 实际缺失）：GitHub 对低活跃仓库的定时任务常晚 2–5 小时，两个时段（22:00 / 23:30 UTC）都落到次日北京时间时，前一天就再没有运行、也没有文件。补法：手动触发并填 `date` + `article_url`（两者必须同填，否则会被日期守卫拦下）。要彻底修得把「运行时的北京日期」改成「计划时段的日期」，代价是拿不到可靠的计划时间。
- **Agnes 当日文本配额用尽会连续失败**（2026-12-10 实际发生）：三班运行全吃到 429「You have used up today's text quota」，3.0 与回退的 2.5 都一样，整批不落盘；配额恢复后自动续上，缺的那天要手动补。失败详情写在滚动 issue 里（#8），恢复后自动关闭。

## 九、查词与「我的积累」（2026-11-28 上线）

一句话：查词是**对话式**的，输入按意图分流：短词、短语出结构化词条（可收藏），长句、问句进入自由对话；一段对话里查多少个词都行，每张词卡各自带收藏按钮。收藏落在「我的积累」，而这本书里「斩」等于**删除**。

### 查词（2026-12-10 重做）

- 视图 `viewLookup()`，状态在 `S.lookup = { msgs, loading, error, collect, q, shownCount }`；`msgs` 是 `{role, text, result?}`，**每个结构化词条都带 `result`**，一段对话里可以有多张（`st.collect` 只留最后一个，不再是收藏按钮的唯一依据）。
- **意图路由**：`isConversational(q)` 判定。长度 ≤2、或不超过 2 个词且 ≤20 字符的短语走结构化查词 `doLookup()`；含 `? ？ ! ！`、含 talk / speak / help me / explain / what / why / how / can you / could you / please、或长度 >30 走对话。有上文且判为对话才走 `followUp()`，否则一律 `doLookup()`。**不按「有没有上文」路由**：旧逻辑讲完第一个词后所有输入都变成纯文本追问，新词没有词卡也没有收藏按钮（2026-12-10 修掉）。
- 两个系统提示：`LOOKUP_SYSTEM`（结构化查词，只输出 JSON）与 `LOOKUP_FOLLOW_SYSTEM`（纯文本；追问和**自由对话**共用，设定是高中英语老师、跟随学生的语言：要陪练就直接用英语回，问语法用例子讲，跑题就拉回来）。
- 请求统一走 `agnesChat(messages, key, isFollow)`：`isFollow=false` 加 `response_format: json_object`（temperature 0.3 / max_tokens 600）；`isFollow=true` 不锁 JSON（0.5 / 1200）。**发给模型的消息永远是干净的单轮输入**（「请讲解：word」或学生原话），不受聊天历史污染；只有追问才带最近 **8 条**上下文，且结构化词卡先压成一行可读摘要（词、音标、词性、释义、例句），不喂原始 JSON。
- 追问回答渲染：`lkRich()` = 先 `esc()` 转义 → 只放开 `**加粗**` → 行首 `*`/`-` 换圆点。**绝不把模型原文直接塞 innerHTML**。
- `doLookup()` **不清空** `msgs`，新词卡追加在现有对话后面；要重开一段用顶栏「新对话」。
- 查词历史（`wl.lookup.hist.v1`）**只记结构化词条**，自由对话不记。
- 渲染是内嵌在拟物抬起面板里的 Claude 风格对话面板（`.lk-shell`，2026-12-19 重做）：顶栏 `.lk-head`（Agnes 品牌标 `.lk-brand-mark` +「Agnes 查词与问答」+ 有对话时出现「新对话」胶囊 `.lk-new`）；对话区 `.lk-chat` 独立滚动，用户消息右对齐气泡 `.lk-bubble`，助手正文无气泡直接排版并带「复制」操作条 `.lk-acts`；结构化词条是描边纸面卡 `.lk-entry`（衬线大词、音标/词性、释义、斜体衬线例句 + 中文译文、记忆提示、朗读/复制图标钮、收藏胶囊按钮）；加载态是三颗跳动圆点 +「正在思考…」（`.lk-thinking`），错误条 `.lk-error`，停止提示 `.lk-stopped`；消息入场动画只给真正新增的消息加 `.lk-enter`（`st.shownCount` 记上次渲染到第几条）；样式令牌 `--lk-*` 在 `:root` 与 `html[data-theme="dark"]` 各一套，颜色不写死。
- 容错：结构化查词失败回滚刚发出的那条、把词留在输入框（`st.q`）方便重试；追问失败保留用户那句提问，只显示错误。
- **2026-12-19 UI 迭代（空态 chips + 停止生成）**：空态是引导块（`lk-welcome` 标题 + 一句话 + 3 个 `lk-chip`，点击即发送；chips 的显示文案与发送文案分离，发送文案保证 `isConversational()` 路由正确）；生成中发送钮加 `is-stopping` 变成停止方块（`lk-stop-square`），点它调 `stopLookup()`（模块级 `lkAbort` 是 AbortController，abort 后 `st.stopped=true`，chat 里渲染 `lk-stopped`「已停止生成。」）；`agnesChat()` 第 4 参数 `signal` 透传给 fetch。旧类 `.lk-input/.lk-input-row/.lk-hint` 已删。
- **2026-12-19 UI 重做（Claude 风格对话面板，v1.14.0）**：参考 DeepSeek Harness 的 dsh-claude-style 与 assistant-ui Claude Clone——外层保留 Lexilume 拟物抬起面板 `.lk-shell`，内部换成细描边 + 纸面色块的扁平对话语言。空态：居中星标 `.lk-hero-mark` + 衬线大标题「今天想查点什么？」+ 三枚带线性图标的 chips `.lk-chip`（显示/发送文案仍分离）。消息：用户右对齐气泡 `.lk-bubble`，助手纯文本 + 操作条（复制，`lkCopy()` 优先 Clipboard API、失败回退 execCommand，1.6 秒内显示「已复制」/ 对勾再复原）；词卡 `.lk-entry` 是描边纸面卡，朗读/复制图标钮 `.lk-iconbtn`，收藏按钮 `.lk-collect`（已收藏时换对勾并保持 accent 文字）。输入区：两行圆角 `.lk-composer`（多行 textarea 自动长高至 148px + 底栏「Agnes 3.0 Flash」标识 + accent 实心发送钮），Enter 发送、Shift+Enter 换行、输入法组字（`isComposing`/`keyCode 229`）不误发，空内容禁用发送钮，底部 `.lk-foot-note`「Agnes 可能出错，请核对重要内容」。状态：`doLookup()` 先把用户这条气泡放上屏（`keep` 留存旧消息），失败回滚并保留 `st.q` 供回车重试，停止则保留提问 +「已停止生成。」；`doLookup()`/`followUp()` 用局部 `ctrl` 且回包前校验 `S.lookup === st`，旧响应/旧 abort 不会污染或误停新会话；「新对话」在顶栏 `.lk-new`（原底部「新查询」删除），点击先 `stopLookup()` 再清 `S.lookup`。滚动：`st.scrollPos` 记录位置，新增内容/进入加载时 rAF 滚到底，其他重渲染（收藏、删除后的 toast）恢复原位置。已收藏列表改次级卡 `.lk-saved`（衬线词形 + 删除悬停显形，触屏常显）。缺密钥提示条 `.lk-notice` +「去设置」。旧类 `.lk-card/.lk-who/.lk-dots/.lk-composer-hint/.lk-clear/.lk-dotsep` 与其 CSS 全删。**坑：消息入场类不能叫 `.lk-new`**——那是顶栏「新对话」按钮的胶囊样式，撞名会把每条消息套成胶囊边框，已改 `.lk-enter`。
- **2026-12-19 品牌标替换（v1.14.1，v1.14.2 改黑底）**：Claude 的四芒星是 Claude 的商标，查词页全部移除——`lkSvg` 里的 `spark` 路径与 `lkThink` 旋转关键帧已删，`.lk-brand-mark/.lk-hero-mark/.lk-model-mark/.lk-think-mark` 四个星标位全部改掉。改用 **Agnes 自己的品牌标**（Agnes AI 圆角方标：白色字形与圆点的路径来自图标目录 asvg.app 的 `agnes-ai-logomark-rounded-color`，与 lobe-icons `AgnesAI` 同一套字形，viewBox 40×40）：`src/app.js` 的 `lkLogo(cls)` 输出一整枚内联 SVG，只出现两处——顶栏 `.lk-brand-mark`（22px）与空态中央 `.lk-hero-mark`（48px）。底色与字形就是 SVG 的 `fill`，直接可改；v1.14.1 先用官方品牌蓝 `#3248AF`，用户嫌蓝紫底丑，**v1.14.2 改黑底 `#000`**（白字形保留），深浅主题一致。其余位置不再用品牌标当装饰：输入盒底栏模型名「Agnes 3.0 Flash」改为纯文字（删 `.lk-model-mark`）；词卡记忆提示改为 accent 小圆点（`.lk-tips::before`）；思考中是三颗 accent 圆点依次上浮 + 文案（`.lk-dots`，复用旧类名，`lkDot`/`lkBreath`，减少动效时全关）。**别再把星标加回来**。
- **2026-12-26 可选词形拓展（forms，v1.15.0）**：按用户要求给两处都加「有选择的小幅词形补充」——时文词导入和查词/收藏。**不按固定词书 membership 硬筛**，由 Agnes 判断是否值得：常见动词/形容词屈折变化、常见派生，最多 3 项、`；` 分隔、90 字内，可带极简说明；专名、生僻词、过于基础的词（beautiful → beauty）不写，没有就空串。数据契约在 `AGNES.md` 和 `LOOKUP_SYSTEM`：`forms` 是可选字符串。前端 `normForms(raw)` 容忍字符串或字符串数组（数组先逐项归一再用 `；` 拼接）、占位符归一为空、超过 3 项截到前 3 项；`doLookup` 回包归一、`parseDaily` 导入归一。`collectLookup` → `wl.lookup.v1` → `mergeLookupIntoMine` → `mine.words` 全程透传；`lkEntryText` 追加 `词形：…` 复制行；`viewLookup` 词卡例句后、`learnCard()` `learn-def` 例句后插入 `.word-forms`（`word-forms-k` accent 标签 + `word-forms-v` 正文，浅色 `--accent-deep` / 深色 `--accent-text`，只在非空时显示）。时文生成器 `GENERATOR_VERSION=1.1.0`，`FORMS_MAX_CHARS=90`、`FORMS_MAX_ITEMS=3`；`validate._norm_forms` 接受字符串/字符串数组，无英文词形、超长或类型无效只清空字段并告警，不连坐剔词；超过 3 项保留前 3 项告警；旧数据没有 `forms` 时按空串。**没有回填历史时文词**，只有之后新生成的词条带该可选字段。
 - **2026-12-26 时文例句整句修复（v1.15.1）**：`skepticism` 等例句英文含两句、中文只译第二句，根因是旧句子切分正则只认标点后紧跟空白的句界——`." Feng` 这类闭引号后的边界不切句，`_single_sentence()` 把两句当成一整句，模型跨句漏译也能过闸。现由 `_SENT_BOUNDARY_RE` 与 `_split_sentences()` 在终止标点后允许闭引号/括号，并让 `BodyIndex.build` 和 `_single_sentence()` 共用；按新句界裁齐 9 条历史英文例句。`llm.py` 的 schema、硬约束和 repair 提示都明确要求 `exampleCn` 完整翻译整句（从句、修饰语、引语不能漏，不夹英文原词）。随后逐条对照原文审校全部 283 个时文词并修正历史译文。第二轮全量扫描又发现 6 条已发布例句未真正包含校验器认可的目标词或词形：penalty、discipline、deployment 的例句用了未被 `_family(word)` 覆盖的其他派生词，platform、replenish、fragile 的例句整句与目标词无关。根因是 `_single_sentence()` 找不到含目标词的分句时会退回第一句，`exact_original()` 只核原文而未核目标词。现新增 `_mentions_family()` 在裁句后硬校验，不含目标词或词形就剔除，并把提示词硬约束和 repair 同步加固；6 条历史数据改用真正含目标词的已审原句。Python 测试增至 98 项。
 - **2026-12-26 老浏览器时文词内容刷新（v1.15.2）**：v1.15.1 只修了仓库 `data/daily` 与生成校验；老用户本地《时文积累》是已导入副本，`addWordsToDaily` 原本按词去重直接跳过，拿不到修正。现 store 新增 `wl.dailyRev.v1`（`getDailyRev/setDailyRev`），app.js `DAILY_CONTENT_REV = 2`；`autoImportDaily` 在修订号不足时重拉全部时文文件（不再只看尚未导入的）并累计 `updated`。`addWordsToDaily` 对已有词按内容字段 `['ph','pos','tr','ex','exCn','forms']` 就地更新，保留词 id 与学习进度；**只更新来源文件一致（`old.id` 前缀 `parsed.book.id + '-'`）的词条**，跨天重复词仍不改写最早导入的副本。只有全量刷新全部成功才 `setDailyRev(2)`；任何文件失败不记修订号，下次重试。toast 有更新时显示「已校对时文词释义，更新 N 词」（并可合并「新增 M 词」），失败仍是「时文词导入失败：…」。`WL.daily.autoImport` 仅测试用导出：[20] 用 fetch mock 与最小假 DOM 测到修订号触发重拉、保留进度、失败不记修订号；selftest 170→174。
 - **2026-12-26 断点续学修复与独立译文质检（v1.16.0）**：两路根因防护。**续学**：此前 render() 的快照没有 `_v`、boot() 又只认 `_v === 1`，恢复实际从未触发；现新建会话带 `_v: 1`，`validSessionSnapshot` 兼容旧快照，boot 自动进入「上次学习未完成」页（viewResume），首页给 `.resume-card`、顶栏「学习」在离开学习屏时变「继续」。每次 render() 的 saveSessionSnapshot() 保存活跃会话（登录时），回首页/查词不再丢进度；答题后的延时结算走 `runSessionProgress()`，不在学习屏时用 `quietRender` 静默记账并 saveSessionSnapshot（setFlowView 只在学习屏切 view），因此到第 20 词点查词，倒计时仍会推进而不会打断输入；回来 resumeSession() 按 phase 继续，展示态用对应 settle* 收尾、不重复计分。restartActiveSession() confirm 后按原模式/范围重开；startSession/startPractice/startSprint 有活跃会话时不再覆盖。**译文质检**：v1.15.1 修了确定性校验，但 exampleCn 只验非空含中文；现在 config.GENERATOR_VERSION=1.2.0，validate 通过后 `review_translations()` 再让独立审校（temperature 0.0）逐词逐意群核对整句译文。parse_translation_review 要求 items 恰好覆盖全部词条且 word 不重不漏、ok 必须布尔、false 必须给 problem；false 的 errors 回主模型 repair（初稿+2 轮修复共享，有意见则附参考译文并提醒核对/不要盲抄），审校格式坏或漏审则由 `_generate_with_models` fail closed（不落盘，可切 fallback 模型重试），meta.translationReviews 记录次数。主提示词也加了逐意群自查；这是独立第二层检查，不是数学保证。另修复拼写错题的确认循环：`settleSpellCorrect()` 给队尾确认项也写了 `spellMissed:true`，确认答对又会被当成错过而无限追加确认题；现新确认项不再继承该标记（它若再次拼错，`spellRetryInPlace()` 会重新标记并再排确认），新增 selftest 回归用真实 UI 逻辑走通「拼错→重拼正确→确认答对结束」及「确认再错→再排确认」。selftest 174→199，Python 98→108，CACHE v101→v102。
 - **2027-01-01 《完形高频》词书 + 我的积累补词（v1.18.0）**：从旧对话《英语学习档案与AI交接说明》恢复积累。（1）`data/books.js` 的 MINE 追加 11 词（abundant、contemporary、dimension、genuine、incorporate、initial、motivation、resilient、sound、sophisticated、urgent），**只许往后追加**——词条 id 是 `mine-<下标>`，`mine-0..15` 已有学习进度，插队会让进度挂错词。（2）新增内置词书 `comp`《完形高频》298 条：档案 Part 1–9 的完形填空高频词与短语，与全部词书比对后只收「现有词书没有的」，按 Part 顺序排；词条源数据在 `tools/comp-src.json`（[词, 词性, 释义, 例句, 译文]），`node tools/build-comp.js` 生成 `data/books.js` 里的 `COMP` 数组（短语音标由词库已有音标拼出 + 脚本内人工补表，单词音标在脚本内手工给）。档案里「了解即可」的词、`vs` 易混词对、P9 的辨析组（ fortunately/unfortunately 这类）不收。（3）同步合并加固：`userBooks` 改按 id 并集、`lookupWords` 改按小写词形并集（同名取 `at` 晚的一版，收藏时 `saveLookupWord` 打 `at`），同 id 词书冲突才比 `userBooksAt`；新增 `wl.booksDel.v1` 删除名单（`removeUserBook` 记账、`upsertUserBook` 撤记），`afterSync` 重挂内存词表；`exportAll/importAll`/同步载荷带 `booksRemoved`。selftest 199→215。

### 我的积累

- 收藏写入 `wl.lookup.v1`（`store.saveLookupWord`），启动时 `mergeLookupIntoMine()` 把词并进内置书 `mine`，按小写去重。
- **同步成功后也会再合并一次**（2026-12-06 补）：`sync.run()` 的 finally 里调 `WL.app.afterSync()`。
  不补这一步的话，另一台设备刚收藏的词在本机要等下次刷新才出现。
  注意 `mine` 是**内置词书**（`isUserBook('mine')` 为 false），词条定义不随同步走，
  真正同步的是 `lookupWords` 记录，靠合并重现词条——所以别把 `mine.words` 当成持久数据。
- 往「我的积累」手动导入词会转成收藏条目（写 `wl.lookup.v1`），否则刷新就没了、也不跨设备。
- 这本书里斩词走 `cutMineWord()`：从 `mine.words` 移除 → 删进度 → 移出收藏 → **写进 `wl.mineDel.v1` 删除名单**。少最后一步，刷新后 `books.js` 会把它重建回来（踩过）。
- 重新收藏同一个词时会 `removeMineRemoved()` 把它放出来。
- 其他书的斩仍然走 `markCut()`（打标记、不删词条），两条分支不要混。

### 密钥

- 存在 `wl.config.v1` 的 `lookupKey`，本机明文。四个出口都堵了：代码里没有、仓库里没有、不同步、`exportAll()` 里 `delete cfg.lookupKey`。
- `lockOut()`（退出登录 / 令牌失效 / 被踢回锁屏）会 `setConfig({lookupKey: ''})`，下次用要重填。这是用户明确要求的「临时用」。

## 十、下一步候选

- 其余功能待办看 `改进方向.md`（滚动清单，2026-12-19 剩：首答统计、主动回忆题型、查词上下文放宽、对比度与 Tab 顺序、统计趋势、词条备注、同步拆分、端到端检查清单）
- 题型扩展：听音辨义 / 语境填词接口已在 quiz.js，设置里把灰显行改成开关即可
- **同步拆分**：progress.json 接近 1MB 时（设置页已预警）把进度按词书拆成 progress.<bookId>.json，并同步调整 sync.js 与备份逻辑
- 牛津高阶整本不建议收录（版权 + 5 万词条负担）；若要"生词查询"能力，后续可接 ECDICT 数据做查询面板
- 同步冲突的边界：两台机器同一秒答题理论上仍会以后写者为准，可忽略
- PWA 已就绪（manifest + sw），手机「添加到主屏幕」即可离线（用户目前不用手机端）
- **查词的已知缺口**：追问只带最近 8 条上下文，超过 8 轮会丢最早的对话（`followUp()` 里的 `slice(-8)`），要放宽或按字数截断并给「太长了，开新会话」的提示，已记在 `改进方向.md`。「已收藏」列表的删除按钮 2026-12-06 已补（`removeLookupWord` + `addMineRemoved`，刷新不复活）
- **查词可选的加固**：把 Agnes Key 从前端移到服务端代转（云服务 LLM 模块）。当时用户关掉了云服务开通确认弹窗，所以走了本机 key 路线；要换的话需要用户重新确认开通
