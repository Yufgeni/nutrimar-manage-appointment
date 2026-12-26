import type { Appointment, PaymentCardInput, SlotLock } from '../types';

export const WEEKLY_STRIKE_LIMIT = 3;

export const CLINIC_HOURS: readonly string[] = [
  '09:00',
  '10:00',
  '11:00',
  '12:00',
  '13:00',
  '16:00',
  '17:00',
  '18:00',
];

/**
 * Formats a Date as YYYY-MM-DD in local time.
 */
export function toDateStr(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Parses a YYYY-MM-DD string safely into a local midnight Date.
 */
export function parseDateStr(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

/**
 * Computes ISO-8601 week key (YYYY-Www, Monday to Sunday).
 */
export function getIsoWeekKey(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/**
 * Builds deterministic Firestore SlotLock ID: YYYY-MM-DD_HH-mm.
 */
export function buildSlotId(dateStr: string, timeStr: string): string {
  return `${dateStr}_${timeStr.replace(':', '-')}`;
}

/**
 * Checks whether a date+time slot is free (no existing booked or blocked lock).
 */
export function isSlotAvailable(slotId: string, slots: readonly SlotLock[]): boolean {
  return !slots.some((slot) => slot.slotId === slotId);
}

export interface StrikePolicyInput {
  currentStrikeCount: number;
  currentStrikeWeekKey: string;
  eventWeekKey: string;
  eventType: 'reschedule' | 'no_show';
  patientAppointments: readonly Appointment[];
  triggeringAppointmentId: string;
}

export interface StrikePolicyOutcome {
  newStrikeCount: number;
  strikeWeekKey: string;
  triggeredAutoCancellation: boolean;
  policyBlockedWeek: string;
  appointmentsToAutoCancel: string[];
  slotsToRelease: string[];
  warningLevel: 'none' | 'warning' | 'auto_cancelled';
}

/**
 * Enforces the clinical attendance & reschedule policy:
 * If a patient misses (no_show) or reschedules 3 times within the same ISO week,
 * automatic cancellation is triggered for active appointments in that week and their
 * calendar slots are immediately released.
 */
export function evaluateWeeklyStrikePolicy(input: StrikePolicyInput): StrikePolicyOutcome {
  const baseCount =
    input.currentStrikeWeekKey === input.eventWeekKey ? input.currentStrikeCount : 0;
  const newStrikeCount = baseCount + 1;
  const triggeredAutoCancellation = newStrikeCount >= WEEKLY_STRIKE_LIMIT;

  if (!triggeredAutoCancellation) {
    return {
      newStrikeCount,
      strikeWeekKey: input.eventWeekKey,
      triggeredAutoCancellation: false,
      policyBlockedWeek: '',
      appointmentsToAutoCancel: [],
      slotsToRelease: [],
      warningLevel: newStrikeCount === WEEKLY_STRIKE_LIMIT - 1 ? 'warning' : 'none',
    };
  }

  const affectedAppointments = input.patientAppointments.filter(
    (appt) =>
      appt.status === 'scheduled' &&
      (appt.weekKey === input.eventWeekKey || appt.appointmentId === input.triggeringAppointmentId)
  );

  return {
    newStrikeCount,
    strikeWeekKey: input.eventWeekKey,
    triggeredAutoCancellation: true,
    policyBlockedWeek: input.eventWeekKey,
    appointmentsToAutoCancel: affectedAppointments.map((a) => a.appointmentId),
    slotsToRelease: affectedAppointments.map((a) => a.slotId),
    warningLevel: 'auto_cancelled',
  };
}

/**
 * Returns effective weekly strike count for a given reference week.
 */
export function getEffectiveWeeklyStrikes(
  strikeCount: number,
  strikeWeekKey: string,
  referenceWeekKey: string
): number {
  return strikeWeekKey === referenceWeekKey ? strikeCount : 0;
}

/**
 * Validates credit/debit card details with Luhn checksum and expiry date check.
 */
export function validatePaymentCard(
  input: PaymentCardInput,
  now: Date = new Date()
): { valid: boolean; error?: string; last4?: string } {
  const name = input.cardholderName.trim();
  if (name.length < 3) {
    return { valid: false, error: 'Ingresa el nombre completo del titular de la tarjeta.' };
  }

  const digits = input.cardNumber.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) {
    return { valid: false, error: 'El número de tarjeta debe tener entre 13 y 19 dígitos.' };
  }

  // Luhn checksum
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  if (sum % 10 !== 0) {
    return { valid: false, error: 'El número de tarjeta no es válido (verifica los dígitos).' };
  }

  const expMatch = /^(\d{2})\/(\d{2})$/.exec(input.expiry.trim());
  if (!expMatch) {
    return { valid: false, error: 'Usa el formato MM/AA para la fecha de vencimiento.' };
  }
  const expMonth = Number(expMatch[1]);
  const expYear = 2000 + Number(expMatch[2]);
  if (expMonth < 1 || expMonth > 12) {
    return { valid: false, error: 'El mes de vencimiento debe estar entre 01 y 12.' };
  }
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  if (expYear < currentYear || (expYear === currentYear && expMonth < currentMonth)) {
    return { valid: false, error: 'La tarjeta está vencida.' };
  }

  const cvcDigits = input.cvc.replace(/\D/g, '');
  if (cvcDigits.length < 3 || cvcDigits.length > 4) {
    return { valid: false, error: 'El código de seguridad (CVC) debe tener 3 o 4 dígitos.' };
  }

  return {
    valid: true,
    last4: digits.slice(-4),
  };
}

export interface DueReminderCandidate {
  appointment: Appointment;
  reminderType: 'reminder_24h' | 'reminder_2h';
  hoursUntil: number;
}

/**
 * Finds scheduled appointments needing an automated 24-hour or 2-hour email reminder.
 */
export function findDueReminders(
  appointments: readonly Appointment[],
  now: Date
): DueReminderCandidate[] {
  const due: DueReminderCandidate[] = [];
  for (const appt of appointments) {
    if (appt.status !== 'scheduled') continue;
    const [y, m, d] = appt.date.split('-').map(Number);
    const [hh, mm] = appt.time.split(':').map(Number);
    const apptTime = new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0);
    const hoursUntil = (apptTime.getTime() - now.getTime()) / 3600000;

    if (hoursUntil <= 0) continue;

    if (hoursUntil <= 2.5 && !appt.reminder2hSent) {
      due.push({ appointment: appt, reminderType: 'reminder_2h', hoursUntil });
    } else if (hoursUntil <= 26 && !appt.reminder24hSent) {
      due.push({ appointment: appt, reminderType: 'reminder_24h', hoursUntil });
    }
  }
  return due;
}

/**
 * Returns bookable clinic dates (Monday-Saturday) for a given year/month.
 */
export function isClinicOpenDay(dateStr: string): boolean {
  const day = parseDateStr(dateStr).getDay();
  return day !== 0; // Closed Sundays
}

export function formatCurrencyMxn(amount: number): string {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Returns active weekly strike count for display: preserves upcoming-week strikes
 * (e.g. Monday appointments viewed over the weekend) as well as current-week strikes.
 */
export function getActiveWeeklyStrikes(
  strikeCount: number,
  strikeWeekKey: string,
  currentWeekKey: string
): { count: number; weekKey: string } {
  if (!strikeWeekKey || strikeWeekKey < currentWeekKey) {
    return { count: 0, weekKey: currentWeekKey };
  }
  return { count: strikeCount, weekKey: strikeWeekKey };
}

export function capitalizeFirst(text: string): string {
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function formatDateLongEs(dateStr: string): string {
  const date = parseDateStr(dateStr);
  const raw = new Intl.DateTimeFormat('es-MX', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
  return capitalizeFirst(raw);
}

export function formatDateShortEs(dateStr: string): string {
  const date = parseDateStr(dateStr);
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}
