'use strict';
/**
 * Cluewell 桌面壳（Electron）
 * 主进程启动内置 HTTP 服务，再用窗口加载它 —— 界面、API、文档三合一。
 */
const { app, BrowserWindow, Menu, dialog, shell, clipboard } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { start } = require('./server');

const APP_TITLE = 'Cluewell · 商机卡片';
let win = null;
let srv = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac
      ? [{
          label: 'Cluewell',
          submenu: [
            { role: 'about', label: '关于 Cluewell' },
            { type: 'separator' },
            { role: 'hide', label: '隐藏 Cluewell' },
            { role: 'hideOthers', label: '隐藏其他' },
            { role: 'unhide', label: '全部显示' },
            { type: 'separator' },
            { role: 'quit', label: '退出 Cluewell' }
          ]
        }]
      : []),
    {
      label: '文件',
      submenu: [
        {
          label: '打开数据文件夹',
          click: () => {
            if (srv) shell.openPath(path.dirname(srv.dataFile));
          }
        },
        {
          label: '复制 API 地址',
          click: () => {
            if (srv) clipboard.writeText(srv.url + '/api');
          }
        },
        {
          label: '在浏览器中查看 API 文档',
          click: () => {
            if (srv) shell.openExternal(srv.url + '/docs');
          }
        },
        { type: 'separator' },
        ...(isMac ? [] : [{ role: 'quit', label: '退出' }])
      ]
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' }
      ]
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新加载' },
        { role: 'forceReload', label: '强制重新加载' },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' },
        { role: 'toggleDevTools', label: '开发者工具' }
      ]
    },
    {
      label: '帮助',
      submenu: [
        {
          label: '关于作者 / 联系我',
          click: () => {
            if (srv) shell.openExternal(srv.url + '/about');
          }
        },
        {
          label: '接口说明',
          click: () => {
            if (srv) shell.openExternal(srv.url + '/docs');
          }
        }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function boot() {
  // 数据统一放 ~/.cluewell，桌面版与命令行版共用同一份
  try {
    const want = Number(process.env.CLUEWELL_PORT) || 7788;
    srv = await start(want, { quiet: true });
  } catch (err) {
    dialog.showErrorBox('Cluewell 启动失败', '端口被占用或权限不足：' + err.message);
    app.quit();
    return;
  }

  buildMenu();

  win = new BrowserWindow({
    width: 1280,
    height: 880,
    minWidth: 940,
    minHeight: 600,
    title: APP_TITLE,
    backgroundColor: '#faf7f2',
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });

  win.once('ready-to-show', () => win.show());
  win.loadURL(srv.url);
  win.on('closed', () => { win = null; });

  // 外链一律走系统浏览器，不在应用内开新窗
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(srv.url)) {
      e.preventDefault();
      shell.openExternal(url);
    }
  });
}

app.whenReady().then(boot);

app.on('window-all-closed', () => app.quit());

app.on('before-quit', () => {
  if (srv && srv.server) {
    try { srv.server.close(); } catch (e) {}
  }
});

app.on('activate', () => {
  if (win) win.focus();
});