<script setup lang="ts">
import { computed, onMounted, onUnmounted, provide, ref, shallowRef, watch } from 'vue';
import UApp from '@nuxt/ui/components/App.vue';
import UAlert from '@nuxt/ui/components/Alert.vue';
import UButton from '@nuxt/ui/components/Button.vue';
import { AppShell, CAPABILITIES, ChatScreen, ConsoleScreen, LinkConfirm, ManageScreen, NoticeBar, NoticeSettings, SignIn, t, TelegramSignIn, useLinkConfirm, useSettings } from '@opencck/mercurius-ui';
import type { ShellMode } from '@opencck/mercurius-ui';
import {
  canGoBack, clearDrafts, createAppWindow, createBotLogin, createImages, createSession, goBack, hasUnsaved, oidcResult, startOidc, takeLoginResult, NOTICE_SETTINGS, titleWith, unreadAll, unreadOfProject, useBack, watchNotices,
  webWindowHost, type AppWindow, type BotLogin, type LoginCode, type Session,
} from '@opencck/mercurius-ui/app';
import { parseInvite, type FileRef } from '@opencck/mercurius-ui/protocol';
import type { Capabilities } from '@opencck/mercurius-ui/carrier';
import { loginWays, webCapabilities } from './capabilities.js';
import { originFetch, originPut, originStream } from './files.js';
import { deviceName, entranceOf, newDevice, webDial } from './identity.js';
import { clear, clearOffline, load, offlineStore, save, savePending, takePending, type Saved } from './keystore.js';
import type { OfflineStore } from '@opencck/mercurius-ui/app';
import { askCode, initDataSlot, takeInitData } from './miniapp.js';
import { badge, permissionOf, pressedChat, showNotice, watchFocus } from './notices.js';
import { addressRun, forgetRun, startRunOf } from './start-run.js';
import { inTelegram, launchOf, miniAppBridge, startChatOf, startMiniApp, tabLaunch, telegramUserOf } from './telegram.js';
import { watchUpdates } from './update.js';

// The web app: the shared shell, chat view, settings, protocol and state of mercurius-ui over this browser as a chat
// device; this page brings the key of the device, the link, and the way files go to and from the agent's origin.
// spec: brief/client-app.md#носители-и-возможности (main repository)
// spec: brief/connections.md#веб-приложение (main repository)
const origin = location.origin;
const entrance = entranceOf(origin);
const settings = useSettings();
/** the build of the web app: the version of the instance it came with (WEB_VERSION of the image), shown in the settings */
const version: string = typeof import.meta.env.VITE_APP_VERSION === 'string' && import.meta.env.VITE_APP_VERSION !== '' ? import.meta.env.VITE_APP_VERSION : 'dev';

// the Telegram launch of this page: its theme first, then the signed initData taken from the address at once; a
// refused saved key signs in anew with it, once
const telegramLaunch = launchOf(location);
const initData = takeInitData(location, history);
// the page runs in a Telegram client: only then is it a Mini App (a fragment alone can come with any link)
// a reload of the Mini App (an update of the app) has no fragment any more: the launch of this tab stands for it
const sessionStore = ((): Storage | null => {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
})();
const miniAppLaunch = inTelegram(window, document.referrer) ? tabLaunch(initData === null ? null : telegramLaunch, sessionStore) : null;
const telegram = miniAppLaunch !== null;
// the chat a link of the bot named (start_param of the initData); forgotten once the chat view used it
const startChat = ref(telegram ? startChatOf(initData) : null);
// the run or the tab of the browser a link in a messenger named, in the Mini App or in the address
const startRun = ref(telegram ? startRunOf(initData) : addressRun(location.search, sessionStore));
function startedRun(): void {
  startRun.value = null;
  forgetRun(sessionStore);
}
const launch = initDataSlot(initData);
// a return from Telegram OpenID Connect: its number, taken from the address at once
const loginResult = takeLoginResult(location, history);
// what the agent offers is known once it answered: until then (and on any error) nothing of it
const capabilities = ref<Capabilities>(webCapabilities({ miniApp: telegram, oidc: false, notifications: permissionOf(window) !== 'none' }));
provide(CAPABILITIES, capabilities);

const signedIn = ref(false);
const waiting = ref(false);
const busy = ref('');
const signInNotice = ref('');
// spec: brief/client-app.md#окна-приложения (main repository) — this page is a window of the app: the first one, or
// another one opened from a menu (`?window=<id>`, kept in the address); not in the Mini App
const windowHost = telegram ? null : webWindowHost();
const windowQuery = windowHost === null || windowHost.id === 'main' ? '' : '?window=' + windowHost.id;
const win = shallowRef<AppWindow | null>(null);

/** a shortcut of the manifest opens the app in a view (`?view=console`); the address is cleaned right away */
function startMode(): ShellMode {
  const query = new URLSearchParams(location.search);
  const asked = query.get('view');
  if (asked !== null || query.has('run') || query.has('tab')) {
    history.replaceState(null, '', '/' + windowQuery + location.hash);
  }
  const view = asked === 'console' || asked === 'manage' || asked === 'chat' ? asked : settings.state.view;
  // a run or a tab of the browser is shown over the chats or the consoles
  return view === 'manage' && startRun.value !== null ? 'chat' : view;
}
const mode = ref<ShellMode>(startMode());
/** a new version waits: the way to take it, after the person agreed */
const takeUpdate = shallowRef<(() => void) | null>(null);
const session = shallowRef<Session | null>(null);
/** the sign-in through the bot, with the key it was started for; null — the agent does not offer it */
const bot = shallowRef<BotLogin | null>(null);
const oidcOn = ref(false);
let ways = { bot: false, oidc: false };

const images = createImages((chat, file) => session.value!.fileUrl(chat, file), originFetch(origin), undefined,
  async (chat, file) => originStream(origin, await session.value!.streamUrl(chat, file)));
const agent = computed(() => session.value?.agent.value ?? null);
// spec: brief/client-app.md#уведомления-и-отметки (main repository) — what came while the person looks at another window
const permission = ref(telegram ? 'none' as const : permissionOf(window));
const focus = watchFocus({ hasFocus: () => document.hasFocus(), addEventListener: (k, fn) => window.addEventListener(k, fn), removeEventListener: (k, fn) => window.removeEventListener(k, fn) }, navigator.locks ?? null, () => session.value?.seen());
const unread = computed(() => unreadAll(agent.value));
watch(unread, (n) => {
  document.title = titleWith(n, 'Mercurius');
});
// the icon of the installed app tells of the project chosen in the window
watch(() => unreadOfProject(agent.value, win.value?.self.value.project ?? null), n => badge(navigator, n));
async function allowNotices(): Promise<void> {
  await Notification.requestPermission().catch(() => undefined);
  permission.value = permissionOf(window);
}
function openNoticed(chat: string): void {
  window.focus();
  mode.value = 'chat';
  startChat.value = chat;
}
const onWorkerMessage = (e: MessageEvent): void => {
  const chat = pressedChat(e.data);
  if (chat !== null) {
    openNoticed(chat);
  }
};
const stopNotices = watchNotices(agent, (n) => {
  // the first window tells, and only while no window of the app is looked at
  if (permission.value !== 'granted' || win.value?.main === false) {
    return;
  }
  void focus.anywhere().then(async (looked) => {
    if (!looked) {
      await showNotice(n, {
        create: (title, options) => new Notification(title, options),
        worker: async () => await navigator.serviceWorker.getRegistration() ?? null,
      }, openNoticed);
    }
  });
}, () => ({ card: t('noticeCard'), finished: t('noticeFinished'), file: t('noticeFile'), agent: 'Mercurius' }), { wants: kind => settings.state[NOTICE_SETTINGS[kind]] === 'on' });
const shellState = computed(() => (agent.value === null ? 'connecting' : agent.value.connection));

/** the store of the session for work without the network: cleared through it, so it writes nothing after */
let offline: OfflineStore | null = null;

/** Connects the device; a code — the first time, the device is saved once the agent let it in. */
function connect(d: Saved, code?: string): void {
  let enroll = code;
  signedIn.value = true;
  if (code !== undefined) {
    // a new device starts with nothing kept; IndexedDB runs this before the session reads its store
    void clearOffline();
  }
  offline = offlineStore();
  const s = createSession({
    server: origin,
    looks: focus.looks,
    putFile: originPut(origin),
    offline,
    dial: webDial(d, () => enroll, (ready) => {
      s.usePolicy(ready.policy);
      if (enroll !== undefined) {
        enroll = undefined;
        void save(d);
      }
    }),
    onState: (next) => {
      // a device that waits for the owner's card: the agent closes the link on the decision, the next one is served
      waiting.value = next === 'pending';
      if (next === 'refused') {
        void forget(t('state.refused')).then(async () => {
          const once = launch.take();
          if (once !== null) {
            signInNotice.value = '';
            await miniApp(once);
          }
        });
      }
    },
  });
  session.value = s;
  win.value?.dispose();
  win.value = windowHost === null ? null : createAppWindow({ session: s, host: windowHost, view: mode.value === 'console' ? 'console' : 'chat' });
  s.start(entrance);
}

// a window other than the first opens in the view kept for it
watch(() => win.value?.self.value.view, (view) => {
  if (view !== undefined && win.value?.main === false && mode.value !== 'manage' && view !== mode.value) {
    mode.value = view;
  }
});

async function forget(why = ''): Promise<void> {
  session.value?.stop();
  session.value = null;
  win.value?.dispose();
  win.value = null;
  images.clear();
  // drafts stay with the person who wrote them: the next one on this browser does not read them
  clearDrafts();
  signedIn.value = false;
  waiting.value = false;
  signInNotice.value = why;
  // the key the bot way was started with went to the device that is gone: the next sign-in gets a new one
  bot.value?.cancel();
  bot.value = null;
  await clear();
  await offline?.clear();
  offline = null;
  await clearOffline();
  void offerTelegram();
}

/** Enters with a code of a sign-in through Telegram, for the key it was asked with. */
function enter(device: Saved, got: LoginCode): void {
  connect({ ...device, serverKey: got.serverKey }, got.code);
}

/** The ways through Telegram on the sign-in screen: a new key for each, made here, never sent. */
async function offerTelegram(): Promise<void> {
  oidcOn.value = ways.oidc;
  if (ways.bot && bot.value === null) {
    const fresh = await newDevice('');
    bot.value = createBotLogin({ origin, publicPem: fresh.publicPem, device: deviceName(navigator.userAgent), onCode: got => enter(fresh, got) });
  }
}

/** Telegram OpenID Connect: the key waits in the store while the browser is at Telegram; an error key — not started. */
async function oidc(): Promise<string | null> {
  const fresh = await newDevice('');
  const url = await startOidc(origin, fresh.publicPem);
  if (!url.startsWith('https://')) {
    return url;
  }
  await savePending(fresh);
  location.assign(url);
  return null;
}

/** The browser came back from Telegram: the code for the key that waited, once; the key is gone either way. */
async function oidcReturn(result: string): Promise<void> {
  busy.value = t('login.signingIn');
  try {
    const pending = await takePending();
    if (pending === null) {
      signInNotice.value = t('error.expired');
      return;
    }
    const got = await oidcResult(origin, result);
    if (typeof got === 'string') {
      signInNotice.value = t('error.' + got);
      return;
    }
    enter(pending, got);
  } finally {
    busy.value = '';
  }
}

async function signIn(_address: string, line: string): Promise<string | null> {
  const invite = parseInvite(line);
  if (invite === null) {
    return 'code';
  }
  if (new URL(invite.server).origin !== origin) {
    return 'otherAgent';
  }
  connect(await newDevice(invite.serverKey), invite.code);
  return null;
}

async function miniApp(initData: string): Promise<void> {
  busy.value = t('miniAppSigningIn');
  try {
    const fresh = await newDevice('');
    const answer = await askCode(initData, fresh.publicPem);
    if (typeof answer === 'string') {
      signInNotice.value = t('error.' + answer);
      return;
    }
    const user = telegramUserOf(initData);
    connect({ ...fresh, serverKey: answer.serverKey, ...(user === null ? {} : { telegramUser: user }) }, answer.code);
  } finally {
    busy.value = '';
  }
}

// a step back from the management to the chats (the views register their own steps after this one)
useBack(() => mode.value === 'manage', () => setMode(settings.state.view));

function setMode(next: ShellMode): void {
  mode.value = next;
  // the view of the chats chosen in the header is the one the device remembers (the first window) or the window keeps;
  // the management is not a view at start
  if (next !== 'manage') {
    if (win.value === null || win.value.main) {
      settings.set('view', next);
    }
    win.value?.update({ view: next });
  }
}

/** A link of an answer opens in a new tab, only after the person agreed in the dialog of the shared library. */
const openTab = (url: string): void => {
  window.open(url, '_blank', 'noopener,noreferrer');
};
const links = useLinkConfirm(openTab);
const openLink = (url: string): void => links.ask(url);

/** A file of a chat: a one-time ticket of the agent; the answer is an attachment, so the browser saves it. */
async function download(chat: string, file: FileRef): Promise<void> {
  if (file.file === null || session.value === null) {
    return;
  }
  const a = document.createElement('a');
  a.href = origin + await session.value.fileUrl(chat, file.file);
  a.download = file.name;
  a.rel = 'noopener';
  a.click();
}

/** A tab with something typed that would be lost asks before it closes. */
function beforeUnload(e: BeforeUnloadEvent): void {
  if (hasUnsaved.value) {
    e.preventDefault();
  }
}

let stopMiniApp: (() => void) | null = null;

onMounted(async () => {
  window.addEventListener('beforeunload', beforeUnload);
  navigator.serviceWorker?.addEventListener('message', onWorkerMessage);
  if (miniAppLaunch !== null) {
    stopMiniApp = startMiniApp(miniAppBridge(), miniAppLaunch, {
      setTheme: (theme) => settings.set('theme', theme),
      theme: () => settings.state.theme,
      canGoBack: () => canGoBack.value,
      goBack: () => void goBack(),
      hasUnsaved: () => hasUnsaved.value,
      watch: (fn) => watch([canGoBack, hasUnsaved, () => settings.state.theme], fn),
    }, document.documentElement);
  }
  void loginWays(origin).then((offered) => {
    capabilities.value = webCapabilities({ miniApp: telegram, oidc: offered.oidc, notifications: permissionOf(window) !== 'none' });
    // in the Mini App the signed initData signs in; the other ways are for a browser
    if (!telegram) {
      ways = offered;
      void offerTelegram();
    }
  });
  if ('serviceWorker' in navigator) {
    void watchUpdates(navigator.serviceWorker, (take) => {
      takeUpdate.value = take;
    }, () => location.reload()).catch(() => undefined);
  }
  const saved = await load();
  const account = telegram ? telegramUserOf(initData) : null;
  if (saved !== null && saved.telegramUser !== undefined && account !== null && account !== saved.telegramUser) {
    // another account of this Telegram opened the app: the device of the one before is not theirs
    await forget();
    const once = launch.take();
    if (once !== null) {
      await miniApp(once);
    }
  } else if (saved !== null) {
    if (loginResult !== null) {
      // a return from Telegram that is not needed any more: its key is not kept
      void takePending();
    }
    connect(saved);
  } else if (loginResult !== null) {
    await oidcReturn(loginResult);
  } else {
    const once = launch.take();
    if (once !== null) {
      await miniApp(once);
    }
  }
});

onUnmounted(() => {
  stopNotices();
  focus.stop();
  navigator.serviceWorker?.removeEventListener('message', onWorkerMessage);
  session.value?.stop();
  stopMiniApp?.();
  window.removeEventListener('beforeunload', beforeUnload);
});
</script>

<template>
  <UApp>
    <LinkConfirm :links="links" :question="t('openLink')" />
    <div v-if="takeUpdate !== null" class="pointer-events-none fixed inset-x-0 top-14 z-50 flex justify-center px-3" data-update>
      <UAlert
        color="primary" variant="soft" icon="i-lucide-refresh-cw" :description="t('update')" class="pointer-events-auto max-w-md"
        :actions="[{ label: t('reload'), onClick: () => takeUpdate?.() }]" close @update:open="takeUpdate = null"
      />
    </div>
    <div v-if="busy !== ''" class="flex min-h-screen items-center justify-center text-muted">{{ busy }}</div>
    <AppShell v-else-if="!signedIn || session === null || agent === null" :signed-in="false">
      <SignIn :with-address="false" :hint="t('webHint')" :notice="signInNotice" :sign-in="signIn">
        <TelegramSignIn v-if="bot !== null || oidcOn" :bot="bot" :oidc="oidcOn ? oidc : null" :open-link="openTab" />
      </SignIn>
    </AppShell>
    <AppShell v-else :server="origin" :state="shellState" :mode="mode" :session="session" :open-link="openLink" @sign-out="forget()" @update:mode="setMode">
      <template #settings>
        <NoticeSettings v-if="permission !== 'none'" :settings="settings">
          <UButton v-if="permission === 'default'" size="xs" color="primary" variant="soft" icon="i-lucide-bell" class="self-start" data-allow-notices @click="allowNotices">{{ t('notices.allow') }}</UButton>
          <p v-else-if="permission === 'denied'" class="text-xs text-warning" data-notices-blocked>{{ t('notices.blocked') }}</p>
        </NoticeSettings>
        <p class="border-t border-default pt-3 text-xs text-muted" data-version>Mercurius web {{ version }}</p>
      </template>
      <UAlert v-if="waiting" color="warning" variant="subtle" :description="t('waiting')" class="mx-3 mt-3 w-auto" />
      <!-- the error of the session: a strip with room on every side, a passing one closes by itself -->
      <NoticeBar :text="session.error.value" :seconds="12" @close="session.error.value = ''" />
      <template v-if="!waiting">
        <ConsoleScreen v-if="mode === 'console'" :session="session" :images="images" :open-link="openLink" :download="download" :start-run="startRun" :win="win ?? undefined" @started-run="startedRun" />
        <ManageScreen v-else-if="mode === 'manage'" :session="session" :open-link="openLink" v-bind="win === null ? {} : { placeStore: win.place }" />
        <ChatScreen v-else :session="session" :images="images" :open-link="openLink" :download="download" :start="startChat" :start-run="startRun" :win="win ?? undefined" @started="startChat = null" @started-run="startedRun" />
      </template>
    </AppShell>
  </UApp>
</template>
