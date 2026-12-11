<script setup lang="ts">
import { computed, onMounted, onUnmounted, provide, ref, shallowRef, watch } from 'vue';
import UApp from '@nuxt/ui/components/App.vue';
import UAlert from '@nuxt/ui/components/Alert.vue';
import { AppShell, CAPABILITIES, LinkConfirm, ProjectList, SignIn, t, useLinkConfirm, useSettings } from '@opencck/mercurius-ui';
import type { View, ViewKind } from '@opencck/mercurius-ui';
import { parseInvite, type FileRef } from '@opencck/mercurius-ui/protocol';
import { own, personalChat } from '@opencck/mercurius-ui/state';
import type { Capabilities } from '@opencck/mercurius-ui/carrier';
import { loginWays, webCapabilities } from './capabilities.js';
import ChatPane from './components/ChatPane.vue';
import ChatsPane from './components/ChatsPane.vue';
import { entranceOf, newDevice, webDial } from './identity.js';
import { createImages, originFetch } from './images.js';
import { clear, load, save, type Saved } from './keystore.js';
import { askCode, initDataSlot, takeInitData } from './miniapp.js';
import { createSession, type Session } from './session.js';

// The web app: the shared shell, settings, protocol and state of mercurius-ui over this browser as a chat device.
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
const section = ref<View>('private');
const mode = ref<ViewKind>(settings.state.view);
const opened = ref<string | null>(null);
const session = shallowRef<Session | null>(null);

const images = createImages((chat, file) => session.value!.fileUrl(chat, file), originFetch(origin));
const agent = computed(() => session.value?.agent.value ?? null);
const personal = computed(() => (agent.value?.member === null || agent.value === null ? null : personalChat(agent.value.member.id)));
const openedChat = computed(() => (opened.value === null ? null : own(agent.value?.chats ?? {}, opened.value) ?? null));
const projects = computed(() => Object.values(agent.value?.projects ?? {}));
// the shell's badge has no word for a device waiting for the owner (the alert below says it): shown as connecting
const shellState = computed(() => (agent.value === null ? 'connecting' : agent.value.connection));

// the member's own chat is known after the hello: it is shown first
watch(personal, (chat) => {
  if (chat !== null) {
    void session.value?.open(chat);
  }
});

/** Connects the device; a code — the first time, the device is saved once the agent let it in. */
function connect(d: Saved, code?: string): void {
  let enroll = code;
  signedIn.value = true;
  const s = createSession({
    server: origin,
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
  signedIn.value = false;
  waiting.value = false;
  opened.value = null;
  section.value = 'private';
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

function select(next: View): void {
  section.value = next;
  opened.value = null;
  if (next === 'chats') {
    void session.value?.refreshChats();
  } else if (next === 'projects') {
    void session.value?.refreshProjects();
  }
}

function openChat(chat: string): void {
  opened.value = chat;
  void session.value?.open(chat);
}

function setMode(next: ViewKind): void {
  mode.value = next;
  // the switch in the header is the choice the device remembers
  settings.set('view', next);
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
    <AppShell v-else :server="origin" :state="shellState" :view="section" :mode="mode" @select="select" @sign-out="forget()" @update:mode="setMode">
      <UAlert v-if="waiting" color="warning" variant="subtle" :description="t('waiting')" class="m-3" />
      <UAlert v-if="session.error.value !== ''" color="neutral" variant="subtle" :description="session.error.value" close class="m-3" @update:open="session.error.value = ''" />
      <template v-if="!waiting">
        <template v-if="section === 'private'">
          <ChatPane v-if="personal !== null" :session="session" :chat="personal" :title="t('privateChat')" can-write buttons :images="images" :open-link="openLink" :download="download" />
          <p v-else class="p-4 text-sm text-muted">{{ t('state.' + agent.connection) }}</p>
        </template>
        <template v-else-if="section === 'chats'">
          <ChatPane v-if="opened !== null" :session="session" :chat="opened" :title="openedChat?.title ?? ''" :can-write="openedChat?.canWrite ?? false" :buttons="false" :images="images" :open-link="openLink" :download="download" @back="opened = null" />
          <ChatsPane v-else :agent="agent" @open="openChat" @refresh="session.refreshChats()" />
        </template>
        <ProjectList v-else :projects="projects" @refresh="session.refreshProjects()" />
      </template>
    </AppShell>
  </UApp>
</template>
