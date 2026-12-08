# Boon 桌面版（Electron）

把 Reddit / 论坛里看到的点子存成卡片、按状态推进的一个本地小工具。
**不登录、不上网、数据只在你自己的电脑上。**

同一套代码可以打出 macOS、Windows、Linux 三个版本。

## 安装

| 平台 | 文件 | 说明 |
| --- | --- | --- |
| macOS（Apple 芯片） | `Boon-1.0.0-mac-arm64.dmg` | 打开后把 Boon 拖进 Applications |
| Windows 64 位 | `Boon-1.0.0-win-x64.exe` | 安装版，可选安装目录、建桌面快捷方式 |
| Windows 免安装 | `Boon-1.0.0-win-x64-portable.exe` | 单文件，双击即用，可放 U 盘 |

> 这两个包没有做代码签名（没有花钱买证书）。macOS 首次打开如果提示「无法验证开发者」，右键点图标 → 打开；Windows 如果弹 SmartScreen，点「更多信息 → 仍要运行」。

## 用起来

打开就是一个窗口，里面是卡片列表：左侧色条表示状态，顶部可以搜标题/摘要/标签，也可以按状态、标签筛。右上角「新建卡片」「导入」「导出」「API 文档」。

状态流转：待看 → 评估中 → 跟进中 → 已落地／已放弃。

## 让 AI 每天帮你收集

应用右上角「AI 抓取」页会按你当前端口和已有标签，现生成一段提示词，分三种交付方式：

| 工具 | 方式 | 说明 |
| --- | --- | --- |
| Claude Code / Cursor Agent | 全自动 | 本机进程能访问 `127.0.0.1`，抓完直接 POST 进库，配 crontab 每天跑 |
| WorkBuddy（桌面版） | 半自动 | 把 JSON 写进 `~/.cluewell/inbox/`，Cluewell 自动收走 |
| 豆包 / 云端定时任务 | 手动 | 云端够不到本机端口，让它输出 JSON，粘进「导入」 |

写入默认去重（`sourceUrl` 或 `title` 相同即跳过），所以定时任务反复跑不会堆重复卡片，接口会返回 `imported` / `skipped`。

## 接口

窗口打开的同时，本机就起了一个 HTTP 服务，默认 `http://127.0.0.1:7788`（被占用会自动 +1，实际端口写在窗口标题里，菜单「文件 → 复制 API 地址」可直接复制）。

```bash
# 新建一张卡
curl -X POST http://127.0.0.1:7788/api/cards \
  -H "Content-Type: application/json" \
  -d '{"title":"给宠物医院做排队叫号","source":"r/smallbusiness","tags":"工具,实体"}'

# 批量导入
curl -X POST http://127.0.0.1:7788/api/import \
  -H "Content-Type: application/json" \
  -d '{"cards":[{"title":"点子 A"},{"title":"点子 B"}]}'

# 按状态查
curl "http://127.0.0.1:7788/api/cards?status=reviewing"
```

其余端点：`/api/health`、`/api/stats`、`/api/cards/:id`（GET/PATCH/DELETE）、`/api/tags`、`/api/export`。
完整字段表和示例在应用内「API 文档」，或浏览器打开 `http://127.0.0.1:7788/docs`。

## 数据在哪

`~/.boon/boon.json`（Windows：`C:\Users\你的名字\.boon\boon.json`）。

- **备份**：复制这一个文件。
- **迁移**：拷到新机器同一位置。
- **和命令行版共用**：桌面版和 `node server.js` 读的是同一份数据，可以随时切换。

菜单「文件 → 打开数据文件夹」直达。

## 自己打包

```bash
npm install
npm run dist:mac     # 出 dmg + zip（Apple 芯片）
npm run dist:win     # 出 NSIS 安装包 + portable（可在这台 mac 上直接打）
npm run dist:linux   # 出 AppImage
```

`npm start` 是开发模式直接跑。

产物在 `release/`。国内网络建议先设镜像：

```bash
export ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
export ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
```

## 结构

```
main.js              主进程：起服务、建窗口、原生菜单、外链走系统浏览器
server.js            内置 HTTP 服务（零依赖）：REST API + 静态托管 + JSON 存储
public/index.html    卡片管理界面
public/app.js        前端逻辑
public/docs.html     API 文档页
build/               三平台图标
```

接口只监听 `127.0.0.1`，同一局域网的其他设备访问不到，也没有任何鉴权——别改成 `0.0.0.0` 后放到公网。