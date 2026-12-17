/**
 * Storage full (OQ-10; D-073): what the user is told, and the one destination
 * built in Gate 2, another local folder.
 */
import { existsSync, mkdirSync } from 'node:fs';
import type { StorageHealth } from '@nexus/storage';
import type { SqliteStore, StoreCopy } from '@nexus/storage/node';

export interface Destination {
  readonly id: 'local-folder' | 'icloud-drive' | 'google' | 'own-server';
  readonly label: string;
  readonly available: boolean;
  /** Why it isn't available yet, or what it needs. */
  readonly note: string;
}

/** D-073: the user chooses where data goes. NEXUS hosts no storage. */
export const DESTINATIONS: readonly Destination[] = [
  {
    id: 'local-folder',
    label: 'Another folder or drive on this computer',
    available: true,
    note: 'A checked copy of the data, as protected as the data here.',
  },
  {
    id: 'icloud-drive',
    label: 'iCloud Drive (your account)',
    available: false,
    note: 'Coming in Gate 3: connecting an account needs its own approval.',
  },
  {
    id: 'google',
    label: 'Google Drive or your own Google Cloud storage',
    available: false,
    note: 'Coming in Gate 3: connecting an account needs its own approval.',
  },
  {
    id: 'own-server',
    label: 'Your own server (VPS)',
    available: false,
    note: 'Coming in Gate 3: connecting an account needs its own approval.',
  },
];

const mib = (bytes: number) => `${Math.floor(bytes / (1024 * 1024))} MiB`;

export interface StoragePrompt {
  readonly title: string;
  readonly body: string;
  readonly destinations: readonly Destination[];
}

/** The prompt shown when storage is low; undefined when it isn't. */
export function storagePrompt(health: StorageHealth): StoragePrompt | undefined {
  if (health.ok) return undefined;
  const free =
    health.freeBytes === undefined ? 'very little space' : `${mib(health.freeBytes)} free`;
  return {
    title:
      health.freeBytes !== undefined && health.freeBytes < health.reserveBytes
        ? 'Storage is full'
        : 'Storage is nearly full',
    body: [
      `There is ${free} where NEXUS keeps its data. NEXUS has stopped starting new work, and won’t start more until there is at least ${mib(health.nearlyFullBytes)} free.`,
      'Nothing was deleted, and every record needed to settle an unfinished action is kept.',
      'Free some space, or copy your data to another place and then make room. Runs that were paused continue once you approve them.',
    ].join('\n'),
    destinations: DESTINATIONS,
  };
}

/**
 * Copies the store into `targetDir` and checks the copy (integrity check and
 * a digest of every journal row). Nothing is deleted from the source: the
 * user decides what to remove once the copy is checked.
 */
export async function copyToFolder(store: SqliteStore, targetDir: string): Promise<StoreCopy> {
  if (!existsSync(targetDir)) mkdirSync(targetDir, { recursive: true });
  return store.copyTo(targetDir);
}
