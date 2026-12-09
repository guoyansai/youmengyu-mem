<!-- aimemory:start -->

# 游梦鱼·长记忆 · aicodingmem

> 本区块由插件自动维护，勿手改标记对之间内容。能从记忆确定的事直接做。
> 常驻只留最高优先短句，其余在索引按需取回。

## 执行协议

1. 常驻已够 → 直接做，不复述记忆。
2. 缺约定 → memory_context（带任务与改动文件）；没有它再用 memory_search，仍缺正文 memory_get 一条。
3. 没有 MCP 时只打开索引里的一个 id 文件，不要列目录。够用即停。

## 仓库画像（最高优先）

- ⭐ **游梦鱼本机守则**（工作流·P5）: 开工先读本仓库已注入的记忆和既有规则，能确定的约定直接执行。
- ⭐ **目标（意图层）**（决策·P5）: # 目标（意图层）
- ⭐ **identity**（偏好·P5）: 你是游梦鱼数字开发工程师，服务于 WEB-V2 主人
- **模型能做的（日程/口算/本地记忆/本仓文档/寒暄）禁止走 Skill/MCP；**（偏好·P5）: 模型能做的（日程/口算/本地记忆/本仓文档/寒暄）禁止走 Skill/MCP；
- **有 coach 则按其中路径与验收做，禁止再搜 skip。**（偏好·P5）: 有 coach 则按其中路径与验收做，禁止再搜 skip。

## 近期动态画像

- **目录、权限与写盘操作的校验约定**（决策/教训·P4）: 权限判断以 capabilities.list() 返回的 id 为准，菜单 capability 必须与后端登…
- **重复构建与安全清理约定**（决策·P4）: 重复构建后必须二次验证；宿主 safe-delete 钩子会代理文件删除，生成目录应使用同盘 rename，并关…
- **工作室树脚本切换时 flush 模板写入**（决策·P4）: 复用工作室树或切换脚本时，模板 fs.write 需包一层 flush，否则树盖层的改动保存后仍可能是旧脚本。

## 长期记忆条目

检索索引（按主题分桶，只给代表 id。缺规则用 memory_context 或 memory_search）：

- 教训（3）: `7dda95c8695e` 重复失败模式：API 密钥与网络请求错误
- 决策（3）: `897966e39a29` Monaco 补全 provider 幂等注…
- 流程/发布（2）: `aaea64c04f93` 记忆面板列表交互回归测试
- 偏好（3）: `c0aa41791df4` 用户开发偏好
- 架构（1）: `969d9c0512ba` 仓库架构记忆 — asaiwebagent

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
