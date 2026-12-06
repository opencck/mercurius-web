import './main.css';
import { createApp } from 'vue';
import { addCollection } from '@iconify/vue';
import ui from '@nuxt/ui/vue-plugin';
import icons from 'virtual:icons';
import './words.js';
import App from './App.vue';

addCollection(icons);
// dark is the default of the design system (DESIGN.md in mercurius-ui); light follows the system when it asks for it
document.documentElement.classList.toggle('dark', !window.matchMedia('(prefers-color-scheme: light)').matches);
createApp(App).use(ui).mount('#app');
