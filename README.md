<p align="center">
  <img src="assets/logo.svg" width="84" height="84" alt="Antigravity Chat Manager Logo" />
</p>

<h1 align="center">Antigravity Chat Manager · 反重力会话管理</h1>

<p align="center">
  <strong>Google Antigravity 的本地会话管理终极插件：Git 式分支树 & 图谱 + 全项目聊天全文搜索 + 一键导出 Markdown + 防压缩精炼交接卡 + 可选一键反重力官方界面汉化与还原，100% 纯本地、零 Token 消耗。</strong>
</p>

<p align="center">
  <strong>简体中文</strong> ·
  <a href="README.en.md">English</a> ·
  <a href="README.ja.md">日本語</a> ·
  <a href="CHANGELOG.md">更新日志</a> ·
  <a href="CONTRIBUTING.md">参与贡献</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Google%20Antigravity-%E5%B7%B2%E9%80%82%E9%85%8D%20v2.36--v2.38-0f766e?style=flat-square" alt="已适配 Antigravity v2.36-v2.38" />
  <a href="https://github.com/weinibeer/antigravity-chat-manager/actions/workflows/ci.yml"><img src="https://github.com/weinibeer/antigravity-chat-manager/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <img src="https://img.shields.io/badge/%E6%94%AF%E6%8C%81%E7%B3%BB%E7%BB%9F-Windows%20%7C%20macOS%20%7C%20Linux-0284c7?style=flat-square" alt="Windows | macOS | Linux" />
  <img src="https://img.shields.io/badge/Node.js-%E5%85%8D%E8%A3%85%20(%E5%A4%8D%E7%94%A8%E5%AE%BF%E4%B8%BB%20Node%2024)-339933?style=flat-square" alt="免装系统 Node（复用 Antigravity 内置 Node 24）" />
  <img src="https://img.shields.io/badge/Token%20%E6%B6%88%E8%80%97-0%20(%E7%BA%AF%E6%9C%AC%E5%9C%B0)-2563eb?style=flat-square" alt="纯本地零消耗" />
  <img src="https://img.shields.io/badge/License-MIT-64748b?style=flat-square" alt="MIT License" />
</p>

<p align="center">
  <img src="docs/screenshots/graph-dark.png" alt="交互式分支图谱（深色模式）" width="100%" />
</p>

---

## 为什么需要 Antigravity Chat Manager？

复杂的 AI 研发、调试与方案探索很少是线性的：你可能先沿主线跑通方案 A，再回到第 3 轮切出方案 B，还要在几十条旧对话里翻报错记录、一键导出完整聊天沉淀成 Markdown，或在上下文快爆之前提炼交接卡新开会话。在扁平的会话列表中，这些分支很快就会失焦难找。

**Antigravity Chat Manager** 把 Git 分支管理、全项目本地全文搜索、一键 Markdown 导出、防压缩上下文交接以及**一键官方界面汉化/还原**原生带进 **Google Antigravity**——**纯本地运行、不调用模型、零 Token 消耗、不修改主应用会话数据库**。

## 核心特性

- **🈶 一键反重力官方界面中文汉化 & 一键还原原版英文（支持跨版本风险强行汉化）**：
  - 入口位于插件右上角 **`···` 菜单 →「Antigravity 界面中文汉化」**（同时也提供 Windows `.exe` 安装向导可选勾选与 CLI 参数）。
  - 基于开源社区项目 [**`antigravity-cn-community/Antigravity-Chinese-Localization`**](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization)（MIT 协议）。自动读取本机 `app.asar` 真实版本并直连上游 GitHub Releases，执行 **`SHA256SUMS.txt` 指纹校验 + 自动备份原版 `app.asar.bak.<version>` + 脱离宿主进程安全替换并自动重启**；默认严格版本逐位匹配，当 Antigravity 先于上游更新时亦支持在**明确风险提示 + 二次勾选确认**后可选强行应用上游最新补丁，并始终支持跨版本一键还原回原版英文（兼容 Windows `AllSigned` 策略、中文用户名路径与系统代理，绝不静态打包宿主二进制）。
- **⚡ 一键快速派生 & 时间线历史截断**：
  - 点击顶部当前会话卡片右侧的 **`⚡`**，一步直接从最新已完成轮次创建分支并自动入树。
  - 点击 **`创建分支`**，在可视化轮次时间线中选择任意历史节点（支持 **`按 AI 回复` / `按我的提问`** 即时切换），可顺手填写分支名称与目标，勾选「创建后自动打开」无缝跳转。
- **📄 一键导出完整聊天记录 (Markdown)**：
  - 支持导出 **当前会话**、**分支及全部子分支** 或 **整个项目知识归档**（自动附带 Mermaid 拓扑图、各分支目标/结论与完整用户/AI 对话正文），支持一键复制、直接下载 `.md` 或原子保存到插件 `exports/` 目录。
- **🔍 全项目聊天正文全文搜索（`正文` 模式）+ 右键直跳/直接建分支**：
  - 点击搜索框右侧 **`正文`** 按钮，纯本地秒扫项目内所有 `transcript.jsonl`，返回带关键词高亮的上下文片段；左键直达居中定位的 `#N` 对话快览（百条长对话同样精准居中高亮），**双击或右键命中条目**可直接在主窗口打开对应会话、精确锁定命中轮次并**原地跨会话创建分支**，也可一键复制定位片段供主窗口 `Ctrl+F` 辅助使用。
- **🩺 上下文健康度检测 & 防压缩精炼交接卡**：
  - 详情面板新增 **`笔记 | 对话快览`** 双栏，无需切走当前会话即可偷看任意分支聊天内容；自动统计轮次、消息、工具调用与 Token 体量（优先读取 Antigravity 2.37+ 原生精确 Token 遥测，并自动标记 `上下文健康 / 偏重 / 警惕压缩`），一键生成可编辑的 **防压缩干净交接卡**，摆脱中途自动压缩与规范失忆（绝不自动发送）。
- **🗺️ 交互式分支图谱 + 一键导出 Mermaid / SVG**：
  - 点阵画布支持 **鼠标拖拽平移**、**`Ctrl / Cmd + 滚轮` 随光标缩放**、**一键适配画布**、折叠子树计数（`+N`）、**一键复制 Mermaid 拓扑代码** 与 **一键下载独立 `.svg` 矢量图**。
- **📌 右键菜单、原地重命名、置顶、归档与按时间分组**：
  - 列表行与图谱节点均支持 **右键菜单**（打开、快览、原地重命名、5 点快捷改状态、置顶、归档隐藏、比较、交接卡、导出 MD、复制 ID）；列表支持在 **分支层级** 与 **按活跃时间分组（已置顶 / 今天 / 近 7 天 / 更早）** 间一键切换，并展示相对活跃时间与步数。
- **🔀 双会话横向对比 & 本地成果文件直开**：
  - 支持目标/结论表格对比（`⇄` 一键互换）与自动加载本地正文 Diff；成果字段同时支持外部 URL 和本地文件路径，一键在 Antigravity 侧栏直接打开文件。
- **🌐 宿主主题隔离 & 中英双语实时切换**：
  - 全量 `--ct-*` 隔离配色变量，彻底杜绝浅色/深色宿主样式冲突，适配 320px 窄侧栏到全屏页，右上角一键切换 `EN / 中`。

### 界面预览

#### 🈶 一键反重力官方界面中文汉化 & 一键还原
<p align="center">
  <img src="docs/screenshots/i18n-localization-dark.png" alt="Antigravity 界面一键汉化与还原弹窗（深色模式）" width="88%" />
</p>

#### 对话快览、全文搜索、树状视图与分支对比
<p align="center">
  <img src="docs/screenshots/v11-preview-light.png" alt="对话快览、上下文健康度与活跃时间（浅色模式）" width="49%" />
  <img src="docs/screenshots/v11-fulltext-search.png" alt="全项目聊天正文全文搜索高亮" width="49%" />
</p>

<p align="center">
  <img src="docs/screenshots/tree-light.png" alt="树状列表与详情面板（浅色模式）" width="49%" />
  <img src="docs/screenshots/tree-en-dark.png" alt="英文界面与深色树状视图" width="49%" />
</p>

<p align="center">
  <img src="docs/screenshots/sidepane-light.png" alt="窄侧栏模式（340px）" width="30%" />
  <img src="docs/screenshots/fork-timeline.png" alt="可视化历史轮次派生弹窗" width="30%" />
  <img src="docs/screenshots/compare.png" alt="双会话目标与结论对比" width="38%" />
</p>

---

## 兼容性与支持系统

| 平台 / 运行环境 | 支持状态 | 说明 |
| --- | --- | --- |
| **Google Antigravity** | **v2.36–v2.38（已实测最新 v2.38.0）** | 真机完整通过 **Antigravity v2.37–v2.38** 验收（支持 MCP Apps、Sidecars、纳秒时间戳、原生 Token 遥测与一键中文汉化） |
| **Windows 10 / 11** | ✅ **完整实机验证** | 本机与中文用户名 / `AllSigned` 策略真机验收通过；提供原生 **`AntigravityChatManager-1.3.0-Setup.exe`** 安装向导 + `INSTALL.bat`，自动修复中文路径 Sidecar 乱码闪退 |
| **Linux** | ✅ **跨平台支持** | 100% 纯跨平台 Node.js（内置 `node:sqlite`、标准 `~/.gemini/` 目录）；GitHub Actions CI 在 `ubuntu-latest` 全绿；提供 `install.sh` |
| **macOS** | ✅ **跨平台支持** | 同样基于纯跨平台 Node.js 与 `~/.gemini/` 目录；提供 `install.sh`（欢迎 macOS 桌面端用户反馈） |
| **Node.js** | **免单独安装（或 ≥ 22.13）** | Antigravity 2.36+ 自带内置 Node 24（含 `node:sqlite`），零外部依赖开箱即用；若手动用系统 Node 运行则需 `≥ 22.13` |

---

## 快速安装

### 方式一：Windows `.exe` 安装版使用教程（Windows 推荐）

**安装前准备**
- 已安装 **Google Antigravity** 桌面版（`v2.36+`，已实测 `v2.37–v2.38`）
- **无需额外安装 Node.js**：Antigravity 内置 Node 24 运行时与 `node:sqlite`，直接开箱即用（若系统已有独立 Node.js 需为 `22.13+`）

**安装步骤**
1. **下载安装包**：前往 [GitHub Releases](https://github.com/weinibeer/antigravity-chat-manager/releases/latest) 下载 **`AntigravityChatManager-1.3.0-Setup.exe`**（由 GitHub Actions 从公开源码自动编译，可自行对照 `SHA256SUMS.txt` 校验哈希）。
2. **先完全退出 Antigravity** *（强烈建议）*：完全关闭桌面端 Antigravity，避免安装器修改 `config.json` 时与运行中的设置冲突。
3. **运行安装程序**：直接双击 **`AntigravityChatManager-1.3.0-Setup.exe`**（**全程无需管理员 UAC 权限**，兼容 Windows `AllSigned` PowerShell 策略）。
   - *SmartScreen 提示说明*：开源个人项目未购买商业 EV 签名，首次双击可能会弹出 Windows 提示「Windows 已保护你的电脑」，点击 **「更多信息」→「仍要运行」** 即可（也可改用下方免签名脚本安装版）。
4. **向导一路下一步**：
   - 勾选同意 MIT 协议（`I accept the agreement`）→ 可按需勾选「**同时安装反重力官方界面中文汉化**」（默认不勾选，来源 [`Antigravity-Chinese-Localization`](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization)）→ 点击 **Next** → **Install** → 等待自动配置完成 → 点击 **Finish**。
   - 安装器会自动完成以下操作：
     - 将插件安装到 `%USERPROFILE%\.gemini\config\plugins\antigravity-chat-manager`
     - 自动备份原配置为 `config.json.bak-antigravity-chat-manager`，并写入启用 `antigravity-chat-manager` 插件与 `antigravity-chat-manager/native` 右侧 Sidecar 面板
     - **中文用户名自动修复**：若当前 Windows 用户目录含中文/非 ASCII 字符，自动将 `%APPDATA%\Antigravity\bin\agy-node.cmd` 修复为纯 ASCII + `chcp 65001` 并锁定只读（保留 `.bak` 备份），彻底解决重启后 Sidecar `exit status 1` 闪退
     - 自动检测系统或 Antigravity 内置 Node 24 运行时
     - 注册标准 Windows 卸载入口到 **设置 → 应用 → 已安装的应用**
5. **启动 Antigravity 并打开插件（两大入口）**：
   - **左侧全局管理页**：点击 Antigravity 左侧栏 **Plugins → Antigravity Chat Manager**，进入宽屏分支管理视图。
   - **会话右侧辅助侧栏**：打开任意一条会话 → 点击顶部右侧 **`+`** → 选择 **Antigravity Chat Manager**（支持 **`⚡` 一键派生**、时间线历史截断分支、右键原地重命名、全项目正文搜索、对话快览、防压缩交接卡、一键导出 Markdown 与 **`···` → Antigravity 界面中文汉化**）。
   - 插件右上角可随时点击 **`EN / 中`** 实时切换中英文界面。

**覆盖升级与干净卸载**
- **升级新版**：直接双击新版 `AntigravityChatManager-x.y.z-Setup.exe` 覆盖安装即可，本地分支关系与笔记数据完全保留。
- **卸载插件**：打开 Windows **设置 → 应用 → 已安装的应用**，搜索 **`Antigravity Chat Manager`** 点击 **卸载**，然后重启 Antigravity 即可。卸载程序不会删除你保存在 `%USERPROFILE%\.gemini\antigravity\plugin_data\antigravity-chat-manager` 中的本地分支笔记数据。

> [!NOTE]
> **如果安装时忘记关闭 Antigravity 怎么办？**
> 为防止覆盖你正在使用的宿主配置，安装程序检测到 Antigravity 正在运行时会跳过自动改写 `config.json`。你可以重启 Antigravity 后在 **Customizations（自定义）→ Antigravity Chat Manager** 中手动确认开启；或者完全关闭 Antigravity 后重新双击跑一遍 `Setup.exe` 即可自动配齐。

### 方式二：跨平台一键脚本安装版（`installer.zip`）

从 [GitHub Releases](https://github.com/weinibeer/antigravity-chat-manager/releases/latest) 下载 **`AntigravityChatManager-1.3.0-installer.zip`** 并完整解压：

- **Windows**：直接双击 **`INSTALL.bat`**（卸载双击 **`UNINSTALL.bat`**，自动保留分支笔记；安装结束时可按提示选择是否同时汉化）。
- **macOS / Linux**：在解压目录执行：
  ```bash
  bash install.sh              # 如需同时汉化可加参数：bash install.sh --localize-zh
  # 如需卸载：bash uninstall.sh
  ```

安装完成后，**完全退出并重启一次 Google Antigravity** 即可使用。

### 方式三：标准插件 ZIP（`agy` CLI 安装）

从 [GitHub Releases](https://github.com/weinibeer/antigravity-chat-manager/releases/latest) 下载并解压 **`AntigravityChatManager-1.3.0-plugin.zip`**，在含 `plugin.json` 的目录中执行：

```powershell
# Windows 可先校验桌面进程 PATH 中的 Node 版本
.\scripts\check-runtime.cmd

agy plugin validate --strict .
agy plugin install .
agy plugin list
```

安装或升级后，请完全退出并重启 Antigravity。

> [!TIP]
> **启用会话右侧 `+` 侧栏面板：**
> 若重启后会话右侧未自动出现 **Antigravity Chat Manager** 入口，请在 `%USERPROFILE%\.gemini\config\config.json`（macOS/Linux 为 `~/.gemini/config/config.json`）的 `sidecars` 对象中加入 `"antigravity-chat-manager/native": { "enabled": true }`（保留原有其他键），再重启 Antigravity。详见 [官方 Sidecars 文档](https://antigravity.google/docs/sidecars/#user-configuration-configjson)。

### 方式四：从源码构建与打包

```bash
git clone https://github.com/weinibeer/antigravity-chat-manager.git
cd antigravity-chat-manager
npm ci
npm run build
npm run package
```

构建完成后会在 `release/` 同时生成 **`AntigravityChatManager-1.3.0-installer.zip`**（一键安装版）、**`AntigravityChatManager-1.3.0-plugin.zip`**（标准插件包）与 `SHA256SUMS.txt`。

---

## 快捷键一览

| 快捷键 | 功能 |
| --- | --- |
| `/` 或 `Ctrl+K` / `Cmd+K` | 聚焦搜索框 |
| `Ctrl+S` / `Cmd+S` | 保存当前分支笔记 |
| `1` / `2` / `3` | 快速切换 **会话列表 / 分支图 / 分支整理** |
| `f` | 打开 **创建分支** 弹窗（侧栏会话视图内） |
| `Esc` | 清空搜索 / 关闭菜单 / 窄屏返回列表 |
| `双击` 列表行或图谱节点 | 直接在 Antigravity 中打开该会话 |
| `Ctrl / Cmd + 滚轮` | 围绕光标缩放分支图 |
| `拖拽` 画布空白处 | 平滑平移分支图 |

---

## 架构与数据安全

```mermaid
flowchart LR
  subgraph Host["Google Antigravity 宿主"]
    Cat["conversation_summaries.db<br/>(只读 WAL 快照)"]
    LS["LanguageServerService RPC<br/>ForkConversation / UpdateAnnotations"]
    Logs["brain/*/transcript.jsonl<br/>(只读本地日志)"]
  end

  subgraph Plugin["Antigravity Chat Manager 插件"]
    MCP["MCP App 服务 (dist/server.cjs)<br/>左侧全局管理页"]
    SC["Sidecar Web UI (sidecars/native)<br/>会话右侧辅助侧栏"]
    DB["插件独立 SQLite 存储<br/>tree-v1.db + native-v1.db"]
  end

  Cat -.->|只读快照| MCP
  Cat -.->|只读快照| SC
  Logs -.->|本地搜索 / 导出 / Diff| SC
  SC -->|幂等派生 & 重命名 RPC| LS
  MCP <--> DB
  SC <--> DB
```

- **主应用目录绝对只读**：绝不改写或锁定 Antigravity 的 `conversation_summaries.db`；遇到活跃 WAL 时采用系统临时目录瞬时只读快照读取。
- **纯本地零额度消耗**：不调用任何 LLM API、不上传聊天内容、不消耗 Gemini / Codex 额度。
- **事务级数据安全**：所有分支关系、批量状态变更、撤销凭证与恢复导入均采用 SQLite 原子事务（`BEGIN IMMEDIATE`）、防循环校验与并发乐观锁令牌。
- **防重复派生保护**：原生派生请求通过本地操作日志（`native-v1.db`）做幂等预占，超时或连点不会重复创建孤儿分支。
- **汉化安全隔离**：界面汉化完全可选且需用户显式勾选确认，严格校对版本号与 `SHA256SUMS.txt`，自动保留 `app.asar.bak.<version>` 原版备份，随时可一键恢复。

## 开发与测试

```bash
npm ci          # 安装依赖
npm run build   # 使用 esbuild 构建 MCP Server、Sidecar 与单文件 UI
npm test        # 运行全部单元测试、事务测试、MCP、全文检索、汉化桥接与 Playwright UI 测试
npm run package # 跨平台生成发布 ZIP 与 SHA256 校验文件
```

## 致谢与上游项目声明

- **Antigravity 界面中文汉化**：本项目的可选一键汉化功能基于开源社区项目 [**antigravity-cn-community/Antigravity-Chinese-Localization**](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization)（MIT License，Copyright © 2026 `aabbWei` & `antigravity-cn-community` contributors）。本仓库与发行包**不包含**任何静态 `app.asar` 二进制，仅在用户主动确认后实时从上游 GitHub Releases 拉取对应版本补丁并校验 `SHA256SUMS.txt`。

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
