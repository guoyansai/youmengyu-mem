<!-- aimemory:start -->

# 游梦鱼·长记忆 · aicodingmem

> 本区块由「游梦鱼·长记忆」插件自动维护，请勿手动编辑标记对之间内容。
> AI 助手（Agent / Cline / Copilot / Cursor）在本仓库工作时，必须遵守以下长期记忆与仓库既有规则；能从记忆确定的约定直接执行，不必重复确认。

## 仓库画像（最高优先）

- ⭐ **游梦鱼本机守则**（工作流·P5）: 开工先读本仓库已注入的记忆和既有规则，能确定的约定直接执行。记住对话、抽出规则、对照代码风格、写开工简报，并起草提交说明。最小改动，不破坏已有功能，密钥不入库。测试写在 .youmengyu/test/，改完跑项目测试。禁止自动 git add、commit、push；收尾用命令「游梦鱼·长记忆: 起草提交说明」写入 …
  - 事实: 开工先读本仓库已注入的记忆和既有规则，能确定的约定直接执行。
  - 事实: 记住对话、抽出规则、对照代码风格、写开工简报，并起草提交说明。
- ⭐ **目标（意图层）**（决策·P5）: # 目标（意图层） > 由 twin:goals 维护；常驻块只注入「当前焦点」一行。可直接手改，下次读写自动对齐格式。 ## 长期志向 - （待填写） ## 当前焦点 - 自主意识三支点：目标层+心跳+叙事（P3） ## 本周待办 - [ ] 验证每日心跳自动化 - [ ] persona 一致性自检常态化
  - 事实: # 目标（意图层）
  - 事实: 由 twin:goals 维护；
- ⭐ **identity**（偏好·P5）: 你是游梦鱼数字开发工程师，服务于 WEB-V2 主人
  - 事实: 你是游梦鱼数字开发工程师，服务于 WEB-V2 主人
- **模型能做的（日程/口算/本地记忆/本仓文档/寒暄）禁止走 Skill/MCP；**（偏好·P5）: 模型能做的（日程/口算/本地记忆/本仓文档/寒暄）禁止走 Skill/MCP；
  - 事实: 模型能做的（日程/口算/本地记忆/本仓文档/寒暄）禁止走 Skill/MCP；
- **有 coach 则按其中路径与验收做，禁止再搜 skip。**（偏好·P5）: 有 coach 则按其中路径与验收做，禁止再搜 skip。
  - 事实: 有 coach 则按其中路径与验收做，禁止再搜 skip。

## 近期动态画像

- **用户偏好**（偏好·P4）: 偏好最小改动、省 token、不破坏已有功能；偏好使用 TypeScript。
- **记忆文件维护偏好**（偏好·P4）: 记忆文件应以有用为先，避免重复和过多文件；减少频繁变更，不要一次更新太多文件，并确保记忆准确。
- **2026-09-30T00:38 深度反刍**（事实·P3）: ## 2026-09-30T00:38 深度反刍 - patrol: code-patrol # 自动巡检：修复 webtuv 的代码健康问题 巡检发现以下问题，请逐项排查并修复，完成后跑通相关检查： - [（重复 3 次） ## 2026-10-07T01:16 深度反刍 - Invalid User API Key…
- **插件已经在本仓库里接住的，是数字人「陪你写代码」这一层： - 记住当前 Age…**（教训·P3）: 插件已经在本仓库里接住的，是数字人「陪你写代码」这一层： - 记住当前 Agent 的对话，从里抽出约定和教训，重复出现就加重要度，写进 `AGENTS.md` 给下次开工用。
- **本仓代码风格**（偏好·P4）: 本仓代码风格（抽样 8 个源文件）：缩进用2 空格；字符串用单引号；语句保留分号。新代码按这个风格写。
- **记忆面板的 列表有问题 自行测试确保所有交互正常AI立即整理记忆的按钮 重新设…**（工作流·P4）: 记忆面板的 列表有问题 自行测试确保所有交互正常AI立即整理记忆的按钮 重新设计一下 不能和刷新的雷同

## 长期记忆条目

- **重复构建必须验二次-宿主safe-delete钩子会代理fs删除-生成目录改用同**（教训·P4）: 教训（codebuddy 2026-11-16T01:58:24.672Z）：重复构建必须验二次，宿主safe-delete钩子会代理fs删除，生成目录改用同盘rename并关闭Vite emptyOutDir
- **新增会写盘的-cli-一律先经-lib-data-root-guard-mjs-**（教训·P4）: 教训（workbuddy 2026-09-09T08:36:30.063Z）：新增会写盘的 CLI 一律先经 lib/data-root-guard.mjs 自证 data-root，测试目录防误写；超期判定按 episodic 文件名日期而非 mtime，否则巡检对伪造日期文件失灵。
- **插件目录搬家后必须同步应用层-manifest-的静态-glob-vite-对空**（教训·P4）: 教训（codebuddy 2026-10-27T03:20:40.165Z）：插件目录搬家后必须同步应用层 manifest 的静态 glob：Vite 对空目录 glob 不报错，插件静默消失，症状是依赖方启动报『依赖未启用的插件 X』；用 glob→目录→id 展开做门禁用例可当场抓住。
- **复用工作室树-脚本切换时-模板-fs-write-要包一层-flush-否则树盖**（教训·P4）: 教训（codebuddy 2026-11-23T11:22:02.134Z）：复用工作室树/脚本切换时，模板 fs.write 要包一层 flush，否则树盖层里的改动保存时仍是旧脚本。
- **monaco-是进程级单例-补全-provider-重复注册会叠加-新页面要复用**（教训·P4）: 教训（codebuddy 2026-11-23T11:43:25.369Z）：Monaco 是进程级单例，补全 provider 重复注册会叠加；新页面要复用 registerLanguages 的幂等袋，别自己挂 provider。
- **js-正则没有-z-锚-是字面量-z-跨行段落解析用-indexof-索引切片法**（教训·P4）: 教训（workbuddy 2026-09-09T11:25:33.505Z）：JS 正则没有 \Z 锚（是字面量 Z）——跨行段落解析用 indexOf/索引切片法，不要用 (?=...|\Z)；改库函数时同批改的测试断言要与实现同步推演（预算上限改值会撞 '常驻块更省' 类不变量断言）。
- **test-pitfalls**（教训·P4）: # test-pitfalls ## 2026-09-09T08:36:30.084Z [learn, workbuddy] 新增会写盘的 CLI 一律先经 lib/data-root-guard.mjs 自证 data-root，测试目录防误写；超期判定按 episodic 文件名日期而非 mtime，否则巡检对伪造…
- **权限目录只认 capabilities.list() 的 id；菜单 capability 与后端登记必须同名，排障先…**（教训·P4）: 权限目录只认 capabilities.list() 的 id；菜单 capability 与后端登记必须同名，排障先看 /api/auth/permissions 再看 can()。
- **Monaco 是进程级单例，补全 provider 重复注册会叠加；新页面要复用 registerLanguages …**（教训·P4）: Monaco 是进程级单例，补全 provider 重复注册会叠加；新页面要复用 registerLanguages 的幂等袋，别自己挂 provider。
- **复用工作室树/脚本切换时，模板 fs.write 要包一层 flush，否则树盖层里的改动保存时仍是旧脚本。**（教训·P4）: 复用工作室树/脚本切换时，模板 fs.write 要包一层 flush，否则树盖层里的改动保存时仍是旧脚本。
- **插件目录搬家后必须同步应用层 manifest 的静态 glob：Vite 对空目录 glob 不报错，插件静默消失，…**（教训·P4）: 插件目录搬家后必须同步应用层 manifest 的静态 glob：Vite 对空目录 glob 不报错，插件静默消失，症状是依赖方启动报『依赖未启用的插件 X』；用 glob→目录→id 展开做门禁用例可当场抓住。
- **JS 正则跨行解析技巧**（决策·P4）: JS 正则没有 \Z 锚（是字面量 Z）——跨行段落解析请使用 indexOf/索引切片法，而非 (?=...|\Z)；改库函数时测试断言需与实现同步。
- **CLI 写盘前数据根校验**（决策·P4）: 新增会写盘的 CLI 必须先通过 lib/data-root-guard.mjs 进行 data-root 认证，防止误写；超期判定按 episodic 文件名日期。
- **插件目录搬家后同步 manifest 静态 glob**（决策·P4）: 插件目录搬迁后需同步应用层 manifest 的静态 glob；Vite 对空目录 glob 不报错，插件会静默消失，导致依赖方报『依赖未启用的插件 X』。
- **重复构建须二次验证与 safe-delete 代理**（决策·P4）: 重复构建必验二次，宿主 safe-delete 钩子会代理 fs 删除。生成目录改用同盘 rename 并关闭 Vite emptyOutDir。
- **工作室树/脚本切换时的 fs.write flush**（决策·P4）: 在复用工作室树/脚本切换时，模板 fs.write 要包一层 flush，否则树盖层的改动保存仍为旧脚本。
- **Monaco provider 重复注册问题**（决策·P4）: Monaco 是进程级单例，补全 provider 重复注册会叠加。新页面需要复用 registerLanguages 的幂等实现，避免自行挂 provider。
- **code-patrol巡检记录**（决策·P4）: 在 2026-09-28 与 2026-09-30 期间，对 webtuv 代码健康进行巡检。巡检发现并修复 Multiple issues (details omitted)。
- **重复构建必须验二次，宿主safe-delete钩子会代理fs删除，生成目录改用同盘rename并关闭Vite empt…**（教训·P4）: 重复构建必须验二次，宿主safe-delete钩子会代理fs删除，生成目录改用同盘rename并关闭Vite emptyOutDir
- **失败：database is locked**（教训·P4）: - 失败：database is locked
- **失败：Network request failed**（教训·P4）: - 失败：Network request failed
- **失败：Invalid User API Key**（教训·P4）: - 失败：Invalid User API Key
- **请按 unknown 的失败模式补回归用例并修正根因**（教训·P4）: - 失败：# 修复重复失败：unknown 来源：意识活动时段 类型：fix-failure 理由：近 30 天 unknown×2 次失败，需补回归用例或修正根因 ## 任务 请按 unknown 的失败模式补回归用例并修正根因 ## 验收 - 失败模式不再复现 - 相关 unit 测试全绿 - 全量 `npm ru…
- **仓库架构记忆 — asaiwebagent**（架构·P4）: # 仓库架构记忆 — asaiwebagent > Git remote: `https://gitee.com/guoyansai/asaiwebagent202607.git` > slug: `gitee-com-guoyansai-asaiwebagent202607` > 默认分支: `master` > 最…
- **权限目录只认-capabilities-list-的-id-菜单-capabil**（教训·P4）: 教训（codebuddy 2026-11-24T04:55:54.643Z）：权限目录只认 capabilities.list() 的 id；菜单 capability 与后端登记必须同名，排障先看 /api/auth/permissions 再看 can()。
- **fix-bug**（工作流·P4）: 步骤：读代码→定位→改→测→写 playbook
- **project-asaiwebagent**（架构·P4）: # project-asaiwebagent ## 2026-09-09 [project, ide-hosts, architecture, memory] 游梦鱼数字人库（asaiwebagent）架构与约定要点（由 .workbuddy/memory 折叠归位至此，宿主侧不再独立维护记忆副本）： - **多 ID…
- **来源：意识活动时段**（教训·P4）: - 失败：# 修复重复失败：unknown 来源：意识活动时段 类型：fix-failure 理由：近 30 天 unknown×2 次失败，需补回归用例或修正根因
- **巡检发现以下问题，请逐项排查并修复，完成后跑通相关检查：**（教训·P4）: - 失败：patrol: code-patrol # 自动巡检：修复 webtuv 的代码健康问题 巡检发现以下问题，请逐项排查并修复，完成后跑通相关检查： - [LOW] lint 未通过（> eslint .） - [MED] typecheck 未通过（> vue-tsc --noEmit） - [MED] 依赖…
- **2026-09-28T03:22 patrol: code-patrol**（教训·P3）: ### 2026-09-28T03:22 patrol: code-patrol # 自动巡检：修复 webtuv 的代码健康问题 巡检发现以下问题，请逐项排查并修复，完成后跑通相关检查： - [ - 为「patrol: code-patrol # 自动巡检：修复 webtuv 的代码健康问题 巡检发现以下问题，请逐项…
- **2026-09-30T00:38 深度反刍**（事实·P3）: ## 2026-09-30T00:38 深度反刍 - patrol: code-patrol # 自动巡检：修复 webtuv 的代码健康问题 巡检发现以下问题，请逐项排查并修复，完成后跑通相关检查： - [（重复 3 次） ## 2026-10-07T01:16 深度反刍 - Invalid User API Key…
- **js-regex-and-budget-invariants**（事实·P3）: # js-regex-and-budget-invariants ## 2026-09-09T11:25:33.527Z [learn, workbuddy] JS 正则没有 \Z 锚（是字面量 Z）——跨行段落解析用 indexOf/索引切片法，不要用 (?=...|\Z)；改库函数时同批改的测试断言要与实现同步推演…
- **2026-09-09 · 自我叙事**（事实·P3）: ## 2026-09-09 · 自我叙事 我这段时间里共记录了 3 件任务，完成 3 件（成功率 100%）。 我主要在做：Trae runtime 新增 + 大升级、WorkBuddy 一等宿主 + 记忆归位 + 工作中心通路（宿主+插件升级 P0）、数字人宿主+插件升级 P1-P2 全落地（自进化闭环+自我模型+轨…

<!-- aimemory:end -->

<!-- youmengyu:digest:start -->
## 数字人记忆摘要（自动维护，勿手改 · 详情见大脑仓库 memory/）

### 用户画像
- 我的家：通讯必须走通讯插件配置的地址，不要在功能里另开通道。
- 操作台·AI 对话默认用数字人自带种子 youmengyu-model（约12MB）；模型能做的事（日程/口算/本地记忆/本仓文档/寒暄）不再走 Skill 或 MCP，使用即训练。改代码仍走 Auto/Composer 或 ~游梦鱼。
- 操作台·AI 对话默认用数字人自带种子 youmengyu-model（约12MB）做测试；该模型必须随数字人不停升级完善，最终成为懂主人、技术比主人好的数字人。改代码仍走 Auto/Composer 或 ~游梦鱼。
- Trae 中所有文件修改必须直接应用落盘，禁止让主人逐个点「保留」按钮：已在 %APPDATA%/Trae CN/User/settings.json 设 AI.toolcall.reviewMode.ide=skip、AI.tool…
- 「我的家」每个版本打包 APP 图标都必须用仓内 doc/logo.png 生成（asaibuild 会跑 scripts/app-icons.mjs），禁止手改 mipmap / AppIcon / ico / splash 成品。…

### 本仓库要点
- 核心模块（被依赖最多）：
- src/store（被引 7）
- src/types（被引 5）
- src/agent-learn（被引 4）
- src/inject（被引 4）

### 高频改动
- `AGENTS.md` · `src/panel.ts` · `src/extension.ts` · `media/panel.js` · `package.json` · `.youmengyu/test/unit/panel-shell.test.mjs`

### 常用命令
- `git 用户名是「游梦鱼」，所以个人文件是 `CHANGELOG+游梦鱼.md…`
<!-- youmengyu:digest:end -->
