# Cluewell

把 Reddit / 论坛里看到的线索和点子存成卡片、按状态推进的**本地**小工具。不登录、不联网、数据只在本机。

界面 · REST API · API 文档，三合一：App 一打开，本机就起一个 `http://127.0.0.1:7788` 的服务，你可以用 `curl`、脚本、抓取程序往里面灌数据。

## 安装

### macOS（Apple 芯片）

```bash
curl -fsSL https://raw.githubusercontent.com/JonathanLing/cluewell/main/install.sh | bash
```

脚本会下载最新 dmg、挂载、把 Cluewell.app 拷到 `/Applications` 再卸载镜像。

手动装也行：下载 `Cluewell-<版本>-mac-arm64.dmg`，双击，把 Cluewell 拖进 Applications。

> 没有做代码签名。首次打开若提示「无法验证开发者」，右键点图标 → 打开。

### Windows

从 [Releases](https://github.com/JonathanLing/cluewell/releases) 下 `Cluewell-<版本>-win-x64-setup.exe`，双击安装；或下 `-portable.exe`，单文件免安装。

命令行静默安装：

```powershell
curl -L -o "$env:TEMP\cluewell.exe" https://github.com/JonathanLing/cluewell/releases/latest/download/Cluewell-1.0.0-win-x64-setup.exe
Start-Process "$env:TEMP\cluewell.exe" -ArgumentList "/S" -Wait
```

### Linux

下 `Cluewell-<版本>-linux-x86_64.AppImage`，`chmod +x` 后直接运行。

## 用起来

打开就是卡片列表：左侧色条表示状态，顶部搜索标题/摘要/标签，可按状态、标签筛。右上角「新建卡片」「导入」「导出」「API 文档」。

状态流转：待看 → 评估中 → 跟进中 → 已落地／已放弃。

## 接口

默认端口 `7788`（被占用会自动 +1，实际端口写在窗口标题里；菜单「文件 → 复制 API 地址」可复制）。完整说明在应用内「API 文档」或 `http://127.0.0.1:7788/docs`。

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

端点：`/api/health`、`/api/stats`、`/api/cards`（GET/POST）、`/api/cards/:id`（GET/PATCH/DELETE）、`/api/import`、`/api/tags`、`/api/statuses`、`/api/export`。

字段：`title`（必填）、`summary`、`takeaway`、`source`、`sourceUrl`、`tags`（数组或逗号分隔字符串）、`score`、`status`、`note`。

## 数据

`~/.cluewell/cluewell.json`（Windows：`C:\Users\<你>\.cluewell\cluewell.json`）。一个文件就是全部数据，复制即备份。菜单「文件 → 打开数据文件夹」直达。

从早期 Boon 版本升级会自动迁移 `~/.boon/boon.json`。

## 开发与打包

需要 Node 20+。

```bash
npm ci
npm start          # 开发模式直接跑 Electron
npm run dist:mac   # macOS：dmg + zip
npm run dist:win   # Windows：NSIS 安装包 + portable（macOS 上也能打）
npm run dist:linux # Linux：AppImage
```

产物在 `release/`。国内网络建议先设镜像：

```bash
export ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
export ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
```

不装本地环境也能出三平台安装包：打一个 tag 推上去，GitHub Actions 会自动在 macOS / Windows / Linux 三个 runner 上构建并挂到 Release：

```bash
git tag v1.0.0 && git push origin v1.0.0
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

接口只监听 `127.0.0.1`，局域网内其他设备访问不到，也没有鉴权——别改成 `0.0.0.0` 后放到公网。

## License

Apache-2.0