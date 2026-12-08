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

- **权限目录与 capability 命名排障**（教训·P4）: 权限目录以 capabilities.list() 返回的 id 为准；菜单 capability 必须与后端登记同名。排障先检查 /api/a…
- **重复构建与安全清理约定**（决策·P4）: 重复构建后必须二次验证；宿主 safe-delete 钩子会代理文件删除，生成目录应使用同盘 rename，并关闭 Vite emptyOutD…
- **工作室树脚本切换时 flush 模板写入**（决策·P4）: 复用工作室树或切换脚本时，模板 fs.write 需包一层 flush，否则树盖层的改动保存后仍可能是旧脚本。
- **Monaco 补全 provider 幂等注册**（决策·P4）: Monaco 是进程级单例，补全 provider 重复注册会叠加；新页面应复用 registerLanguages 的幂等实现，避免自行挂 p…

## 长期记忆条目

检索索引（无正文。缺规则时用 memory_search，再按 id 用 memory_get）：

- `90af6b510b41` **插件目录搬迁与 manifest glob**（P4）
- `e7db10e50e9d` **写盘 CLI 的 data-root 校验**（P4）
- `4e4bc203f16f` **JS 跨行段落解析与测试**（P4）
- `c0aa41791df4` **用户开发偏好**（P4）
- `ca0279a6031b` **记忆文件维护偏好**（P4）
- `7c411bd893bd` **本仓代码风格**（P4）
- `896b43c07825` **记忆面板的 列表有问题 自行测试确保所有交互正常AI立即整理记忆的按钮 重新设…**（P4）
- `56efb476e86b` **code-patrol巡检记录**（P4）
- `e48815b7e9ae` **失败：database is locked**（P4）
- `172354428d1f` **失败：Network request failed**（P4）
- `a3e708ebcf8f` **失败：Invalid User API Key**（P4）
- `befc877d9214` **请按 unknown 的失败模式补回归用例并修正根因**（P4）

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
