import { describe, expect, it } from 'vitest';
import { classifyDueDate, formatDueDateLabel, todayDateString } from '../../src/lib/dueDate';

describe('due dates', () => {
  const today = '2026-12-11';

  it('reads the local calendar day instead of the UTC day', () => {
    expect(todayDateString(new Date(2026, 11, 11, 1, 0, 0))).toBe('2026-12-11');
    expect(todayDateString(new Date(2026, 11, 11, 23, 59, 0))).toBe('2026-12-11');
  });

  it('classifies overdue, today, and upcoming, and lets done override overdue', () => {
    expect(classifyDueDate('2026-12-10', false, today)).toBe('overdue');
    expect(classifyDueDate('2026-02-09', false, '2026-10-01')).toBe('overdue');
    expect(classifyDueDate(today, false, today)).toBe('today');
    expect(classifyDueDate('2026-12-12', false, today)).toBe('upcoming');
    expect(classifyDueDate('2027-01-01', false, today)).toBe('upcoming');
    expect(classifyDueDate('2026-12-10', true, today)).toBe('done');
    expect(classifyDueDate(today, true, today)).toBe('done');
  });

  it('labels today, tomorrow, yesterday, the same year, and other years', () => {
    expect(formatDueDateLabel(today, today)).toBe('今天');
    expect(formatDueDateLabel('2026-12-12', today)).toBe('明天');
    expect(formatDueDateLabel('2026-12-10', today)).toBe('昨天');
    expect(formatDueDateLabel('2026-03-05', today)).toBe('3月5日');
    expect(formatDueDateLabel('2026-12-20', today)).toBe('12月20日');
    expect(formatDueDateLabel('2027-01-02', today)).toBe('2027-01-02');
    expect(formatDueDateLabel('2025-12-31', today)).toBe('2025-12-31');
  });

  it('keeps relative labels across month and year boundaries', () => {
    expect(formatDueDateLabel('2027-01-01', '2026-12-31')).toBe('明天');
    expect(formatDueDateLabel('2025-12-31', '2026-01-01')).toBe('昨天');
    expect(formatDueDateLabel('2024-02-29', '2024-02-28')).toBe('明天');
    expect(formatDueDateLabel('2023-03-01', '2023-02-28')).toBe('明天');
    expect(formatDueDateLabel('2024-03-01', '2024-02-28')).toBe('3月1日');
  });
});
