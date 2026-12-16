# mercurius-web

[English](README.md) | [Русский](README.ru.md) | **中文**

你自己的 [Mercurius](https://github.com/opencck/mercurius) 智能体的网页应用：与桌面客户端相同，可在浏览器中使用，可作为可安装的 PWA，也可作为 Telegram Mini App。它在智能体自己的地址上打开。

## 登录

- **在浏览器中：** 在服务器上运行 `docker compose exec app php bin/desktop-code.php`，粘贴它打印的 `mdc1.` 行（10 分钟内有效，只能使用一次）。
- **在 Telegram 中：** 通过机器人的菜单按钮打开应用。Telegram 会证明你的账户；智能体所有者立即进入，成员的浏览器需等待智能体所有者批准。

通讯工具中回答下方的链接会打开该次运行的步骤：`?run=<运行>&step=<步骤>`，在 Telegram 中为 `startapp=run_<运行>_<步骤>`。链接只含编号；谁可以查看由智能体决定。

浏览器使用 WebCrypto 生成自己的设备密钥。私钥无法导出：它保存在浏览器（IndexedDB）中，只用于签名。**退出** 会删除它；智能体所有者可在 `/machine` 中断开设备。

## 如何提供

智能体内核只把应用的文件（`/`、`/assets/*`、清单、service worker、图标）转发给此容器，并自行设置安全头（严格的内容安全策略；只允许 Telegram Web 嵌入框架）。Service worker 只缓存应用自己的文件，不触碰智能体的其他路径。不从其他网站加载任何内容：没有 Telegram 脚本，字体和图标已打包。

## 运行

它是 Mercurius 实例的一个服务，配置文件 `web`，默认启用（`COMPOSE_PROFILES=web`）。开发：

```
npm ci
npm run dev
npm run check    # 类型、ESLint、测试
npm run build
```

协议、状态、带设置的外壳以及回答的安全渲染来自 [mercurius-ui](https://github.com/opencck/mercurius-ui)，按提交固定；
本应用只提供浏览器的密钥、套接字和视图。语言、主题和视图保存在设备上，在登录界面就已生效（在你选择之前为英文和深色）。
回答中的链接只有在你确认后才会打开；图片只有在是聊天中的文件时才会显示。

## 许可证

MIT——见 [LICENSE](LICENSE)。
