import { useSyncExternalStore } from 'react';

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let pending: InstallPrompt | null = null;
const listeners = new Set<() => void>();

function setPrompt(event: InstallPrompt | null) {
  pending = event;
  for (const notify of listeners) notify();
}

/** `sw.js` next to the document that owns this base URI (`/` or `/Paulnote/`). */
export function resolveSwUrl(baseUri: string): string {
  return new URL('sw.js', baseUri).href;
}

function serviceWorkerScriptUrl(): string {
  const configured = import.meta.env.BASE_URL;
  if (configured && configured !== './' && configured !== '.') {
    return resolveSwUrl(new URL(configured, document.baseURI).href);
  }
  return new URL('sw.js', document.baseURI).href;
}

export function shouldOfferPwaUpdate(workerState: string, hasController: boolean): boolean {
  return workerState === 'installed' && hasController;
}

interface UpdateWorker {
  postMessage(message: unknown): void;
}

let updateAvailable = false;
let waitingWorker: UpdateWorker | null = null;
let reloadArmed = false;
let reloading = false;
const updateListeners = new Set<() => void>();

function publishUpdate(next: boolean) {
  updateAvailable = next;
  for (const notify of updateListeners) notify();
}

function subscribeUpdate(notify: () => void) {
  updateListeners.add(notify);
  return () => { updateListeners.delete(notify); };
}

function readUpdateAvailable() {
  return updateAvailable;
}

export function publishWaitingUpdate(worker: UpdateWorker | null, workerState: string, hasController: boolean): boolean {
  if (!worker || !shouldOfferPwaUpdate(workerState, hasController)) return false;
  waitingWorker = worker;
  publishUpdate(true);
  return true;
}

export function dismissUpdate() {
  publishUpdate(false);
}

export function applyUpdate() {
  const worker = waitingWorker;
  if (!worker || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  if (!reloadArmed) {
    reloadArmed = true;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    });
  }
  worker.postMessage({ type: 'SKIP_WAITING' });
}

export function resetPwaUpdateState() {
  waitingWorker = null;
  reloadArmed = false;
  reloading = false;
  publishUpdate(false);
}

function watchRegistration(reg: ServiceWorkerRegistration) {
  const controller = navigator.serviceWorker.controller != null;
  publishWaitingUpdate(reg.waiting, reg.waiting?.state ?? '', controller);
  reg.addEventListener('updatefound', () => {
    const installing = reg.installing;
    if (!installing) return;
    const check = () => {
      publishWaitingUpdate(
        reg.waiting ?? installing,
        installing.state,
        navigator.serviceWorker.controller != null,
      );
    };
    installing.addEventListener('statechange', check);
    check();
  });
}

if (import.meta.env.PROD && typeof window !== 'undefined') {
  // Capture the one-shot event even if IndexedDB hydration delays the top bar.
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    setPrompt(event as InstallPrompt);
  });
  window.addEventListener('appinstalled', () => setPrompt(null));
  if ('serviceWorker' in navigator) {
    void navigator.serviceWorker.register(serviceWorkerScriptUrl()).then(watchRegistration).catch(error => {
      console.warn('Paulnote offline registration failed.', error);
    });
  }
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}

async function promptInstall() {
  const event = pending;
  if (!event) return;
  setPrompt(null);
  try {
    await event.prompt();
    await event.userChoice;
  } catch {
    // The browser can invalidate the event before the user activates Install.
  }
}

export function usePwaInstall() {
  return { canInstall: useSyncExternalStore(subscribe, () => pending !== null, () => false), promptInstall };
}

export function usePwaUpdate() {
  return {
    updateAvailable: useSyncExternalStore(subscribeUpdate, readUpdateAvailable, readUpdateAvailable),
    applyUpdate,
    dismissUpdate,
  };
}
