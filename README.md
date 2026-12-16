# mercurius-web

**English** | [Русский](README.ru.md) | [中文](README.cn.md)

The web app of your own [Mercurius](https://github.com/opencck/mercurius) agent: the same as the desktop client, in a
browser, as an installable PWA, and as a Telegram Mini App. It opens on the agent's own address.

## Sign in

- **In a browser:** on the server run `docker compose exec app php bin/desktop-code.php` and paste the `mdc1.` line it
  prints (valid 10 minutes, once).
- **In Telegram:** open the app with the bot's menu button. Telegram vouches for your account; the agent owner gets
  in at once, a member's browser waits for the agent owner's approval.

A link under an answer in a messenger opens the steps of that run: `?run=<run>&step=<step>`, or `startapp=run_<run>_<step>`
in Telegram. It carries numbers only; the agent decides who may see them.

The browser makes its own device key with WebCrypto. The private key cannot be exported: it stays in the browser
(IndexedDB) and only signs. **Sign out** deletes it; the agent owner disconnects a device in `/machine`.

## How it is served

The agent's core forwards only the app's files (`/`, `/assets/*`, the manifest, the service worker, icons) to this
container and adds the security headers itself (a strict Content Security Policy; framing only by Telegram Web). The
service worker caches only the app's own files and never touches the agent's other paths. Nothing is loaded from other
sites: no Telegram script, fonts and icons are bundled.

## Run

It is a service of the Mercurius instance, profile `web`, on by default (`COMPOSE_PROFILES=web`). Develop:

```
npm ci
npm run dev
npm run check    # types, ESLint, tests
npm run build
```

The protocol, the state, the shell with its settings and the safe render of answers come from
[mercurius-ui](https://github.com/opencck/mercurius-ui), pinned by commit; this app adds only the browser's key, its
socket and its views. Language, theme and view are kept on the device and apply on the sign-in screen too (English
and dark until you choose). A link in an answer opens only after you confirm it; a picture shows only when it is a
file of the chat.

## License

MIT — see [LICENSE](LICENSE).
