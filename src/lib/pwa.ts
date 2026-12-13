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
  postMessage(message: unknown, transfer?: Transferable[]): void;
  addEventListener?: ServiceWorker['addEventListener'];
  state?: string;
}

interface UpdateState {
  open: boolean;
  notes: string[];
  applying: boolean;
  error: string;
}

const emptyUpdate: UpdateState = { open: false, notes: [], applying: false, error: '' };
let update = emptyUpdate;
let waitingWorker: UpdateWorker | null = null;
let cancelReload: (() => void) | undefined;
const updateListeners = new Set<() => void>();

function publishUpdate(next: UpdateState) {
  update = next;
  for (const notify of updateListeners) notify();
}

function subscribeUpdate(notify: () => void) {
  updateListeners.add(notify);
  return () => { updateListeners.delete(notify); };
}

function readUpdate() { return update; }

export function publishWaitingUpdate(worker: UpdateWorker | null, workerState: string, hasController: boolean): boolean {
  if (!worker || !shouldOfferPwaUpdate(workerState, hasController)) return false;
  if (worker === waitingWorker) return true;
  cancelReload?.();
  waitingWorker = worker;
  publishUpdate({ ...emptyUpdate, open: true });
  worker.addEventListener?.('statechange', () => {
    if (waitingWorker !== worker || update.applying) return;
    if (worker.state === 'redundant' || worker.state === 'activated') resetPwaUpdateState();
  });
  // The old page must display the incoming worker's notes, even offline.
  if (typeof window !== 'undefined' && typeof MessageChannel !== 'undefined') {
    const { port1, port2 } = new MessageChannel();
    const timeout = setTimeout(() => port1.close(), 4000);
    port1.onmessage = ({ data }) => {
      clearTimeout(timeout);
      port1.close();
      if (worker !== waitingWorker || !Array.isArray(data?.notes)) return;
      const notes = data.notes.filter((v: unknown) => typeof v === 'string' && v.trim()).slice(0, 6);
      publishUpdate({ ...update, notes });
    };
    try { worker.postMessage({ type: 'GET_RELEASE_NOTES' }, [port2]); }
    catch { clearTimeout(timeout); port1.close(); }
  }
  return true;
}

export function dismissUpdate() {
  if (!update.applying) publishUpdate({ ...update, open: false });
}

export function showUpdate() {
  if (waitingWorker) publishUpdate({ ...update, open: true });
}

export function applyUpdate() {
  const worker = waitingWorker;
  if (!worker || update.applying || typeof navigator === 'undefined' || !navigator.serviceWorker) return;
  const service = navigator.serviceWorker;
  publishUpdate({ ...update, applying: true, error: '' });
  function reload() {
    if (cancelReload !== cleanup) return;
    cleanup();
    window.location.reload();
  }
  function cleanup() {
    clearTimeout(timeout);
    service.removeEventListener?.('controllerchange', reload);
    cancelReload = undefined;
  }
  function fail() {
    cleanup();
    publishUpdate({ ...update, applying: false, error: '更新未完成，请稍后重试。' });
  }
  const timeout = setTimeout(fail, 15000);
  cancelReload = cleanup;
  service.addEventListener('controllerchange', reload);
  try { worker.postMessage({ type: 'SKIP_WAITING' }); }
  catch { fail(); }
}

export function resetPwaUpdateState() {
  cancelReload?.();
  waitingWorker = null;
  publishUpdate(emptyUpdate);
}

function watchRegistration(reg: ServiceWorkerRegistration) {
  const controller = navigator.serviceWorker.controller != null;
  publishWaitingUpdate(reg.waiting, reg.waiting?.state ?? '', controller);
  const watchInstalling = () => {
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
  };
  reg.addEventListener('updatefound', watchInstalling);
  watchInstalling();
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
    ...useSyncExternalStore(subscribeUpdate, readUpdate, readUpdate),
    updateAvailable: waitingWorker !== null,
    showUpdate,
    applyUpdate,
    dismissUpdate,
  };
}
