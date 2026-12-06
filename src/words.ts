import { addWords } from '@opencck/mercurius-ui';

// Words of the web app on top of the shared ones of mercurius-ui.
addWords({
  en: {
    webHint: 'Paste the line printed by docker compose exec app php bin/desktop-code.php on the server. In Telegram, open the app from the bot\'s menu button instead.',
    waiting: 'This browser waits for the owner of the agent to approve it. Keep the page open.',
    miniAppSigningIn: 'Signing in with your Telegram account…',
    'error.otherAgent': 'This code is for another agent: open the address it names.',
    'error.used': 'This sign-in was already used. Open the app from the bot again.',
    'error.expired': 'This sign-in is too old. Open the app from the bot again.',
    'error.unknown': 'The agent does not know your Telegram account: write to the bot first and wait for the owner.',
    'error.too_many': 'Too many attempts. Try again in a minute.',
    'error.network': 'The agent cannot be reached.',
    'error.signature': 'Telegram\'s signature did not check out.',
  },
  ru: {
    webHint: 'Вставьте строку, которую напечатала команда docker compose exec app php bin/desktop-code.php на сервере. В Telegram откройте приложение кнопкой меню бота.',
    waiting: 'Этот браузер ждёт одобрения владельца агента. Не закрывайте страницу.',
    miniAppSigningIn: 'Вход через ваш аккаунт Telegram…',
    'error.otherAgent': 'Этот код для другого агента: откройте адрес, который в нём указан.',
    'error.used': 'Этот вход уже использован. Откройте приложение из бота ещё раз.',
    'error.expired': 'Вход устарел. Откройте приложение из бота ещё раз.',
    'error.unknown': 'Агент не знает ваш аккаунт Telegram: сначала напишите боту и дождитесь владельца.',
    'error.too_many': 'Слишком много попыток. Повторите через минуту.',
    'error.network': 'Агент недоступен.',
    'error.signature': 'Подпись Telegram не сошлась.',
  },
  zh: {
    webHint: '粘贴服务器上 docker compose exec app php bin/desktop-code.php 打印的那一行。在 Telegram 中，请通过机器人的菜单按钮打开应用。',
    waiting: '此浏览器正在等待代理所有者批准。请保持页面打开。',
    miniAppSigningIn: '正在使用你的 Telegram 账户登录…',
    'error.otherAgent': '此代码属于另一个代理：请打开代码中给出的地址。',
    'error.used': '此登录已被使用。请从机器人中再次打开应用。',
    'error.expired': '此登录已过期。请从机器人中再次打开应用。',
    'error.unknown': '代理不认识你的 Telegram 账户：请先给机器人发消息并等待所有者。',
    'error.too_many': '尝试次数过多。请一分钟后再试。',
    'error.network': '无法连接到代理。',
    'error.signature': 'Telegram 的签名校验失败。',
  },
});
