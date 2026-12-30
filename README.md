# Aeon 桌面端

Aeon 是一个基于 Electron、Vue 3 和 TypeScript 的即时通讯客户端。它通过 HTTP 和 WebSocket 连接 Spring Cloud 服务端，并用 SQLite 保存本地聊天数据。配套项目见 [Java 服务端](https://github.com/1zzzlw/IM-SpringCloud-Upgrade-) 和 [Flutter 移动端](https://github.com/1zzzlw/https---github.com-1zzzlw-IM_App)。

## 功能

- **即时通讯**支持单聊、群聊、引用回复、未读提醒、免打扰、在线状态及入退群通知。点击群成员头像可查看资料、加好友或打开私聊。
- **文件与语音**支持录音试听、图片与视频预览，以及文件分片上传、断点续传、秒传和群文件版本管理。
- **世界频道**支持发帖、正文搜索、最新与最热排序、评论采纳，以及从聊天生成动态草稿、在帖子里关联交流群和申请入群。
- **钱包与收藏**支持从动态打赏账单回到原帖、收藏聊天内容，以及查看和编辑笔记。
- **账号与外观**支持本地记住登录、同类设备互斥登录，以及 AI-Native 和瑞士风格的亮暗模式。AI 陪伴页提供聊天和模型连接设置。

## 开发与打包

需要 Node.js 22.21.x 和 npm 10.x。安装依赖时会为项目使用的 Electron 准备 SQLite 原生模块。

```bash
npm ci
npm run dev
```

| 命令 | 用途 |
| --- | --- |
| `npm run build` | 运行 ESLint、类型检查并生成构建产物 |
| `npm start` | 预览本地构建产物 |
| `npm run build:win` | 生成 Windows 安装包 |
| `npm run build:mac` | 生成 macOS 安装包 |
| `npm run build:linux` | 生成 Linux 安装包 |

### 后端接入

| 配置位置 | 用途 |
| --- | --- |
| [electron.vite.config.mjs](electron.vite.config.mjs) | 开发页面的 `/api` 代理，默认发往 `http://127.0.0.1:81` |
| [src/shared/backend.js](src/shared/backend.js) | 主进程 HTTP 地址，以及正式安装包的页面 HTTP 地址 |
| [src/main/websocket.js](src/main/websocket.js) | 开发和打包共用的 WebSocket 地址，部署前按服务端入口配置 `/ws` |

`npm start` 使用构建后的页面和未打包的主进程，HTTP 地址选择与正式安装包存在差别。部署后，附件下载使用服务端返回的文件 URL，客户端也需要能访问该地址。

## 界面预览

以下截图取自当前桌面端，使用演示账号和示例数据。

### 登录与快捷登录

<p>
  <img src="docs/screenshots/login.png" alt="Aeon 登录" width="280">
  <img src="docs/screenshots/quick-login.png" alt="Aeon 快捷登录" width="280">
  <img src="docs/screenshots/register.png" alt="Aeon 注册" width="280">
</p>

### 会话与联系人

![聊天会话](docs/screenshots/chat.png)

![联系人](docs/screenshots/contacts.png)

### 世界频道

![世界频道与帖子搜索](docs/screenshots/world-channel.png)

### 收藏与笔记

![全部收藏](docs/screenshots/collections.png)

![笔记](docs/screenshots/notes.png)

### 钱包与设置

![钱包](docs/screenshots/wallet.png)

![账号与外观设置](docs/screenshots/settings.png)

## 更多文档

- [代码检查与回归测试](docs/代码检查与回归测试.md)
- [语音录制与音频消息](docs/语音录制与音频消息.md)
- [本机账号与快捷登录](docs/本机账号与快捷登录.md)
- [未读消息与免打扰](docs/未读消息与免打扰.md)
- [账号设置与个人动态主页](docs/账号设置与个人动态主页.md)
- [历史技术复盘](docs/技术复盘.md)
