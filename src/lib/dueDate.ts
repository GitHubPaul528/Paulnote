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

function shiftDate(value: string, days: number): string | null {
  const date = parseLocalDate(value);
  if (!date) return null;
  date.setDate(date.getDate() + days);
  return todayDateString(date);
}

export function classifyDueDate(dueDate: string, done: boolean, today: string = todayDateString()): DueDateStatus {
  if (done) return 'done';
  if (dueDate === today) return 'today';
  if (dueDate < today) return 'overdue';
  return 'upcoming';
}

export function formatDueDateLabel(dueDate: string, today: string = todayDateString()): string {
  if (dueDate === today) return '今天';
  if (dueDate === shiftDate(today, 1)) return '明天';
  if (dueDate === shiftDate(today, -1)) return '昨天';
  const due = parseLocalDate(dueDate);
  const current = parseLocalDate(today);
  if (due && current && due.getFullYear() === current.getFullYear()) {
    return `${due.getMonth() + 1}月${due.getDate()}日`;
  }
  return dueDate;
}
