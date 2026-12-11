import { useSyncExternalStore } from 'react';

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let pending: InstallPrompt | null = null;
let installed = false;
const listeners = new Set<() => void>();

function notifyInstall() {
  for (const notify of listeners) notify();
}

function setPrompt(event: InstallPrompt | null) {
  pending = event;
  notifyInstall();
}

export function isStandaloneApp(): boolean {
  if (typeof window === 'undefined') return false;
  const media = typeof window.matchMedia === 'function'
    ? window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: window-controls-overlay)').matches
    : false;
  const ios = Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return media || ios;
}

export function shouldShowLandingPage(
  prod: boolean = import.meta.env.PROD,
  hostname: string = typeof window !== 'undefined' ? window.location.hostname : '',
  search: string = typeof window !== 'undefined' ? window.location.search : '',
  standalone: boolean = isStandaloneApp(),
): boolean {
  const params = new URLSearchParams(search);
  if (params.get('landing') === '1') return true;
  if (params.get('app') === '1') return false;
  if (!prod) return false;
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]') return false;
  return !standalone;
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
  window.addEventListener('appinstalled', () => {
    installed = true;
    setPrompt(null);
  });
  if (typeof window.matchMedia === 'function') {
    for (const query of ['(display-mode: standalone)', '(display-mode: window-controls-overlay)']) {
      window.matchMedia(query).addEventListener?.('change', notifyInstall);
    }
  }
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
  if (!event) return false;
  setPrompt(null);
  try {
    await event.prompt();
    const choice = await event.userChoice;
    if (choice.outcome === 'accepted') {
      installed = true;
      notifyInstall();
      return true;
    }
  } catch {
    // The browser can invalidate the event before the user activates Install.
  }
  return false;
}

export function usePwaInstall() {
  return {
    canInstall: useSyncExternalStore(subscribe, () => pending !== null, () => false),
    installed: useSyncExternalStore(subscribe, () => installed, () => false),
    promptInstall,
  };
}

export function useShouldShowLandingPage() {
  return useSyncExternalStore(subscribe, () => shouldShowLandingPage(), () => false);
}

export function usePwaUpdate() {
  return {
    updateAvailable: useSyncExternalStore(subscribeUpdate, readUpdateAvailable, readUpdateAvailable),
    applyUpdate,
    dismissUpdate,
  };
}
