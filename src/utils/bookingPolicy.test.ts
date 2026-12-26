import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSlotId,
  evaluateWeeklyStrikePolicy,
  findDueReminders,
  getIsoWeekKey,
  isSlotAvailable,
  validatePaymentCard,
} from './bookingPolicy';
import type { Appointment, SlotLock } from '../types';

function makeAppointment(overrides: Partial<Appointment> = {}): Appointment {
  return {
    appointmentId: 'apt_001',
    patientId: 'pat_001',
    patientName: 'Sofía Ramírez',
    patientEmail: 'sofia@example.com',
    serviceId: 'eval_inicial',
    serviceName: 'Evaluación Nutricional Inicial',
    date: '2026-12-28',
    time: '10:00',
    slotId: '2026-12-28_10-00',
    durationMinutes: 60,
    priceMxn: 950,
    status: 'scheduled',
    paymentStatus: 'paid',
    paymentId: 'pay_001',
    notes: '',
    rescheduleCount: 0,
    weekKey: getIsoWeekKey('2026-12-28'),
    reminder24hSent: false,
    reminder2hSent: false,
    createdAt: '2026-12-25T10:00:00.000Z',
    updatedAt: '2026-12-25T10:00:00.000Z',
    ...overrides,
  };
}

test('getIsoWeekKey assigns same week key to Monday and Sunday of same ISO week', () => {
  const monday = getIsoWeekKey('2026-12-28');
  const sunday = getIsoWeekKey('2027-01-03');
  const nextMonday = getIsoWeekKey('2027-01-04');
  assert.equal(monday, sunday);
  assert.notEqual(monday, nextMonday);
});

test('buildSlotId and isSlotAvailable prevent double booking', () => {
  const slotId = buildSlotId('2026-12-28', '10:00');
  assert.equal(slotId, '2026-12-28_10-00');

  const locks: SlotLock[] = [
    {
      slotId: '2026-12-28_10-00',
      date: '2026-12-28',
      time: '10:00',
      status: 'booked',
      appointmentId: 'apt_001',
      ownerId: 'pat_001',
      createdAt: '2026-12-25T10:00:00.000Z',
    },
  ];
  assert.equal(isSlotAvailable('2026-12-28_10-00', locks), false);
  assert.equal(isSlotAvailable('2026-12-28_11-00', locks), true);
});

test('weekly 3-strike policy warns on 2nd strike and auto-cancels on 3rd strike in same week', () => {
  const week = getIsoWeekKey('2026-12-28');
  const appts = [
    makeAppointment({ appointmentId: 'apt_1', slotId: '2026-12-28_10-00', weekKey: week }),
    makeAppointment({ appointmentId: 'apt_2', slotId: '2026-12-30_12-00', weekKey: week }),
  ];

  const strike1 = evaluateWeeklyStrikePolicy({
    currentStrikeCount: 0,
    currentStrikeWeekKey: week,
    eventWeekKey: week,
    eventType: 'reschedule',
    patientAppointments: appts,
    triggeringAppointmentId: 'apt_1',
  });
  assert.equal(strike1.newStrikeCount, 1);
  assert.equal(strike1.triggeredAutoCancellation, false);
  assert.equal(strike1.warningLevel, 'none');

  const strike2 = evaluateWeeklyStrikePolicy({
    currentStrikeCount: 1,
    currentStrikeWeekKey: week,
    eventWeekKey: week,
    eventType: 'no_show',
    patientAppointments: appts,
    triggeringAppointmentId: 'apt_1',
  });
  assert.equal(strike2.newStrikeCount, 2);
  assert.equal(strike2.triggeredAutoCancellation, false);
  assert.equal(strike2.warningLevel, 'warning');

  const strike3 = evaluateWeeklyStrikePolicy({
    currentStrikeCount: 2,
    currentStrikeWeekKey: week,
    eventWeekKey: week,
    eventType: 'reschedule',
    patientAppointments: appts,
    triggeringAppointmentId: 'apt_1',
  });
  assert.equal(strike3.newStrikeCount, 3);
  assert.equal(strike3.triggeredAutoCancellation, true);
  assert.equal(strike3.policyBlockedWeek, week);
  assert.deepEqual(strike3.appointmentsToAutoCancel, ['apt_1', 'apt_2']);
  assert.deepEqual(strike3.slotsToRelease, ['2026-12-28_10-00', '2026-12-30_12-00']);
});

test('weekly strike counter resets when a new ISO week begins', () => {
  const prevWeek = getIsoWeekKey('2026-12-21');
  const nextWeek = getIsoWeekKey('2026-12-28');
  const outcome = evaluateWeeklyStrikePolicy({
    currentStrikeCount: 2,
    currentStrikeWeekKey: prevWeek,
    eventWeekKey: nextWeek,
    eventType: 'reschedule',
    patientAppointments: [makeAppointment({ weekKey: nextWeek })],
    triggeringAppointmentId: 'apt_001',
  });
  assert.equal(outcome.newStrikeCount, 1);
  assert.equal(outcome.triggeredAutoCancellation, false);
});

test('validatePaymentCard checks Luhn checksum, expiry, and CVC', () => {
  const now = new Date(2026, 11, 25);
  const valid = validatePaymentCard(
    {
      cardholderName: 'Sofía Ramírez',
      cardNumber: '4242 4242 4242 4242',
      expiry: '12/28',
      cvc: '424',
    },
    now
  );
  assert.equal(valid.valid, true);
  assert.equal(valid.last4, '4242');

  const invalidLuhn = validatePaymentCard(
    {
      cardholderName: 'Sofía Ramírez',
      cardNumber: '4242 4242 4242 4241',
      expiry: '12/28',
      cvc: '424',
    },
    now
  );
  assert.equal(invalidLuhn.valid, false);

  const expired = validatePaymentCard(
    {
      cardholderName: 'Sofía Ramírez',
      cardNumber: '4242 4242 4242 4242',
      expiry: '11/26',
      cvc: '424',
    },
    now
  );
  assert.equal(expired.valid, false);
});

test('findDueReminders flags 24h and 2h upcoming scheduled appointments', () => {
  const now = new Date(2026, 11, 27, 10, 0, 0);
  const appts = [
    makeAppointment({ appointmentId: 'due_24h', date: '2026-12-28', time: '10:00' }),
    makeAppointment({ appointmentId: 'due_2h', date: '2026-12-27', time: '12:00', reminder24hSent: true }),
    makeAppointment({ appointmentId: 'far_future', date: '2027-01-10', time: '10:00' }),
  ];

  const due = findDueReminders(appts, now);
  assert.equal(due.length, 2);
  assert.equal(due[0].reminderType, 'reminder_24h');
  assert.equal(due[1].reminderType, 'reminder_2h');
});

test('getActiveWeeklyStrikes preserves upcoming ISO week strikes and resets expired weeks', async () => {
  const { getActiveWeeklyStrikes, formatDateLongEs } = await import('./bookingPolicy');
  const active = getActiveWeeklyStrikes(2, '2026-W53', '2026-W52');
  assert.deepEqual(active, { count: 2, weekKey: '2026-W53' });

  const expired = getActiveWeeklyStrikes(2, '2026-W51', '2026-W52');
  assert.deepEqual(expired, { count: 0, weekKey: '2026-W52' });

  const formatted = formatDateLongEs('2026-12-28');
  assert.ok(formatted.startsWith('Lunes'), `Expected sentence-case Spanish date, got: ${formatted}`);
  assert.ok(formatted.includes(' de '), `Expected lowercase Spanish preposition, got: ${formatted}`);
});
