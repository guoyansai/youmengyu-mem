<!-- aimemory:start -->

# 游梦鱼·长记忆 · aicodingmem

> 本区块由「游梦鱼·长记忆」插件自动维护，请勿手动编辑标记对之间内容。
> AI 助手（Agent / Cline / Copilot / Cursor）在本仓库工作时，必须遵守以下长期记忆与仓库既有规则；能从记忆确定的约定直接执行，不必重复确认。
> 常驻块只保留最高优先短句。其余在检索索引，按执行协议按需取回。

## 执行协议（ReAct）

下面只有常驻短规则。缺一条再检索，拿到就执行，不要把记忆原文写回对话。
1. 想：这一步要的约定是否已在「仓库画像」或「近期动态画像」？在就直接做。
2. 做：不在则调用 MCP 工具 memory_search（query 用任务关键词，limit≤5）。还缺正文再 memory_get 一条。没有 MCP 时，只打开检索索引中的一个 id 文件（`.youmengyu/memory/long-memory/<id>.json`），不要列目录。
3. 看：只用返回的短句继续工作。够用即停。

## 仓库画像（最高优先）

- ⭐ **游梦鱼本机守则**（工作流·P5）: 开工先读本仓库已注入的记忆和既有规则，能确定的约定直接执行。记住对话、抽出规则、对照代码风格、写开工简报，并起草提交说明。最小改动，不破坏已有功能，密钥不入库。测试写在 .youmengyu/…
  - 事实: 开工先读本仓库已注入的记忆和既有规则，能确定的约定直接执行。
- ⭐ **目标（意图层）**（决策·P5）: # 目标（意图层） > 由 twin:goals 维护；常驻块只注入「当前焦点」一行。可直接手改，下次读写自动对齐格式。 ## 长期志向 - （待填写） ## 当前焦点 - 自主意识三支点：目…
  - 事实: # 目标（意图层）
- ⭐ **identity**（偏好·P5）: 你是游梦鱼数字开发工程师，服务于 WEB-V2 主人
  - 事实: 你是游梦鱼数字开发工程师，服务于 WEB-V2 主人
- **模型能做的（日程/口算/本地记忆/本仓文档/寒暄）禁止走 Skill/MCP；**（偏好·P5）: 模型能做的（日程/口算/本地记忆/本仓文档/寒暄）禁止走 Skill/MCP；
  - 事实: 模型能做的（日程/口算/本地记忆/本仓文档/寒暄）禁止走 Skill/MCP；
- **有 coach 则按其中路径与验收做，禁止再搜 skip。**（偏好·P5）: 有 coach 则按其中路径与验收做，禁止再搜 skip。
  - 事实: 有 coach 则按其中路径与验收做，禁止再搜 skip。

## 近期动态画像

- **用户偏好**（偏好·P4）: 偏好最小改动、省 token、不破坏已有功能；偏好使用 TypeScript。
- **记忆文件维护偏好**（偏好·P4）: 记忆文件应以有用为先，避免重复和过多文件；减少频繁变更，不要一次更新太多文件，并确保记忆准确。
- **本仓代码风格**（偏好·P4）: 本仓代码风格（抽样 8 个源文件）：缩进用2 空格；字符串用单引号；语句保留分号。新代码按这个风格写。
- **记忆面板的 列表有问题 自行测试确保所有交互正常AI立即整理记忆的按钮 重新设…**（工作流·P4）: 记忆面板的 列表有问题 自行测试确保所有交互正常AI立即整理记忆的按钮 重新设计一下 不能和刷新的雷同

## 长期记忆条目

检索索引（无正文。缺规则时用 memory_search，再按 id 用 memory_get）：

- `d9bf416873f5` **深度反刍：Invalid User API Key**（P3）
- `813060bb240d` **插件已经在本仓库里接住的，是数字人「陪你写代码」这一层： - 记住当前 Age…**（P3）
- `db2959631729` **重复构建必须验二次-宿主safe-delete钩子会代理fs删除-生成目录改用同**（P4）
- `bad6fda7155c` **新增会写盘的-cli-一律先经-lib-data-root-guard-mjs-**（P4）
- `752e6ae7c52d` **插件目录搬家后必须同步应用层-manifest-的静态-glob-vite-对空**（P4）
- `1519c171701d` **复用工作室树-脚本切换时-模板-fs-write-要包一层-flush-否则树盖**（P4）
- `bab5b7924824` **monaco-是进程级单例-补全-provider-重复注册会叠加-新页面要复用**（P4）
- `1de845bd7239` **js-正则没有-z-锚-是字面量-z-跨行段落解析用-indexof-索引切片法**（P4）
- `ec6ef3b6326e` **test-pitfalls**（P4）
- `34eaebd1911b` **权限目录只认 capabilities.list() 的 id；菜单 capability 与后端登记必须同名，排障先…**（P4）
- `6b13222366f4` **复用工作室树/脚本切换时，模板 fs.write 要包一层 flush，否则树盖层里的改动保存时仍是旧脚本。**（P4）
- `c40bf5e5121d` **插件目录搬家后必须同步应用层 manifest 的静态 glob：Vite 对空目录 glob 不报错，插件静默消失，…**（P4）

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
