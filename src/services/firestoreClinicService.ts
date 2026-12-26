import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import type {
  Appointment,
  AppointmentStatus,
  BulletinPost,
  ClinicSettings,
  NotificationLog,
  PaymentRecord,
  PolicyEvent,
  SlotLock,
  UserProfile,
  UserRole,
} from '../types';
import { DEFAULT_CLINIC_SETTINGS, DEFAULT_SERVICE_PRICES } from '../data/clinicData';
import { normalizeEmail, resolveUserRoleFromConfig } from '../utils/adminRole';
import { getIsoWeekKey, toDateStr } from '../utils/bookingPolicy';

function tsToIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string') {
    return val;
  }
  return new Date().toISOString();
}

export function generateEntityId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

async function resolveDatabaseAdminStatus(userEmail: string): Promise<{
  isAdmin: boolean;
  configuredAdminEmail: string | null;
}> {
  const adminConfigRef = doc(db, 'appConfig', 'admin');
  try {
    const snap = await getDoc(adminConfigRef);
    if (snap.exists()) {
      const data = snap.data();
      const configuredEmail = typeof data.adminEmail === 'string' ? normalizeEmail(data.adminEmail) : null;
      const role = resolveUserRoleFromConfig(userEmail, configuredEmail);
      return {
        isAdmin: role === 'admin',
        configuredAdminEmail: role === 'admin' ? configuredEmail : null,
      };
    }

    // Only reachable on the initial owner's first login before /appConfig/admin exists,
    // because Firestore rules reject non-admins on get('/appConfig/admin').
    // Seed /appConfig/admin so the single admin email is immediately configurable in the database.
    const initialEmail = normalizeEmail(userEmail);
    await setDoc(adminConfigRef, {
      configId: 'admin',
      adminEmail: initialEmail,
      updatedAt: serverTimestamp(),
    });
    return {
      isAdmin: true,
      configuredAdminEmail: initialEmail,
    };
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (code === 'permission-denied' || msg.includes('permission') || msg.includes('insufficient')) {
      return {
        isAdmin: false,
        configuredAdminEmail: null,
      };
    }
    handleFirestoreError(error, OperationType.GET, 'appConfig/admin');
  }
}

export async function ensureFirestoreUserProfile(params: {
  uid: string;
  email: string;
  displayName: string;
}): Promise<{ profile: UserProfile; configuredAdminEmail: string | null }> {
  const userRef = doc(db, 'users', params.uid);
  const { isAdmin, configuredAdminEmail } = await resolveDatabaseAdminStatus(params.email);
  const enforcedRole: UserRole = isAdmin ? 'admin' : 'patient';

  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const data = snap.data();
      if (data.role !== enforcedRole) {
        try {
          await updateDoc(userRef, {
            role: enforcedRole,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Non-blocking: security rules always evaluate /appConfig/admin directly.
        }
      }
      return {
        configuredAdminEmail,
        profile: {
          uid: data.uid,
          fullName: data.fullName,
          email: data.email,
          phone: data.phone || '',
          role: enforcedRole,
          weeklyStrikeCount: Number(data.weeklyStrikeCount || 0),
          strikeWeekKey: data.strikeWeekKey || getIsoWeekKey(toDateStr(new Date())),
          policyBlockedWeek: data.policyBlockedWeek || '',
          clinicalGoal: data.clinicalGoal || '',
          allergies: data.allergies || '',
          currentWeightKg: Number(data.currentWeightKg || 0),
          createdAt: tsToIso(data.createdAt),
          updatedAt: tsToIso(data.updatedAt),
        },
      };
    }

    const weekKey = getIsoWeekKey(toDateStr(new Date()));
    const safeName = (params.displayName || params.email.split('@')[0] || 'Paciente').slice(0, 120);

    await setDoc(userRef, {
      uid: params.uid,
      fullName: safeName.length >= 2 ? safeName : 'Paciente NutriMar',
      email: params.email.slice(0, 180),
      phone: '',
      role: enforcedRole,
      weeklyStrikeCount: 0,
      strikeWeekKey: weekKey,
      policyBlockedWeek: '',
      clinicalGoal: '',
      allergies: '',
      currentWeightKg: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const nowIso = new Date().toISOString();
    return {
      configuredAdminEmail,
      profile: {
        uid: params.uid,
        fullName: safeName.length >= 2 ? safeName : 'Paciente NutriMar',
        email: params.email,
        phone: '',
        role: enforcedRole,
        weeklyStrikeCount: 0,
        strikeWeekKey: weekKey,
        policyBlockedWeek: '',
        clinicalGoal: '',
        allergies: '',
        currentWeightKg: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${params.uid}`);
  }
}

export function subscribeClinicSettings(
  onData: (settings: ClinicSettings) => void
): () => void {
  const ref = doc(db, 'clinicSettings', 'main');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      const rawPrices = (data.servicePrices || {}) as Record<string, unknown>;
      onData({
        settingsId: 'main',
        clinicName: typeof data.clinicName === 'string' ? data.clinicName : DEFAULT_CLINIC_SETTINGS.clinicName,
        nutritionistName:
          typeof data.nutritionistName === 'string'
            ? data.nutritionistName
            : DEFAULT_CLINIC_SETTINGS.nutritionistName,
        credentials:
          typeof data.credentials === 'string' ? data.credentials : DEFAULT_CLINIC_SETTINGS.credentials,
        contactEmail:
          typeof data.contactEmail === 'string' ? data.contactEmail : DEFAULT_CLINIC_SETTINGS.contactEmail,
        contactPhone:
          typeof data.contactPhone === 'string' ? data.contactPhone : DEFAULT_CLINIC_SETTINGS.contactPhone,
        location: typeof data.location === 'string' ? data.location : DEFAULT_CLINIC_SETTINGS.location,
        hoursLabel:
          typeof data.hoursLabel === 'string' ? data.hoursLabel : DEFAULT_CLINIC_SETTINGS.hoursLabel,
        servicePrices: {
          eval_inicial: Number(rawPrices.eval_inicial) || DEFAULT_SERVICE_PRICES.eval_inicial,
          seguimiento: Number(rawPrices.seguimiento) || DEFAULT_SERVICE_PRICES.seguimiento,
          deportiva: Number(rawPrices.deportiva) || DEFAULT_SERVICE_PRICES.deportiva,
          metabolico: Number(rawPrices.metabolico) || DEFAULT_SERVICE_PRICES.metabolico,
        },
        updatedAt: tsToIso(data.updatedAt),
      });
    },
    (error) => handleFirestoreError(error, OperationType.GET, 'clinicSettings/main')
  );
}

export async function saveClinicSettingsInFirestore(
  settings: Omit<ClinicSettings, 'settingsId' | 'updatedAt'>
): Promise<void> {
  try {
    await setDoc(doc(db, 'clinicSettings', 'main'), {
      settingsId: 'main',
      clinicName: settings.clinicName.trim().slice(0, 80),
      nutritionistName: settings.nutritionistName.trim().slice(0, 120),
      credentials: settings.credentials.trim().slice(0, 160),
      contactEmail: settings.contactEmail.trim().slice(0, 180),
      contactPhone: settings.contactPhone.trim().slice(0, 30),
      location: settings.location.trim().slice(0, 180),
      hoursLabel: settings.hoursLabel.trim().slice(0, 120),
      servicePrices: {
        eval_inicial: Math.max(1, Math.min(50000, Math.round(Number(settings.servicePrices.eval_inicial) || 950))),
        seguimiento: Math.max(1, Math.min(50000, Math.round(Number(settings.servicePrices.seguimiento) || 750))),
        deportiva: Math.max(1, Math.min(50000, Math.round(Number(settings.servicePrices.deportiva) || 1100))),
        metabolico: Math.max(1, Math.min(50000, Math.round(Number(settings.servicePrices.metabolico) || 1050))),
      },
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'clinicSettings/main');
  }
}

export function subscribeBulletins(
  isAdmin: boolean,
  onData: (items: BulletinPost[]) => void
): () => void {
  const q = isAdmin
    ? query(collection(db, 'bulletins'), limit(40))
    : query(collection(db, 'bulletins'), where('published', '==', true), limit(30));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: BulletinPost[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          bulletinId: data.bulletinId,
          title: data.title,
          content: data.content,
          imageUrl: data.imageUrl || '',
          publishDate: data.publishDate,
          authorName: data.authorName,
          published: Boolean(data.published),
          createdAt: tsToIso(data.createdAt),
          updatedAt: tsToIso(data.updatedAt),
        };
      });
      items.sort((a, b) =>
        `${b.publishDate} ${b.createdAt}`.localeCompare(`${a.publishDate} ${a.createdAt}`)
      );
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'bulletins')
  );
}

export async function createBulletinInFirestore(
  bulletin: Omit<BulletinPost, 'createdAt' | 'updatedAt'>
): Promise<void> {
  try {
    await setDoc(doc(db, 'bulletins', bulletin.bulletinId), {
      bulletinId: bulletin.bulletinId,
      title: bulletin.title.trim().slice(0, 160),
      content: bulletin.content.trim().slice(0, 3000),
      imageUrl: bulletin.imageUrl,
      publishDate: bulletin.publishDate,
      authorName: bulletin.authorName.trim().slice(0, 120),
      published: bulletin.published,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `bulletins/${bulletin.bulletinId}`);
  }
}

export async function deleteBulletinInFirestore(bulletinId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'bulletins', bulletinId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `bulletins/${bulletinId}`);
  }
}

export function subscribeSlots(onData: (slots: SlotLock[]) => void): () => void {
  const q = query(
    collection(db, 'slots'),
    where('status', 'in', ['booked', 'blocked']),
    limit(250)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: SlotLock[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          slotId: data.slotId,
          date: data.date,
          time: data.time,
          status: data.status,
          appointmentId: data.appointmentId || '',
          ownerId: data.ownerId,
          createdAt: tsToIso(data.createdAt),
        };
      });
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'slots')
  );
}

export function subscribeAppointments(
  uid: string,
  isAdmin: boolean,
  onData: (items: Appointment[]) => void
): () => void {
  const q = isAdmin
    ? query(collection(db, 'appointments'), limit(150))
    : query(collection(db, 'appointments'), where('patientId', '==', uid), limit(80));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: Appointment[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          appointmentId: data.appointmentId,
          patientId: data.patientId,
          patientName: data.patientName,
          patientEmail: data.patientEmail,
          serviceId: data.serviceId,
          serviceName: data.serviceName,
          date: data.date,
          time: data.time,
          slotId: data.slotId,
          durationMinutes: Number(data.durationMinutes),
          priceMxn: Number(data.priceMxn),
          status: data.status as AppointmentStatus,
          paymentStatus: data.paymentStatus,
          paymentId: data.paymentId,
          notes: data.notes || '',
          rescheduleCount: Number(data.rescheduleCount || 0),
          weekKey: data.weekKey,
          reminder24hSent: Boolean(data.reminder24hSent),
          reminder2hSent: Boolean(data.reminder2hSent),
          createdAt: tsToIso(data.createdAt),
          updatedAt: tsToIso(data.updatedAt),
        };
      });
      items.sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'appointments')
  );
}

export function subscribePayments(
  uid: string,
  isAdmin: boolean,
  onData: (items: PaymentRecord[]) => void
): () => void {
  const q = isAdmin
    ? query(collection(db, 'payments'), limit(150))
    : query(collection(db, 'payments'), where('patientId', '==', uid), limit(80));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: PaymentRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          paymentId: data.paymentId,
          appointmentId: data.appointmentId,
          patientId: data.patientId,
          patientName: data.patientName,
          amountMxn: Number(data.amountMxn),
          currency: 'MXN',
          method: data.method,
          cardLast4: data.cardLast4,
          receiptCode: data.receiptCode,
          status: data.status,
          createdAt: tsToIso(data.createdAt),
          updatedAt: tsToIso(data.updatedAt),
        };
      });
      items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'payments')
  );
}

export function subscribeNotifications(
  uid: string,
  isAdmin: boolean,
  onData: (items: NotificationLog[]) => void
): () => void {
  const q = isAdmin
    ? query(collection(db, 'notificationLogs'), limit(120))
    : query(collection(db, 'notificationLogs'), where('recipientUid', '==', uid), limit(60));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: NotificationLog[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          logId: data.logId,
          recipientUid: data.recipientUid,
          recipientEmail: data.recipientEmail,
          appointmentId: data.appointmentId || '',
          type: data.type,
          subject: data.subject,
          bodyPreview: data.bodyPreview,
          deliveryStatus: data.deliveryStatus,
          createdAt: tsToIso(data.createdAt),
        };
      });
      items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'notificationLogs')
  );
}

export function subscribePolicyEvents(
  uid: string,
  isAdmin: boolean,
  onData: (items: PolicyEvent[]) => void
): () => void {
  const q = isAdmin
    ? query(collection(db, 'policyEvents'), limit(120))
    : query(collection(db, 'policyEvents'), where('patientId', '==', uid), limit(60));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: PolicyEvent[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          eventId: data.eventId,
          patientId: data.patientId,
          appointmentId: data.appointmentId,
          type: data.type,
          weekKey: data.weekKey,
          reason: data.reason,
          createdAt: tsToIso(data.createdAt),
        };
      });
      items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'policyEvents')
  );
}

export function subscribeAllUsersAdmin(
  configuredAdminEmail: string | null,
  onData: (items: UserProfile[]) => void
): () => void {
  const q = query(collection(db, 'users'), limit(150));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: UserProfile[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          uid: data.uid,
          fullName: data.fullName,
          email: data.email,
          phone: data.phone || '',
          role: resolveUserRoleFromConfig(
            typeof data.email === 'string' ? data.email : '',
            configuredAdminEmail
          ),
          weeklyStrikeCount: Number(data.weeklyStrikeCount || 0),
          strikeWeekKey: data.strikeWeekKey || getIsoWeekKey(toDateStr(new Date())),
          policyBlockedWeek: data.policyBlockedWeek || '',
          clinicalGoal: data.clinicalGoal || '',
          allergies: data.allergies || '',
          currentWeightKg: Number(data.currentWeightKg || 0),
          createdAt: tsToIso(data.createdAt),
          updatedAt: tsToIso(data.updatedAt),
        };
      });
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'users')
  );
}

export async function createAtomicBookingInFirestore(params: {
  appointment: Omit<Appointment, 'createdAt' | 'updatedAt'>;
  payment: Omit<PaymentRecord, 'createdAt' | 'updatedAt'>;
  notification: Omit<NotificationLog, 'createdAt'>;
}): Promise<void> {
  const batch = writeBatch(db);
  const slotRef = doc(db, 'slots', params.appointment.slotId);
  const aptRef = doc(db, 'appointments', params.appointment.appointmentId);
  const payRef = doc(db, 'payments', params.payment.paymentId);
  const notifRef = doc(db, 'notificationLogs', params.notification.logId);

  batch.set(slotRef, {
    slotId: params.appointment.slotId,
    date: params.appointment.date,
    time: params.appointment.time,
    status: 'booked',
    appointmentId: params.appointment.appointmentId,
    ownerId: params.appointment.patientId,
    createdAt: serverTimestamp(),
  });

  batch.set(aptRef, {
    ...params.appointment,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(payRef, {
    ...params.payment,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(notifRef, {
    ...params.notification,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `appointments/${params.appointment.appointmentId}`);
  }
}

export async function rescheduleInFirestore(params: {
  appointment: Appointment;
  newDate: string;
  newTime: string;
  newSlotId: string;
  newWeekKey: string;
  patientId: string;
  newStrikeCount: number;
  strikeWeekKey: string;
  policyBlockedWeek: string;
  triggeredAutoCancellation: boolean;
  appointmentsToAutoCancel: string[];
  slotsToRelease: string[];
  policyEvents: Array<Omit<PolicyEvent, 'createdAt'>>;
  notification: Omit<NotificationLog, 'createdAt'>;
}): Promise<void> {
  const batch = writeBatch(db);

  batch.delete(doc(db, 'slots', params.appointment.slotId));

  if (params.triggeredAutoCancellation) {
    for (const aptId of params.appointmentsToAutoCancel) {
      batch.update(doc(db, 'appointments', aptId), {
        status: 'auto_cancelled',
        updatedAt: serverTimestamp(),
      });
    }
    for (const slotId of params.slotsToRelease) {
      if (slotId !== params.appointment.slotId) {
        batch.delete(doc(db, 'slots', slotId));
      }
    }
  } else {
    batch.set(doc(db, 'slots', params.newSlotId), {
      slotId: params.newSlotId,
      date: params.newDate,
      time: params.newTime,
      status: 'booked',
      appointmentId: params.appointment.appointmentId,
      ownerId: params.patientId,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'appointments', params.appointment.appointmentId), {
      date: params.newDate,
      time: params.newTime,
      slotId: params.newSlotId,
      weekKey: params.newWeekKey,
      rescheduleCount: params.appointment.rescheduleCount + 1,
      reminder24hSent: false,
      reminder2hSent: false,
      updatedAt: serverTimestamp(),
    });
  }

  batch.update(doc(db, 'users', params.patientId), {
    weeklyStrikeCount: params.newStrikeCount,
    strikeWeekKey: params.strikeWeekKey,
    policyBlockedWeek: params.policyBlockedWeek,
    updatedAt: serverTimestamp(),
  });

  for (const ev of params.policyEvents) {
    batch.set(doc(db, 'policyEvents', ev.eventId), {
      ...ev,
      createdAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'notificationLogs', params.notification.logId), {
    ...params.notification,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `appointments/${params.appointment.appointmentId}`);
  }
}

export async function cancelAppointmentInFirestore(params: {
  appointment: Appointment;
  notification: Omit<NotificationLog, 'createdAt'>;
}): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'appointments', params.appointment.appointmentId), {
    status: 'cancelled',
    updatedAt: serverTimestamp(),
  });
  batch.delete(doc(db, 'slots', params.appointment.slotId));
  batch.set(doc(db, 'notificationLogs', params.notification.logId), {
    ...params.notification,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `appointments/${params.appointment.appointmentId}`);
  }
}

export async function markNoShowInFirestore(params: {
  appointment: Appointment;
  newStrikeCount: number;
  strikeWeekKey: string;
  policyBlockedWeek: string;
  triggeredAutoCancellation: boolean;
  appointmentsToAutoCancel: string[];
  slotsToRelease: string[];
  policyEvents: Array<Omit<PolicyEvent, 'createdAt'>>;
  notification: Omit<NotificationLog, 'createdAt'>;
}): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'appointments', params.appointment.appointmentId), {
    status: 'no_show',
    updatedAt: serverTimestamp(),
  });
  batch.delete(doc(db, 'slots', params.appointment.slotId));

  if (params.triggeredAutoCancellation) {
    for (const aptId of params.appointmentsToAutoCancel) {
      if (aptId !== params.appointment.appointmentId) {
        batch.update(doc(db, 'appointments', aptId), {
          status: 'auto_cancelled',
          updatedAt: serverTimestamp(),
        });
      }
    }
    for (const slotId of params.slotsToRelease) {
      if (slotId !== params.appointment.slotId) {
        batch.delete(doc(db, 'slots', slotId));
      }
    }
  }

  batch.update(doc(db, 'users', params.appointment.patientId), {
    weeklyStrikeCount: params.newStrikeCount,
    strikeWeekKey: params.strikeWeekKey,
    policyBlockedWeek: params.policyBlockedWeek,
    updatedAt: serverTimestamp(),
  });

  for (const ev of params.policyEvents) {
    batch.set(doc(db, 'policyEvents', ev.eventId), {
      ...ev,
      createdAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'notificationLogs', params.notification.logId), {
    ...params.notification,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `appointments/${params.appointment.appointmentId}`);
  }
}

export async function updateAppointmentAdminStatusInFirestore(
  appointmentId: string,
  status: AppointmentStatus,
  extraFields?: Partial<Pick<Appointment, 'reminder24hSent' | 'reminder2hSent'>>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'appointments', appointmentId), {
      status,
      ...(extraFields || {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `appointments/${appointmentId}`);
  }
}

export async function updateUserProfileInFirestore(
  uid: string,
  updates: Partial<
    Pick<
      UserProfile,
      | 'fullName'
      | 'phone'
      | 'clinicalGoal'
      | 'allergies'
      | 'currentWeightKg'
      | 'weeklyStrikeCount'
      | 'policyBlockedWeek'
    >
  >
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function refundPaymentInFirestore(
  paymentId: string,
  appointmentId: string
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'payments', paymentId), {
    status: 'refunded',
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'appointments', appointmentId), {
    paymentStatus: 'refunded',
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `payments/${paymentId}`);
  }
}

export async function toggleBlockSlotInFirestore(params: {
  slotId: string;
  date: string;
  time: string;
  adminUid: string;
  currentlyBlocked: boolean;
}): Promise<void> {
  const ref = doc(db, 'slots', params.slotId);
  try {
    if (params.currentlyBlocked) {
      await deleteDoc(ref);
    } else {
      await setDoc(ref, {
        slotId: params.slotId,
        date: params.date,
        time: params.time,
        status: 'blocked',
        appointmentId: '',
        ownerId: params.adminUid,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `slots/${params.slotId}`);
  }
}

export async function logNotificationInFirestore(
  notification: Omit<NotificationLog, 'createdAt'>
): Promise<void> {
  try {
    await setDoc(doc(db, 'notificationLogs', notification.logId), {
      ...notification,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `notificationLogs/${notification.logId}`);
  }
}
