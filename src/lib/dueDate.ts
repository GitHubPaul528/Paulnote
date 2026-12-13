export type DueDateStatus = 'done' | 'overdue' | 'today' | 'upcoming';

const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Local calendar day as `YYYY-MM-DD`. Avoids UTC conversion from `toISOString`. */
export function todayDateString(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function parseLocalDate(value: string): Date | null {
  const match = isoDate.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date;
}

export function isValidDueDate(value: unknown): value is string {
  return typeof value === 'string' && parseLocalDate(value) !== null;
}

export function shiftDueDate(value: string, days: number): string | null {
  if (!Number.isInteger(days)) return null;
  const date = parseLocalDate(value);
  if (!date) return null;
  date.setDate(date.getDate() + days);
  return todayDateString(date);
}

export function msUntilNextLocalMidnight(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  return Math.max(1, next.getTime() - now.getTime());
}

const daySubscribers = new Set<(today: string) => void>();
let trackedLocalDay = '';
let midnightTimer: ReturnType<typeof setTimeout> | undefined;
let wakeListening = false;

function checkLocalDay() {
  const next = todayDateString();
  if (next !== trackedLocalDay) {
    trackedLocalDay = next;
    for (const listener of [...daySubscribers]) listener(next);
  }
  scheduleMidnightCheck();
}

function scheduleMidnightCheck() {
  clearTimeout(midnightTimer);
  midnightTimer = undefined;
  if (!daySubscribers.size) return;
  const delay = Math.min(2_147_483_647, Math.max(50, msUntilNextLocalMidnight() + 50));
  midnightTimer = setTimeout(checkLocalDay, delay);
}

function onVisibilityWake() {
  if (typeof document !== 'undefined' && document.visibilityState === 'visible') checkLocalDay();
}

function attachWakeListeners() {
  if (wakeListening) return;
  wakeListening = true;
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibilityWake);
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', checkLocalDay);
    window.addEventListener('pageshow', checkLocalDay);
  }
}

function detachWakeListeners() {
  if (!wakeListening) return;
  wakeListening = false;
  if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibilityWake);
  if (typeof window !== 'undefined') {
    window.removeEventListener('focus', checkLocalDay);
    window.removeEventListener('pageshow', checkLocalDay);
  }
}

/**
 * Notifies listeners when the local calendar day changes (across midnight or after device sleep/wake).
 * Tears down its timer and wake listeners automatically when no subscribers remain.
 */
export function subscribeLocalDayChange(listener: (today: string) => void): () => void {
  const wasEmpty = daySubscribers.size === 0;
  daySubscribers.add(listener);
  if (wasEmpty) {
    trackedLocalDay = todayDateString();
    attachWakeListeners();
    scheduleMidnightCheck();
  } else {
    checkLocalDay();
  }
  return () => {
    daySubscribers.delete(listener);
    if (!daySubscribers.size) {
      clearTimeout(midnightTimer);
      midnightTimer = undefined;
      trackedLocalDay = '';
      detachWakeListeners();
    }
  };
}

export function classifyDueDate(dueDate: string, done: boolean, today: string = todayDateString()): DueDateStatus {
  if (done) return 'done';
  if (dueDate === today) return 'today';
  if (dueDate < today) return 'overdue';
  return 'upcoming';
}

export function formatDueDateLabel(dueDate: string, today: string = todayDateString()): string {
  if (dueDate === today) return '今天';
  if (dueDate === shiftDueDate(today, 1)) return '明天';
  if (dueDate === shiftDueDate(today, -1)) return '昨天';
  const due = parseLocalDate(dueDate);
  const current = parseLocalDate(today);
  if (due && current && due.getFullYear() === current.getFullYear()) {
    return `${due.getMonth() + 1}月${due.getDate()}日`;
  }
  return dueDate;
}
