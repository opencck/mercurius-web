<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import UApp from '@nuxt/ui/components/App.vue';
import UAlert from '@nuxt/ui/components/Alert.vue';
import { AppShell, ChatList, ChatView, ProjectList, SignIn, applyFrame, notSent, sent, t } from '@opencck/mercurius-ui';
import type { Chat, ConnectionState, Line, Project, ServerFrame, View } from '@opencck/mercurius-ui';
import { Connection } from './connection.js';
import { generateKey, parseInvite, publicPem } from './device.js';
import { clear, load, save, type Saved } from './keystore.js';
import { browserDial } from './link.js';
import { askCode, initDataSlot, takeInitData } from './miniapp.js';

// The web app: the shared components of mercurius-ui over a link of this browser as a chat device
// (spec: brief/connections.md#веб-приложение, main repository).
const origin = location.origin;
const entrance = origin.replace(/^http/, 'ws') + '/connect/ws';

const signedIn = ref(false);
const waiting = ref(false);
const busy = ref('');
const state = ref<ConnectionState>('idle');
const view = ref<View>('private');
const lines = ref<Line[]>([]);
const typing = ref(false);
const notice = ref('');
const signInNotice = ref('');
const projects = ref<Project[]>([]);
const chats = ref<Chat[]>([]);
let typingTimer: ReturnType<typeof setTimeout> | undefined;
// the Telegram launch of this page: a refused saved key signs in anew with it, once
let launch = initDataSlot(null);

function clearSession(): void {
  lines.value = [];
  projects.value = [];
  chats.value = [];
  notice.value = '';
  typing.value = false;
  clearTimeout(typingTimer);
}

const connection = new Connection(() => { throw new Error('a dial is given per start'); }, {
  state: (next) => {
    state.value = next;
    if (next === 'offline' || next === 'refused' || next === 'idle') {
      lines.value = notSent(lines.value);
    }
    if (next === 'refused') {
      void forget(t('state.refused')).then(async () => {
        const initData = launch.take();
        if (initData !== null) {
          signInNotice.value = '';
          await miniApp(initData);
        }
      });
    }
    if (next === 'online' && !waiting.value) {
      connection.send({ type: 'projects' });
      connection.send({ type: 'chats' });
    }
  },
  frame: (frame: ServerFrame) => {
    switch (frame.type) {
      case 'projects':
        projects.value = frame.items;
        return;
      case 'chats':
        chats.value = frame.items;
        return;
      case 'typing':
        typing.value = true;
        clearTimeout(typingTimer);
        typingTimer = setTimeout(() => { typing.value = false; }, 6000);
        return;
      case 'answer':
      case 'error':
        notice.value = frame.type === 'answer' ? frame.text : frame.message;
        return;
      default:
        typing.value = false;
        lines.value = applyFrame(lines.value, frame);
    }
  },
}, { later: (ms, fn) => { const id = setTimeout(fn, ms); return () => clearTimeout(id); } });

/** Connects the device; a code — the first time, the device is saved once the agent let it in. */
function connect(d: Saved, code?: string): void {
  let enroll = code;
  signedIn.value = true;
  connection.start(entrance, '', browserDial(d, () => enroll, (status) => {
    waiting.value = status === 'pending';
    if (enroll !== undefined) {
      enroll = undefined;
      void save(d);
    }
  }));
}

async function newDevice(serverKey: string): Promise<Saved> {
  const keys = await generateKey();
  return { keys, publicPem: await publicPem(keys.publicKey), serverKey };
}

async function forget(why = ''): Promise<void> {
  connection.stop(false);
  signedIn.value = false;
  waiting.value = false;
  clearSession();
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

function send(text: string): Promise<boolean> {
  if (!connection.send({ type: 'message', text })) {
    return Promise.resolve(false);
  }
  lines.value = sent(lines.value, text);
  return Promise.resolve(true);
}

function press(data: string, messageId: string): void {
  connection.send({ type: 'callback', data, message_id: messageId });
}

function refresh(): void {
  connection.send({ type: 'projects' });
  connection.send({ type: 'chats' });
}

onMounted(async () => {
  if ('serviceWorker' in navigator) {
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  }
  launch = initDataSlot(takeInitData(location, history));
  const saved = await load();
  if (saved !== null) {
    connect(saved);
  } else {
    const initData = launch.take();
    if (initData !== null) {
      await miniApp(initData);
    }
  }
});

onUnmounted(() => connection.stop(false));
</script>

<template>
  <UApp>
    <div v-if="busy !== ''" class="flex min-h-screen items-center justify-center text-muted">{{ busy }}</div>
    <SignIn v-else-if="!signedIn" :with-address="false" :hint="t('webHint')" :notice="signInNotice" :sign-in="signIn" />
    <AppShell v-else :server="origin" :state="state" :view="view" @select="view = $event" @sign-out="forget()">
      <UAlert v-if="waiting" color="warning" variant="subtle" :description="t('waiting')" class="m-3" />
      <UAlert v-if="notice !== ''" color="neutral" variant="subtle" :description="notice" close class="m-3" @update:open="notice = ''" />
      <template v-if="!waiting">
        <ChatView v-if="view === 'private'" :lines="lines" :typing="typing" :online="state === 'online'" :submit="send" @press="press" />
        <ChatList v-else-if="view === 'chats'" :chats="chats" @refresh="refresh" />
        <ProjectList v-else :projects="projects" @refresh="refresh" />
      </template>
    </AppShell>
  </UApp>
</template>
