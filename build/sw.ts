// The service worker learns at build time which files make the app and which version it is: the list goes into its
// cache on install, so the shell opens without the network; a new version is a new cache, and the old one goes once
// the person agreed to reload (spec: brief/client-app.md#работа-без-сети, main repository).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

/** the placeholders in public/sw.js */
export const VERSION_MARK = "'dev'";
export const FILES_MARK = '[/* files of the build */]';

/** The files of a build the shell needs offline: the hashed assets but the older font format the browser never asks. */
export function shellFiles(names: string[]): string[] {
  return names.filter(f => f.startsWith('assets/') && !f.endsWith('.woff')).map(f => '/' + f).sort();
}

/** The worker with its version (a hash of the file list) and the list put in. */
export function stamp(source: string, files: string[]): string {
  if (!source.includes(VERSION_MARK) || !source.includes(FILES_MARK)) {
    throw new Error('sw.js has no place for the version or the files');
  }
  const version = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12);
  return source.replace(VERSION_MARK, JSON.stringify(version)).replace(FILES_MARK, JSON.stringify(files));
}

export function serviceWorker(): Plugin {
  let files: string[] = [];
  let dir = 'dist';
  return {
    name: 'mercurius-service-worker',
    apply: 'build',
    generateBundle(options, bundle) {
      dir = options.dir ?? dir;
      files = shellFiles(Object.keys(bundle));
    },
    // the public files are copied by now
    closeBundle() {
      const path = join(dir, 'sw.js');
      writeFileSync(path, stamp(readFileSync(path, 'utf8'), files));
    },
  };
}
