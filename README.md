# Cluewell

把 Reddit / 论坛里看到的点子存成卡片、按状态推进的一个本地小工具。
**不登录、不上网、数据只在你自己的电脑上。**

同一套代码可以打出 macOS、Windows、Linux 三个版本。

> **⬇️ [下载 Cluewell 1.2.4](https://github.com/JonathanLing/cluewell/releases/latest)** — macOS（Apple 芯片 / Intel）· Windows（安装版 / 免安装）· Linux

## 下载

最新版见 [Releases](https://github.com/JonathanLing/cluewell/releases/latest)，点 Assets 里的文件即可下载；也可以直接用下面的直链：

| 平台 | 直接下载 | 说明 |
| --- | --- | --- |
| macOS（Apple 芯片） | [Cluewell-1.2.4-mac-arm64.dmg](https://github.com/JonathanLing/cluewell/releases/download/v1.2.4/Cluewell-1.2.4-mac-arm64.dmg) | 打开后把 Cluewell 拖进 Applications |
| macOS（Intel） | [Cluewell-1.2.4-mac-x64.dmg](https://github.com/JonathanLing/cluewell/releases/download/v1.2.4/Cluewell-1.2.4-mac-x64.dmg) | 同上 |
| Windows 64 位 | [Cluewell-1.2.4-win-x64-setup.exe](https://github.com/JonathanLing/cluewell/releases/download/v1.2.4/Cluewell-1.2.4-win-x64-setup.exe) | 安装版，可选安装目录、建桌面快捷方式 |
| Windows 免安装 | [Cluewell-1.2.4-win-x64-portable.exe](https://github.com/JonathanLing/cluewell/releases/download/v1.2.4/Cluewell-1.2.4-win-x64-portable.exe) | 单文件，双击即用，可放 U 盘 |
| Linux | [Cluewell-1.2.4-linux-x86_64.AppImage](https://github.com/JonathanLing/cluewell/releases/download/v1.2.4/Cluewell-1.2.4-linux-x86_64.AppImage) | `chmod +x` 后直接运行 |

macOS 用户可以一行装（会自动取最新 Release 并放进 `/Applications`）：

```bash
curl -fsSL https://raw.githubusercontent.com/JonathanLing/cluewell/main/install.sh | bash
```

> **macOS 提示「已损坏」或「无法验证开发者」**：安装包做过 ad-hoc 签名（免费方案），但没有 Apple 开发者证书，所以首次打开仍可能被系统拦住。任选一种：
> - 右键点 Cluewell 图标 → 打开（多数情况到此就好了）
> - 还是被拦，执行一次：`xattr -dr com.apple.quarantine /Applications/Cluewell.app`
> - 或者用上面的一行安装脚本，它会自动把隔离标记清掉
>
> Windows 如果弹 SmartScreen，点「更多信息 → 仍要运行」。

## 功能介绍

https://github.com/user-attachments/assets/4eed6733-ca02-479e-b2eb-8832b43b9d36

33 秒看完：卡片列表与状态筛选、左侧关注关键词与接收目录、批量删除、AI 抓取提示词。

## 用起来

打开就是一个窗口，里面是卡片列表：左侧色条表示状态，顶部可以搜标题/摘要/标签，也可以按状态、标签筛。右上角「新建卡片」「导入」「导出」「AI 抓取」「API 文档」。

状态流转：待看 → 评估中 → 跟进中 → 已落地／已放弃。

右上角「关于」是联系作者页：当前版本号、官网 `unidevsoft.com.cn`、邮箱 `lingsenqiang@unidevsoft.com.cn`，链接点击直接用系统浏览器 / 邮件程序打开。

左侧是导航栏：**状态筛选**（全部／待看／评估中／跟进中／已落地／已放弃，带数量）、标签、**关注关键词**、**接收目录**。

右侧是卡片列表，右上角可切「最新／热度」。

**批量操作**：每张卡片左上角有勾选框，勾一张后底部会浮出操作条，可以「全选当前筛选结果 / 取消 / 删除」。`⌘A`（Windows 为 `Ctrl+A`）全选当前列表，`Esc` 取消选择。也可以直接调接口 `POST /api/cards/batch-delete`，传 `ids` 数组或 `status`。

**关注关键词**：在左侧「关注关键词 → 编辑」里一行一个写下来，AI 抓取生成的提示词会带上它们，让 AI 照这些方向去找内容。

## 让 AI 每天帮你收集

所有 AI 统一走**同一个接收目录**（默认 `~/.cluewell/inbox/`，可在左侧「接收目录 → 修改」改成任意路径，支持 `~` 开头，改完立即重新监听）：

```
~/.cluewell/inbox/          Windows: C:\Users\你的名字\.cluewell\inbox\
```

把 JSON 文件丢进去即可。**软件启动时会先扫一遍这个目录**，运行期间再放进去也会立刻被处理（另有 4 秒兜底轮询）。入库按 `sourceUrl` 与 `title` 去重，**处理成功就把文件删掉**，不需要你清理；解析失败的文件会改名成 `error-时间戳-原文件名` 留在原地，不会反复重试。

格式就两种，随便哪种都行：

```json
{"cards": [{"title": "给宠物医院做排队叫号", "sourceUrl": "https://reddit.com/x"}]}
```

```json
[{"title": "给宠物医院做排队叫号", "sourceUrl": "https://reddit.com/x"}]
```

应用右上角「AI 抓取」页会按你当前的接收目录、端口和已有标签现生成提示词：

| 工具 | 方式 | 说明 |
| --- | --- | --- |
| Claude Code / Cursor Agent / 任意脚本 | 全自动 | 本机能写文件，直接写 `~/.cluewell/inbox/2026-12-09-193045.json`（日期加时分秒，一天多次互不覆盖），配 crontab 每天跑 |
| WorkBuddy（桌面版） | 全自动 | 同上，写文件即可 |
| 豆包 / 云端定时任务 | 手动 | 云端写不到本机目录，让它只输出 JSON，存成 `.json` 丢进接收目录，或粘进「导入」 |

## 接口

窗口打开的同时，本机就起了一个 HTTP 服务，默认 `http://127.0.0.1:7788`（被占用会自动 +1，实际端口写在窗口标题里，菜单「文件 → 复制 API 地址」可直接复制）。

```bash
# 新建一张卡
curl -X POST http://127.0.0.1:7788/api/cards \
  -H "Content-Type: application/json" \
  -d '{"title":"给宠物医院做排队叫号","source":"r/smallbusiness","tags":"工具,实体"}'

# 批量导入（默认去重，返回 imported / skipped）
curl -X POST http://127.0.0.1:7788/api/import \
  -H "Content-Type: application/json" \
  -d '{"cards":[{"title":"点子 A"},{"title":"点子 B"}]}'

# 批量删除
curl -X POST http://127.0.0.1:7788/api/cards/batch-delete \
  -H "Content-Type: application/json" \
  -d '{"ids":[3,7,12]}'

# 接收目录在哪、有没有待处理的文件
curl http://127.0.0.1:7788/api/inbox
```

其余端点：`/api/health`、`/api/stats`、`/api/cards`（可按 `q` / `status` / `tag` / `sourceUrl` 过滤）、`/api/cards/:id`（GET/PATCH/DELETE）、`/api/tags`、`/api/statuses`、`/api/settings`（GET/PATCH：接收目录与关键词）、`/api/guide`、`/api/export`。
完整字段表和示例在应用内「API 文档」，或浏览器打开 `http://127.0.0.1:7788/docs`。

## 数据在哪

`~/.cluewell/cluewell.json`（Windows：`C:\Users\你的名字\.cluewell\cluewell.json`），接收目录是它旁边的 `inbox/`。

- **备份**：复制这一个文件。
- **迁移**：拷到新机器同一位置。
- **从旧版升级**：如果之前用的是 Boon，首次启动会自动把 `~/.boon/boon.json` 迁过来。
- **和命令行版共用**：桌面版和 `node server.js` 读的是同一份数据，可以随时切换。

菜单「文件 → 打开数据文件夹」直达。

## 自己打包

```bash
npm install
npm run dist:mac     # 出 dmg + zip
npm run dist:win     # 出 NSIS 安装包 + portable（可在这台 mac 上直接打）
npm run dist:linux   # 出 AppImage
```

`npm start` 是开发模式直接跑。

产物在 `release/`。国内网络建议先设镜像：

```bash
export ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
export ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
```

推一个 `v*` tag 就会触发 GitHub Actions 打三平台并在 Release 里发布产物。

## 结构

```
main.js              主进程：起服务、建窗口、原生菜单、外链走系统浏览器
server.js            内置 HTTP 服务（零依赖）：REST API + 接收目录监听 + 静态托管 + JSON 存储
public/index.html    卡片管理界面
public/app.js        前端逻辑
public/collect.html  AI 抓取提示词生成页
public/docs.html     API 文档页
public/about.html    关于 / 联系作者（版本号、官网、邮箱）
build/               三平台图标
```

接口只监听 `127.0.0.1`，同一局域网的其他设备访问不到，也没有任何鉴权——别改成 `0.0.0.0` 后放到公网。

