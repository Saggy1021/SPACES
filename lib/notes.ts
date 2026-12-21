export type NoteKind = 'note' | 'reminder' | 'event';
export type ReminderOffset = 'none' | 'on_day' | '1d_before' | '3d_before' | '1w_before';
export type RepeatRule = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';

export type NoteRow = {
  id: string;
  space_id: string;
  kind: NoteKind;
  title: string;
  body: string;
  due_date: string | null;
  due_time: string | null;
  timezone: string;
  reminder_offset: ReminderOffset;
  repeat_rule: RepeatRule;
  completed_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
};

export type ReminderStatus = 'completed' | 'overdue' | 'today' | 'upcoming' | 'none';

export function todayInTimezone(tz = 'Asia/Kolkata'): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function daysInMonthUTC(year: number, monthIndex0: number): number {
  return new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
}

/**
 * Safe calendar recurrence calculation handling month-end clamping
 * (e.g. Jan 31 + monthly -> Feb 28 / Feb 29 leap year;
 *  Feb 29 2024 + yearly -> Feb 28 2025).
 */
export function computeNextOccurrence(dueDateISO: string, rule: RepeatRule): string | null {
  if (rule === 'none' || !/^\d{4}-\d{2}-\d{2}$/.test(dueDateISO)) return null;
  const [y, m, d] = dueDateISO.split('-').map(Number);

  if (rule === 'daily') {
    const dt = new Date(Date.UTC(y, m - 1, d + 1));
    return dt.toISOString().slice(0, 10);
  }
  if (rule === 'weekly') {
    const dt = new Date(Date.UTC(y, m - 1, d + 7));
    return dt.toISOString().slice(0, 10);
  }
  if (rule === 'monthly') {
    const nextYear = m === 12 ? y + 1 : y;
    const nextMonth0 = m === 12 ? 0 : m;
    const clampedDay = Math.min(d, daysInMonthUTC(nextYear, nextMonth0));
    return `${nextYear}-${String(nextMonth0 + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
  }
  if (rule === 'yearly') {
    const nextYear = y + 1;
    const clampedDay = Math.min(d, daysInMonthUTC(nextYear, m - 1));
    return `${nextYear}-${String(m).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
  }
  return null;
}

export function classifyReminderStatus(
  note: Pick<NoteRow, 'due_date' | 'completed_at'>,
  todayISO: string
): ReminderStatus {
  if (note.completed_at) return 'completed';
  if (!note.due_date) return 'none';
  if (note.due_date < todayISO) return 'overdue';
  if (note.due_date === todayISO) return 'today';
  return 'upcoming';
}

export function escapeIcsText(raw: string): string {
  return String(raw ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function alarmTrigger(offset: ReminderOffset): string | null {
  switch (offset) {
    case 'on_day': return 'PT0M';
    case '1d_before': return '-P1D';
    case '3d_before': return '-P3D';
    case '1w_before': return '-P7D';
    default: return null;
  }
}

function rruleLine(rule: RepeatRule): string | null {
  switch (rule) {
    case 'daily': return 'RRULE:FREQ=DAILY';
    case 'weekly': return 'RRULE:FREQ=WEEKLY';
    case 'monthly': return 'RRULE:FREQ=MONTHLY';
    case 'yearly': return 'RRULE:FREQ=YEARLY';
    default: return null;
  }
}

export function buildIcsCalendar(notes: NoteRow[], calendarName: string): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Spaces v2//Calendar Export//EN',
    'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ];

  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

  for (const n of notes) {
    if (!n.due_date) continue;
    const dClean = n.due_date.replace(/-/g, '');
    const tClean = n.due_time ? n.due_time.slice(0, 5).replace(':', '') + '00' : null;
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${n.id}@spaces-v2`);
    lines.push(`DTSTAMP:${stamp}`);
    if (tClean) {
      lines.push(`DTSTART;TZID=${n.timezone || 'Asia/Kolkata'}:${dClean}T${tClean}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${dClean}`);
    }
    lines.push(`SUMMARY:${escapeIcsText(n.title)}`);
    if (n.body) lines.push(`DESCRIPTION:${escapeIcsText(n.body)}`);
    const rr = rruleLine(n.repeat_rule);
    if (rr) lines.push(rr);
    const trig = alarmTrigger(n.reminder_offset);
    if (trig) {
      lines.push('BEGIN:VALARM');
      lines.push('ACTION:DISPLAY');
      lines.push(`DESCRIPTION:${escapeIcsText(n.title)}`);
      lines.push(`TRIGGER:${trig}`);
      lines.push('END:VALARM');
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
