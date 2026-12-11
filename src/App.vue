<script setup lang="ts">
import { computed, onMounted, onUnmounted, provide, ref, shallowRef } from 'vue';
import UApp from '@nuxt/ui/components/App.vue';
import UAlert from '@nuxt/ui/components/Alert.vue';
import { AppShell, CAPABILITIES, ChatScreen, ConsoleScreen, LinkConfirm, ManageScreen, SignIn, t, useLinkConfirm, useSettings } from '@opencck/mercurius-ui';
import type { ShellMode } from '@opencck/mercurius-ui';
import { clearDrafts, createImages, createSession, type Session } from '@opencck/mercurius-ui/app';
import { parseInvite, type FileRef } from '@opencck/mercurius-ui/protocol';
import type { Capabilities } from '@opencck/mercurius-ui/carrier';
import { loginWays, webCapabilities } from './capabilities.js';
import { originFetch, originPut } from './files.js';
import { entranceOf, newDevice, webDial } from './identity.js';
import { clear, load, save, type Saved } from './keystore.js';
import { askCode, initDataSlot, takeInitData } from './miniapp.js';

// The web app: the shared shell, chat view, settings, protocol and state of mercurius-ui over this browser as a chat
// device; this page brings the key of the device, the link, and the way files go to and from the agent's origin.
// spec: brief/client-app.md#носители-и-возможности (main repository)
// spec: brief/connections.md#веб-приложение (main repository)
const origin = location.origin;
const entrance = entranceOf(origin);
const settings = useSettings();

// the Telegram launch of this page: taken from the address at once; a refused saved key signs in anew with it, once
const initData = takeInitData(location, history);
const launch = initDataSlot(initData);
// what the agent offers is known once it answered: until then (and on any error) nothing of it
const capabilities = ref<Capabilities>(webCapabilities({ miniApp: initData !== null, oidc: false }));
provide(CAPABILITIES, capabilities);

const signedIn = ref(false);
const waiting = ref(false);
const busy = ref('');
const signInNotice = ref('');
const mode = ref<ShellMode>(settings.state.view);
const session = shallowRef<Session | null>(null);

const images = createImages((chat, file) => session.value!.fileUrl(chat, file), originFetch(origin));
const agent = computed(() => session.value?.agent.value ?? null);
const shellState = computed(() => (agent.value === null ? 'connecting' : agent.value.connection));

/** Connects the device; a code — the first time, the device is saved once the agent let it in. */
function connect(d: Saved, code?: string): void {
  let enroll = code;
  signedIn.value = true;
  const s = createSession({
    server: origin,
    putFile: originPut(origin),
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
  s.start(entrance);
}

async function forget(why = ''): Promise<void> {
  session.value?.stop();
  session.value = null;
  images.clear();
  // drafts stay with the person who wrote them: the next one on this browser does not read them
  clearDrafts();
  signedIn.value = false;
  waiting.value = false;
  signInNotice.value = why;
  await clear();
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
    connect({ ...fresh, serverKey: answer.serverKey }, answer.code);
  } finally {
    busy.value = '';
  }
}

function setMode(next: ShellMode): void {
  mode.value = next;
  // the view of the chats chosen in the header is the one the device remembers; the management is not a view at start
  if (next !== 'manage') {
    settings.set('view', next);
  }
}

/** A link of an answer opens in a new tab, only after the person agreed in the dialog of the shared library. */
const links = useLinkConfirm((url) => window.open(url, '_blank', 'noopener,noreferrer'));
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

onMounted(async () => {
  void loginWays(origin).then((ways) => {
    capabilities.value = webCapabilities({ miniApp: initData !== null, oidc: ways.oidc });
  });
  if ('serviceWorker' in navigator) {
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  }
  const saved = await load();
  if (saved !== null) {
    connect(saved);
  } else {
    const once = launch.take();
    if (once !== null) {
      await miniApp(once);
    }
  }
});

onUnmounted(() => session.value?.stop());
</script>

<template>
  <UApp>
    <LinkConfirm :links="links" :question="t('openLink')" />
    <div v-if="busy !== ''" class="flex min-h-screen items-center justify-center text-muted">{{ busy }}</div>
    <AppShell v-else-if="!signedIn || session === null || agent === null" :signed-in="false">
      <SignIn :with-address="false" :hint="t('webHint')" :notice="signInNotice" :sign-in="signIn" />
    </AppShell>
    <AppShell v-else :server="origin" :state="shellState" :mode="mode" @sign-out="forget()" @update:mode="setMode">
      <UAlert v-if="waiting" color="warning" variant="subtle" :description="t('waiting')" class="m-3" />
      <UAlert v-if="session.error.value !== ''" color="neutral" variant="subtle" :description="session.error.value" close class="m-3" @update:open="session.error.value = ''" />
      <template v-if="!waiting">
        <ConsoleScreen v-if="mode === 'console'" :session="session" :images="images" :open-link="openLink" />
        <ManageScreen v-else-if="mode === 'manage'" :session="session" :open-link="openLink" />
        <ChatScreen v-else :session="session" :images="images" :open-link="openLink" :download="download" />
      </template>
    </AppShell>
  </UApp>
</template>
