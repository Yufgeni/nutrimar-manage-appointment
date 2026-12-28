import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { LogOut, Mail, Menu, Phone, X } from 'lucide-react';
import { auth, googleProvider } from './firebase';
import type {
  Appointment,
  AppRoute,
  BulletinPost,
  ClinicSettings,
  ConsultationService,
  NotificationLog,
  PaymentCardInput,
  PaymentRecord,
  PolicyEvent,
  SlotLock,
  UserProfile,
} from './types';
import { createDeterministicDemoDataset, getServicesWithPrices } from './data/clinicData';
import {
  buildSlotId,
  evaluateWeeklyStrikePolicy,
  findDueReminders,
  formatCurrencyMxn,
  formatDateShortEs,
  getIsoWeekKey,
  isSlotAvailable,
  WEEKLY_STRIKE_LIMIT,
} from './utils/bookingPolicy';
import { processOnlinePayment, sendClinicEmail } from './services/clinicApi';
import {
  cancelAppointmentInFirestore,
  createAtomicBookingInFirestore,
  createBulletinInFirestore,
  deleteBulletinInFirestore,
  ensureFirestoreUserProfile,
  generateEntityId,
  logNotificationInFirestore,
  markNoShowInFirestore,
  refundPaymentInFirestore,
  rescheduleInFirestore,
  saveClinicSettingsInFirestore,
  subscribeAllUsersAdmin,
  subscribeAppointments,
  subscribeBulletins,
  subscribeClinicSettings,
  subscribeNotifications,
  subscribePayments,
  subscribePolicyEvents,
  subscribeSlots,
  toggleBlockSlotInFirestore,
  updateAppointmentAdminStatusInFirestore,
  updateUserProfileInFirestore,
} from './services/firestoreClinicService';
import { AuthModal } from './components/AuthModal';
import { BookingCalendarView } from './components/BookingCalendarView';
import { BulletinFeedView } from './components/BulletinFeedView';
import { PatientPortalView } from './components/PatientPortalView';
import { AdminDashboardView } from './components/AdminDashboardView';

type SessionMode = 'guest' | 'firebase';

export default function App() {
  const initialDemo = useMemo(() => createDeterministicDemoDataset(new Date()), []);

  const [route, setRoute] = useState<AppRoute>('book');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Direct Firebase Auth State (Role resolved strictly from Firestore /appConfig/admin)
  const [authReady, setAuthReady] = useState(false);
  const [sessionMode, setSessionMode] = useState<SessionMode>('guest');
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [configuredAdminEmail, setConfiguredAdminEmail] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  // Live Clinic State (public settings & bulletins have immediate defaults until Firestore emits)
  const [clinicSettings, setClinicSettings] = useState<ClinicSettings>(initialDemo.clinicSettings);
  const [bulletins, setBulletins] = useState<BulletinPost[]>(initialDemo.bulletins);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [slots, setSlots] = useState<SlotLock[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [policyEvents, setPolicyEvents] = useState<PolicyEvent[]>([]);
  const [notifications, setNotifications] = useState<NotificationLog[]>([]);

  const services = useMemo(() => getServicesWithPrices(clinicSettings), [clinicSettings]);
  const latestBulletin = useMemo(
    () => bulletins.find((b) => b.published) || null,
    [bulletins]
  );

  // Subscribe to Firebase Auth state and resolve sole DB-configured admin email
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser && fbUser.email) {
        try {
          const { profile, configuredAdminEmail: adminEmail } = await ensureFirestoreUserProfile({
            uid: fbUser.uid,
            email: fbUser.email,
            displayName: fbUser.displayName || fbUser.email.split('@')[0],
          });
          setSessionMode('firebase');
          setCurrentUser(profile);
          setConfiguredAdminEmail(adminEmail);
          setAuthModalOpen(false);
          if (profile.role === 'admin') {
            setRoute('admin');
          }
        } catch (err) {
          setAuthError(
            err instanceof Error ? err.message : 'No se pudo cargar tu perfil desde Firebase.'
          );
        }
      } else {
        setSessionMode('guest');
        setCurrentUser(null);
        setConfiguredAdminEmail(null);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  // Reset scroll to top on view navigation so headers and KPIs are never clipped
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [route]);

  // Public Firestore sync for clinic settings & published daily bulletins
  useEffect(() => {
    const unsubSettings = subscribeClinicSettings(setClinicSettings);
    const unsubBulletins = subscribeBulletins(currentUser?.role === 'admin', (remoteBulletins) => {
      if (remoteBulletins.length > 0 || sessionMode === 'firebase') {
        setBulletins(remoteBulletins);
      }
    });
    return () => {
      unsubSettings();
      unsubBulletins();
    };
  }, [sessionMode, currentUser?.role]);

  // Attach authenticated Firestore listeners in firebase mode
  useEffect(() => {
    if (!authReady || sessionMode !== 'firebase' || !currentUser) {
      return;
    }

    const uid = currentUser.uid;
    const isAdmin = currentUser.role === 'admin';
    const unsubs: Array<() => void> = [];

    unsubs.push(subscribeSlots(setSlots));
    unsubs.push(subscribeAppointments(uid, isAdmin, setAppointments));
    unsubs.push(subscribePayments(uid, isAdmin, setPayments));
    unsubs.push(subscribeNotifications(uid, isAdmin, setNotifications));
    unsubs.push(subscribePolicyEvents(uid, isAdmin, setPolicyEvents));
    if (isAdmin) {
      unsubs.push(subscribeAllUsersAdmin(configuredAdminEmail, setUsers));
    }

    return () => {
      for (const unsub of unsubs) {
        unsub();
      }
    };
  }, [authReady, sessionMode, currentUser, configuredAdminEmail]);

  async function handleGoogleSignIn() {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'No se pudo completar el inicio de sesión con Google.'
      );
    } finally {
      setIsSigningIn(false);
    }
  }

  async function handleSignOut() {
    if (sessionMode === 'firebase') {
      await signOut(auth);
    }
    setCurrentUser(null);
    setConfiguredAdminEmail(null);
    setSessionMode('guest');
    setUsers([]);
    setAppointments([]);
    setSlots([]);
    setPayments([]);
    setPolicyEvents([]);
    setNotifications([]);
    setRoute('book');
    setMobileMenuOpen(false);
  }

  function navigateTo(target: AppRoute) {
    setMobileMenuOpen(false);
    if (target !== 'book' && target !== 'bulletin' && !currentUser) {
      setAuthModalOpen(true);
      return;
    }
    if (target === 'admin' && currentUser?.role !== 'admin') {
      setRoute('appointments');
      return;
    }
    setRoute(target);
  }

  // --- Booking Action (Atomic Slot Lock + Online Payment + Email Confirmation) ---
  async function handleConfirmBooking(params: {
    service: ConsultationService;
    date: string;
    time: string;
    notes: string;
    card: PaymentCardInput;
  }): Promise<{ appointment: Appointment; receiptCode: string; emailStatus: string }> {
    if (!currentUser) {
      throw new Error('Debes iniciar sesión para reservar.');
    }

    const slotId = buildSlotId(params.date, params.time);
    if (!isSlotAvailable(slotId, slots)) {
      throw new Error('Ese horario ya no está disponible.');
    }

    const payRes = await processOnlinePayment({
      amountMxn: params.service.priceMxn,
      serviceName: params.service.name,
      card: params.card,
    });

    const appointmentId = generateEntityId('apt');
    const weekKey = getIsoWeekKey(params.date);
    const nowIso = new Date().toISOString();

    const appointmentCore = {
      appointmentId,
      patientId: currentUser.uid,
      patientName: currentUser.fullName,
      patientEmail: currentUser.email,
      serviceId: params.service.id,
      serviceName: params.service.name,
      date: params.date,
      time: params.time,
      slotId,
      durationMinutes: params.service.durationMinutes,
      priceMxn: params.service.priceMxn,
      status: 'scheduled' as const,
      paymentStatus: 'paid' as const,
      paymentId: payRes.paymentId,
      notes: params.notes.slice(0, 500),
      rescheduleCount: 0,
      weekKey,
      reminder24hSent: false,
      reminder2hSent: false,
    };

    const paymentCore = {
      paymentId: payRes.paymentId,
      appointmentId,
      patientId: currentUser.uid,
      patientName: currentUser.fullName,
      amountMxn: params.service.priceMxn,
      currency: 'MXN' as const,
      method: 'card' as const,
      cardLast4: payRes.cardLast4,
      receiptCode: payRes.receiptCode,
      status: 'paid' as const,
    };

    const subject = `Cita confirmada — ${params.service.name} (${clinicSettings.clinicName})`;
    const bodyText = `Hola ${currentUser.fullName}, tu cita de ${params.service.name} en ${clinicSettings.clinicName} quedó confirmada para el ${params.date} a las ${params.time} h. Folio de pago ${payRes.receiptCode} por ${formatCurrencyMxn(params.service.priceMxn)}. Recibirás recordatorios automáticos 24 h y 2 h antes. Contacto: ${clinicSettings.contactEmail} · ${clinicSettings.contactPhone}.`;
    const mailRes = await sendClinicEmail({
      to: currentUser.email,
      subject,
      body: bodyText,
    });

    const notificationCore = {
      logId: generateEntityId('not'),
      recipientUid: currentUser.uid,
      recipientEmail: currentUser.email,
      appointmentId,
      type: 'booking_confirmed' as const,
      subject,
      bodyPreview: bodyText,
      deliveryStatus: mailRes.deliveryStatus,
    };

    if (sessionMode === 'firebase') {
      await createAtomicBookingInFirestore({
        appointment: appointmentCore,
        payment: paymentCore,
        notification: notificationCore,
      });
    } else {
      const fullAppointment: Appointment = {
        ...appointmentCore,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const fullPayment: PaymentRecord = {
        ...paymentCore,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const fullSlot: SlotLock = {
        slotId,
        date: params.date,
        time: params.time,
        status: 'booked',
        appointmentId,
        ownerId: currentUser.uid,
        createdAt: nowIso,
      };
      const fullNotification: NotificationLog = {
        ...notificationCore,
        createdAt: nowIso,
      };
      setSlots((prev) => [...prev, fullSlot]);
      setAppointments((prev) =>
        [...prev, fullAppointment].sort((a, b) =>
          `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)
        )
      );
      setPayments((prev) => [fullPayment, ...prev]);
      setNotifications((prev) => [fullNotification, ...prev]);
    }

    return {
      appointment: { ...appointmentCore, createdAt: nowIso, updatedAt: nowIso },
      receiptCode: payRes.receiptCode,
      emailStatus:
        mailRes.deliveryStatus === 'sent_smtp' ? 'enviado por SMTP' : 'registrado en buzón',
    };
  }

  // --- Patient Reschedule Action (Evaluates 3-Strike Weekly Auto-Cancellation Policy) ---
  async function handleRescheduleAppointment(params: {
    appointment: Appointment;
    newDate: string;
    newTime: string;
  }): Promise<{ triggeredAutoCancellation: boolean; newStrikeCount: number }> {
    if (!currentUser) throw new Error('Sesión requerida.');
    const newSlotId = buildSlotId(params.newDate, params.newTime);
    const eventWeekKey = params.appointment.weekKey || getIsoWeekKey(params.appointment.date);
    const newWeekKey = getIsoWeekKey(params.newDate);
    const nowIso = new Date().toISOString();

    const patientAppts = appointments.filter((a) => a.patientId === currentUser.uid);
    const outcome = evaluateWeeklyStrikePolicy({
      currentStrikeCount: currentUser.weeklyStrikeCount,
      currentStrikeWeekKey: currentUser.strikeWeekKey,
      eventWeekKey,
      eventType: 'reschedule',
      patientAppointments: patientAppts,
      triggeringAppointmentId: params.appointment.appointmentId,
    });

    const newPolicyEvents: Array<Omit<PolicyEvent, 'createdAt'>> = [
      {
        eventId: generateEntityId('pol'),
        patientId: currentUser.uid,
        appointmentId: params.appointment.appointmentId,
        type: 'reschedule',
        weekKey: eventWeekKey,
        reason: `Reagendamiento #${outcome.newStrikeCount} de ${WEEKLY_STRIKE_LIMIT} en la semana ${eventWeekKey}.`,
      },
    ];

    if (outcome.triggeredAutoCancellation) {
      newPolicyEvents.push({
        eventId: generateEntityId('pol'),
        patientId: currentUser.uid,
        appointmentId: params.appointment.appointmentId,
        type: 'auto_cancellation',
        weekKey: eventWeekKey,
        reason: `Política automática aplicada: ${WEEKLY_STRIKE_LIMIT} incidencias en la semana ${eventWeekKey}. Citas canceladas y horarios liberados.`,
      });
    }

    const emailSubject = outcome.triggeredAutoCancellation
      ? `Cancelación automática por política semanal — ${clinicSettings.clinicName}`
      : `Cita reagendada (${formatDateShortEs(params.newDate)} · ${params.newTime} h)`;
    const emailBody = outcome.triggeredAutoCancellation
      ? `Hola ${currentUser.fullName}, acumulaste ${WEEKLY_STRIKE_LIMIT} faltas o reagendamientos en la semana ${eventWeekKey}. Conforme a la política clínica de ${clinicSettings.clinicName}, tus citas programadas de esta semana fueron canceladas automáticamente y los horarios quedaron liberados.`
      : `Hola ${currentUser.fullName}, tu cita de ${params.appointment.serviceName} fue reagendada al ${params.newDate} a las ${params.newTime} h. Incidencias acumuladas esta semana: ${outcome.newStrikeCount} de ${WEEKLY_STRIKE_LIMIT}.`;

    const mailRes = await sendClinicEmail({
      to: currentUser.email,
      subject: emailSubject,
      body: emailBody,
    });

    const notificationCore = {
      logId: generateEntityId('not'),
      recipientUid: currentUser.uid,
      recipientEmail: currentUser.email,
      appointmentId: params.appointment.appointmentId,
      type: outcome.triggeredAutoCancellation
        ? ('auto_cancelled' as const)
        : ('rescheduled' as const),
      subject: emailSubject,
      bodyPreview: emailBody,
      deliveryStatus: mailRes.deliveryStatus,
    };

    if (sessionMode === 'firebase') {
      await rescheduleInFirestore({
        appointment: params.appointment,
        newDate: params.newDate,
        newTime: params.newTime,
        newSlotId,
        newWeekKey,
        patientId: currentUser.uid,
        newStrikeCount: outcome.newStrikeCount,
        strikeWeekKey: outcome.strikeWeekKey,
        policyBlockedWeek: outcome.policyBlockedWeek,
        triggeredAutoCancellation: outcome.triggeredAutoCancellation,
        appointmentsToAutoCancel: outcome.appointmentsToAutoCancel,
        slotsToRelease: outcome.slotsToRelease,
        policyEvents: newPolicyEvents,
        notification: notificationCore,
      });
    } else {
      const releasedSet = new Set([params.appointment.slotId, ...outcome.slotsToRelease]);
      setSlots((prev) => {
        const filtered = prev.filter((s) => !releasedSet.has(s.slotId));
        if (outcome.triggeredAutoCancellation) return filtered;
        return [
          ...filtered,
          {
            slotId: newSlotId,
            date: params.newDate,
            time: params.newTime,
            status: 'booked',
            appointmentId: params.appointment.appointmentId,
            ownerId: currentUser.uid,
            createdAt: nowIso,
          },
        ];
      });

      const autoCancelSet = new Set(outcome.appointmentsToAutoCancel);
      setAppointments((prev) =>
        prev.map((a) => {
          if (outcome.triggeredAutoCancellation && autoCancelSet.has(a.appointmentId)) {
            return { ...a, status: 'auto_cancelled', updatedAt: nowIso };
          }
          if (!outcome.triggeredAutoCancellation && a.appointmentId === params.appointment.appointmentId) {
            return {
              ...a,
              date: params.newDate,
              time: params.newTime,
              slotId: newSlotId,
              weekKey: newWeekKey,
              rescheduleCount: a.rescheduleCount + 1,
              reminder24hSent: false,
              reminder2hSent: false,
              updatedAt: nowIso,
            };
          }
          return a;
        })
      );

      setPolicyEvents((prev) => [
        ...newPolicyEvents.map((e) => ({ ...e, createdAt: nowIso })),
        ...prev,
      ]);
      setNotifications((prev) => [{ ...notificationCore, createdAt: nowIso }, ...prev]);
    }

    const updatedUser: UserProfile = {
      ...currentUser,
      weeklyStrikeCount: outcome.newStrikeCount,
      strikeWeekKey: outcome.strikeWeekKey,
      policyBlockedWeek: outcome.policyBlockedWeek,
      updatedAt: nowIso,
    };
    setCurrentUser(updatedUser);
    setUsers((prev) => prev.map((u) => (u.uid === updatedUser.uid ? updatedUser : u)));

    return {
      triggeredAutoCancellation: outcome.triggeredAutoCancellation,
      newStrikeCount: outcome.newStrikeCount,
    };
  }

  async function handleCancelAppointment(appt: Appointment) {
    const nowIso = new Date().toISOString();
    const subject = `Cita cancelada — ${appt.serviceName}`;
    const bodyText = `Tu cita del ${appt.date} a las ${appt.time} h fue cancelada y el horario quedó liberado en ${clinicSettings.clinicName}.`;
    const mailRes = await sendClinicEmail({
      to: appt.patientEmail,
      subject,
      body: bodyText,
    });
    const notificationCore = {
      logId: generateEntityId('not'),
      recipientUid: appt.patientId,
      recipientEmail: appt.patientEmail,
      appointmentId: appt.appointmentId,
      type: 'auto_cancelled' as const,
      subject,
      bodyPreview: bodyText,
      deliveryStatus: mailRes.deliveryStatus,
    };

    if (sessionMode === 'firebase') {
      await cancelAppointmentInFirestore({ appointment: appt, notification: notificationCore });
    } else {
      setAppointments((prev) =>
        prev.map((a) =>
          a.appointmentId === appt.appointmentId ? { ...a, status: 'cancelled', updatedAt: nowIso } : a
        )
      );
      setSlots((prev) => prev.filter((s) => s.slotId !== appt.slotId));
      setNotifications((prev) => [{ ...notificationCore, createdAt: nowIso }, ...prev]);
    }
  }

  // --- Admin Actions ---
  async function handleMarkNoShow(
    appt: Appointment
  ): Promise<{ triggeredAutoCancellation: boolean; newStrikeCount: number }> {
    const targetPatient = users.find((u) => u.uid === appt.patientId);
    const eventWeekKey = appt.weekKey || getIsoWeekKey(appt.date);
    const nowIso = new Date().toISOString();

    const patientAppts = appointments.filter((a) => a.patientId === appt.patientId);
    const outcome = evaluateWeeklyStrikePolicy({
      currentStrikeCount: targetPatient?.weeklyStrikeCount || 0,
      currentStrikeWeekKey: targetPatient?.strikeWeekKey || eventWeekKey,
      eventWeekKey,
      eventType: 'no_show',
      patientAppointments: patientAppts,
      triggeringAppointmentId: appt.appointmentId,
    });

    const newPolicyEvents: Array<Omit<PolicyEvent, 'createdAt'>> = [
      {
        eventId: generateEntityId('pol'),
        patientId: appt.patientId,
        appointmentId: appt.appointmentId,
        type: 'no_show',
        weekKey: eventWeekKey,
        reason: `Inasistencia registrada por consultorio (${outcome.newStrikeCount}/${WEEKLY_STRIKE_LIMIT} en ${eventWeekKey}).`,
      },
    ];
    if (outcome.triggeredAutoCancellation) {
      newPolicyEvents.push({
        eventId: generateEntityId('pol'),
        patientId: appt.patientId,
        appointmentId: appt.appointmentId,
        type: 'auto_cancellation',
        weekKey: eventWeekKey,
        reason: `Cancelación automática activada al alcanzar ${WEEKLY_STRIKE_LIMIT} faltas o reagendamientos en la semana ${eventWeekKey}.`,
      });
    }

    const subject = outcome.triggeredAutoCancellation
      ? `Cancelación automática por 3 incidencias semanales — ${clinicSettings.clinicName}`
      : `Aviso de inasistencia (${outcome.newStrikeCount}/${WEEKLY_STRIKE_LIMIT} esta semana)`;
    const bodyText = outcome.triggeredAutoCancellation
      ? `Hola ${appt.patientName}, registraste ${WEEKLY_STRIKE_LIMIT} faltas o reagendamientos en la semana ${eventWeekKey}. Tus citas activas de esta semana fueron canceladas automáticamente.`
      : `Hola ${appt.patientName}, se registró tu inasistencia a la cita del ${appt.date} a las ${appt.time} h. Acumulas ${outcome.newStrikeCount} de ${WEEKLY_STRIKE_LIMIT} incidencias esta semana.`;

    const mailRes = await sendClinicEmail({
      to: appt.patientEmail,
      subject,
      body: bodyText,
    });

    const notificationCore = {
      logId: generateEntityId('not'),
      recipientUid: appt.patientId,
      recipientEmail: appt.patientEmail,
      appointmentId: appt.appointmentId,
      type: 'auto_cancelled' as const,
      subject,
      bodyPreview: bodyText,
      deliveryStatus: mailRes.deliveryStatus,
    };

    if (sessionMode === 'firebase') {
      await markNoShowInFirestore({
        appointment: appt,
        newStrikeCount: outcome.newStrikeCount,
        strikeWeekKey: outcome.strikeWeekKey,
        policyBlockedWeek: outcome.policyBlockedWeek,
        triggeredAutoCancellation: outcome.triggeredAutoCancellation,
        appointmentsToAutoCancel: outcome.appointmentsToAutoCancel,
        slotsToRelease: outcome.slotsToRelease,
        policyEvents: newPolicyEvents,
        notification: notificationCore,
      });
    } else {
      const releasedSlots = new Set([appt.slotId, ...outcome.slotsToRelease]);
      const autoCancelIds = new Set(outcome.appointmentsToAutoCancel);

      setSlots((prev) => prev.filter((s) => !releasedSlots.has(s.slotId)));
      setAppointments((prev) =>
        prev.map((a) => {
          if (a.appointmentId === appt.appointmentId) {
            return { ...a, status: 'no_show', updatedAt: nowIso };
          }
          if (outcome.triggeredAutoCancellation && autoCancelIds.has(a.appointmentId)) {
            return { ...a, status: 'auto_cancelled', updatedAt: nowIso };
          }
          return a;
        })
      );
      setUsers((prev) =>
        prev.map((u) =>
          u.uid === appt.patientId
            ? {
                ...u,
                weeklyStrikeCount: outcome.newStrikeCount,
                strikeWeekKey: outcome.strikeWeekKey,
                policyBlockedWeek: outcome.policyBlockedWeek,
                updatedAt: nowIso,
              }
            : u
        )
      );
      setPolicyEvents((prev) => [
        ...newPolicyEvents.map((e) => ({ ...e, createdAt: nowIso })),
        ...prev,
      ]);
      setNotifications((prev) => [{ ...notificationCore, createdAt: nowIso }, ...prev]);
    }

    return {
      triggeredAutoCancellation: outcome.triggeredAutoCancellation,
      newStrikeCount: outcome.newStrikeCount,
    };
  }

  async function handleCompleteAppointment(appt: Appointment) {
    const nowIso = new Date().toISOString();
    if (sessionMode === 'firebase') {
      await updateAppointmentAdminStatusInFirestore(appt.appointmentId, 'completed');
    } else {
      setAppointments((prev) =>
        prev.map((a) =>
          a.appointmentId === appt.appointmentId ? { ...a, status: 'completed', updatedAt: nowIso } : a
        )
      );
    }
  }

  async function handleSendManualReminder(appt: Appointment) {
    const nowIso = new Date().toISOString();
    const subject = `Recordatorio de consulta — ${formatDateShortEs(appt.date)} · ${appt.time} h`;
    const bodyText = `Hola ${appt.patientName}, te recordamos tu consulta de ${appt.serviceName} el ${appt.date} a las ${appt.time} h en ${clinicSettings.clinicName} con ${clinicSettings.nutritionistName}.`;
    const mailRes = await sendClinicEmail({
      to: appt.patientEmail,
      subject,
      body: bodyText,
    });
    const logCore = {
      logId: generateEntityId('not'),
      recipientUid: appt.patientId,
      recipientEmail: appt.patientEmail,
      appointmentId: appt.appointmentId,
      type: 'reminder_24h' as const,
      subject,
      bodyPreview: bodyText,
      deliveryStatus: mailRes.deliveryStatus,
    };

    if (sessionMode === 'firebase') {
      await updateAppointmentAdminStatusInFirestore(appt.appointmentId, 'scheduled', {
        reminder24hSent: true,
      });
      await logNotificationInFirestore(logCore);
    } else {
      setAppointments((prev) =>
        prev.map((a) =>
          a.appointmentId === appt.appointmentId
            ? { ...a, reminder24hSent: true, updatedAt: nowIso }
            : a
        )
      );
      setNotifications((prev) => [{ ...logCore, createdAt: nowIso }, ...prev]);
    }
  }

  async function handleRunAutomatedReminders(): Promise<number> {
    const due = findDueReminders(appointments, new Date());
    const nowIso = new Date().toISOString();
    let count = 0;
    for (const item of due) {
      const label = item.reminderType === 'reminder_2h' ? '2 h antes' : '24 h antes';
      const subject = `Recordatorio automático (${label}) — ${item.appointment.serviceName}`;
      const bodyText = `Hola ${item.appointment.patientName}, tu consulta nutricional en ${clinicSettings.clinicName} es el ${item.appointment.date} a las ${item.appointment.time} h.`;
      const mailRes = await sendClinicEmail({
        to: item.appointment.patientEmail,
        subject,
        body: bodyText,
      });
      const logCore = {
        logId: generateEntityId('not'),
        recipientUid: item.appointment.patientId,
        recipientEmail: item.appointment.patientEmail,
        appointmentId: item.appointment.appointmentId,
        type: item.reminderType,
        subject,
        bodyPreview: bodyText,
        deliveryStatus: mailRes.deliveryStatus,
      };
      const flagUpdate =
        item.reminderType === 'reminder_2h' ? { reminder2hSent: true } : { reminder24hSent: true };

      if (sessionMode === 'firebase') {
        await updateAppointmentAdminStatusInFirestore(
          item.appointment.appointmentId,
          'scheduled',
          flagUpdate
        );
        await logNotificationInFirestore(logCore);
      } else {
        setAppointments((prev) =>
          prev.map((a) =>
            a.appointmentId === item.appointment.appointmentId
              ? { ...a, ...flagUpdate, updatedAt: nowIso }
              : a
          )
        );
        setNotifications((prev) => [{ ...logCore, createdAt: nowIso }, ...prev]);
      }
      count += 1;
    }
    return count;
  }

  async function handleRefundPayment(payment: PaymentRecord) {
    const nowIso = new Date().toISOString();
    if (sessionMode === 'firebase') {
      await refundPaymentInFirestore(payment.paymentId, payment.appointmentId);
    } else {
      setPayments((prev) =>
        prev.map((p) =>
          p.paymentId === payment.paymentId ? { ...p, status: 'refunded', updatedAt: nowIso } : p
        )
      );
      setAppointments((prev) =>
        prev.map((a) =>
          a.appointmentId === payment.appointmentId
            ? { ...a, paymentStatus: 'refunded', updatedAt: nowIso }
            : a
        )
      );
    }
  }

  async function handleUpdateOwnProfile(updates: {
    phone: string;
    clinicalGoal: string;
    allergies: string;
  }) {
    if (!currentUser) return;
    const nowIso = new Date().toISOString();
    if (sessionMode === 'firebase') {
      await updateUserProfileInFirestore(currentUser.uid, updates);
    }
    const updated: UserProfile = { ...currentUser, ...updates, updatedAt: nowIso };
    setCurrentUser(updated);
    setUsers((prev) => prev.map((u) => (u.uid === updated.uid ? updated : u)));
  }

  async function handleUpdatePatientClinical(
    uid: string,
    updates: {
      clinicalGoal: string;
      allergies: string;
      currentWeightKg: number;
      phone: string;
    }
  ) {
    const nowIso = new Date().toISOString();
    if (sessionMode === 'firebase') {
      await updateUserProfileInFirestore(uid, updates);
    }
    setUsers((prev) =>
      prev.map((u) => (u.uid === uid ? { ...u, ...updates, updatedAt: nowIso } : u))
    );
  }

  async function handleResetPatientPolicyLock(uid: string) {
    const nowIso = new Date().toISOString();
    if (sessionMode === 'firebase') {
      await updateUserProfileInFirestore(uid, {
        weeklyStrikeCount: 0,
        policyBlockedWeek: '',
      });
    }
    setUsers((prev) =>
      prev.map((u) =>
        u.uid === uid
          ? { ...u, weeklyStrikeCount: 0, policyBlockedWeek: '', updatedAt: nowIso }
          : u
      )
    );
    if (currentUser?.uid === uid) {
      setCurrentUser((prev) =>
        prev ? { ...prev, weeklyStrikeCount: 0, policyBlockedWeek: '', updatedAt: nowIso } : prev
      );
    }
  }

  async function handleToggleBlockSlot(date: string, time: string) {
    if (!currentUser) return;
    const slotId = buildSlotId(date, time);
    const existing = slots.find((s) => s.slotId === slotId);
    const currentlyBlocked = existing?.status === 'blocked';
    const nowIso = new Date().toISOString();

    if (sessionMode === 'firebase') {
      await toggleBlockSlotInFirestore({
        slotId,
        date,
        time,
        adminUid: currentUser.uid,
        currentlyBlocked,
      });
    } else {
      setSlots((prev) => {
        if (currentlyBlocked) {
          return prev.filter((s) => s.slotId !== slotId);
        }
        return [
          ...prev,
          {
            slotId,
            date,
            time,
            status: 'blocked',
            appointmentId: '',
            ownerId: currentUser.uid,
            createdAt: nowIso,
          },
        ];
      });
    }
  }

  // --- Admin Daily Bulletin Actions ---
  async function handlePublishBulletin(params: {
    title: string;
    content: string;
    imageUrl: string;
    publishDate: string;
    authorName: string;
  }) {
    if (!currentUser || currentUser.role !== 'admin') {
      throw new Error('Solo el administrador titular puede publicar boletines.');
    }
    const bulletinId = generateEntityId('bul');
    const nowIso = new Date().toISOString();
    const core = {
      bulletinId,
      title: params.title,
      content: params.content,
      imageUrl: params.imageUrl,
      publishDate: params.publishDate,
      authorName: params.authorName,
      published: true,
    };

    if (sessionMode === 'firebase') {
      await createBulletinInFirestore(core);
    } else {
      const fullPost: BulletinPost = {
        ...core,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      setBulletins((prev) =>
        [fullPost, ...prev].sort((a, b) =>
          `${b.publishDate} ${b.createdAt}`.localeCompare(`${a.publishDate} ${a.createdAt}`)
        )
      );
    }
  }

  async function handleDeleteBulletin(bulletinId: string) {
    if (!currentUser || currentUser.role !== 'admin') {
      throw new Error('Solo el administrador titular puede eliminar boletines.');
    }
    if (sessionMode === 'firebase') {
      await deleteBulletinInFirestore(bulletinId);
    } else {
      setBulletins((prev) => prev.filter((b) => b.bulletinId !== bulletinId));
    }
  }

  // --- Admin Clinic Contact & Prices Settings Action ---
  async function handleSaveClinicSettings(
    next: Omit<ClinicSettings, 'settingsId' | 'updatedAt'>
  ) {
    if (!currentUser || currentUser.role !== 'admin') {
      throw new Error('Solo el administrador titular puede editar contacto y precios.');
    }
    const nowIso = new Date().toISOString();
    if (sessionMode === 'firebase') {
      await saveClinicSettingsInFirestore(next);
    }
    setClinicSettings({
      ...next,
      settingsId: 'main',
      updatedAt: nowIso,
    });
  }

  const navItems: Array<{ id: AppRoute; label: string }> = [
    { id: 'book', label: 'Reservar' },
    { id: 'bulletin', label: 'Boletín' },
    { id: 'appointments', label: 'Mis citas' },
    { id: 'payments', label: 'Pagos' },
    { id: 'profile', label: 'Mi perfil' },
    ...(currentUser?.role === 'admin' ? [{ id: 'admin' as const, label: 'Panel clínico' }] : []),
  ];

  return (
    <div className="min-h-screen flex flex-col bg-linen text-ink">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-linen/95 backdrop-blur-sm border-b border-linen-border">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href="#inicio"
            onClick={(e) => {
              e.preventDefault();
              setRoute('book');
            }}
            className="font-display text-lg font-bold tracking-tight text-ink whitespace-nowrap shrink-0"
          >
            {clinicSettings.clinicName}
          </a>

          {/* Zone 2: Concise Single-Line Navigation Links */}
          <nav
            className="hidden md:flex items-center gap-6 text-sm font-medium text-ink-secondary"
            aria-label="Navegación principal"
          >
            {navItems.map((item) => {
              const active = route === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    active
                      ? 'text-ink border-sage'
                      : 'border-transparent hover:text-ink hover:border-linen-border-strong'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Action (or Account Trigger + Mobile Menu) */}
          <div className="flex items-center gap-3 shrink-0">
            {currentUser ? (
              <div className="hidden md:flex items-center gap-3">
                <span className="text-xs text-ink-secondary max-w-[160px] truncate">
                  {currentUser.fullName}
                </span>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  aria-label="Cerrar sesión"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-ink bg-linen-muted hover:bg-linen-border rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Salir</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-4 py-2 text-xs font-semibold text-linen-card bg-sage hover:bg-sage-hover rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Iniciar sesión
              </button>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Cerrar menú' : 'Abrir menú de navegación'}
              aria-expanded={mobileMenuOpen}
              className="md:hidden p-2 text-ink-secondary hover:bg-linen-muted rounded-lg"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Navigation */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-linen-border bg-linen-card px-4 py-3 space-y-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium ${
                  route === item.id
                    ? 'bg-sage/20 text-sage-deep'
                    : 'text-ink-secondary hover:bg-linen-muted'
                }`}
              >
                {item.label}
              </button>
            ))}
            {currentUser && (
              <div className="pt-2 mt-2 border-t border-linen-border flex items-center justify-between px-3 py-2">
                <span className="text-xs text-ink-secondary truncate">{currentUser.fullName}</span>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="text-xs font-medium text-red-700"
                >
                  Cerrar sesión
                </button>
              </div>
            )}
          </div>
        )}
      </header>

      {/* Main Content Container */}
      <main id="inicio" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
        {route === 'book' && (
          <BookingCalendarView
            currentUser={currentUser}
            slots={slots}
            clinicSettings={clinicSettings}
            services={services}
            latestBulletin={latestBulletin}
            onOpenAuth={() => setAuthModalOpen(true)}
            onConfirmBooking={handleConfirmBooking}
            onGoToAppointments={() => navigateTo('appointments')}
            onGoToBulletin={() => setRoute('bulletin')}
          />
        )}

        {route === 'bulletin' && (
          <BulletinFeedView
            bulletins={bulletins}
            clinicSettings={clinicSettings}
            onGoToBook={() => setRoute('book')}
          />
        )}

        {(route === 'appointments' || route === 'payments' || route === 'profile') && currentUser && (
          <PatientPortalView
            activeSection={route}
            currentUser={currentUser}
            appointments={appointments}
            slots={slots}
            payments={payments}
            notifications={notifications}
            policyEvents={policyEvents}
            onRescheduleAppointment={handleRescheduleAppointment}
            onCancelAppointment={handleCancelAppointment}
            onUpdateProfile={handleUpdateOwnProfile}
            onGoToBook={() => setRoute('book')}
          />
        )}

        {route === 'admin' && currentUser?.role === 'admin' && (
          <AdminDashboardView
            currentUser={currentUser}
            users={users}
            appointments={appointments}
            slots={slots}
            payments={payments}
            notifications={notifications}
            policyEvents={policyEvents}
            bulletins={bulletins}
            clinicSettings={clinicSettings}
            services={services}
            onCompleteAppointment={handleCompleteAppointment}
            onMarkNoShow={handleMarkNoShow}
            onCancelAppointment={handleCancelAppointment}
            onSendManualReminder={handleSendManualReminder}
            onRunAutomatedReminders={handleRunAutomatedReminders}
            onRefundPayment={handleRefundPayment}
            onUpdatePatientClinical={handleUpdatePatientClinical}
            onResetPatientPolicyLock={handleResetPatientPolicyLock}
            onToggleBlockSlot={handleToggleBlockSlot}
            onPublishBulletin={handlePublishBulletin}
            onDeleteBulletin={handleDeleteBulletin}
            onSaveClinicSettings={handleSaveClinicSettings}
          />
        )}
      </main>

      {/* Quiet Clinical Footer with Editable Live Contact Info */}
      <footer className="border-t border-linen-border bg-linen-card mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-ink-muted">
          <p>© 2026 {clinicSettings.clinicName} · Nutrición Clínica</p>
          <div className="flex flex-wrap items-center gap-4">
            <a
              href={`mailto:${clinicSettings.contactEmail}`}
              className="inline-flex items-center gap-1.5 hover:text-sage-ink transition-colors"
            >
              <Mail className="w-3.5 h-3.5 text-sage-ink" />
              <span>{clinicSettings.contactEmail}</span>
            </a>
            <a
              href={`tel:${clinicSettings.contactPhone.replace(/[^\d+]/g, '')}`}
              className="inline-flex items-center gap-1.5 font-mono tabular-nums hover:text-sage-ink transition-colors"
            >
              <Phone className="w-3.5 h-3.5 text-sage-ink" />
              <span>{clinicSettings.contactPhone}</span>
            </a>
          </div>
        </div>
      </footer>

      <AuthModal
        isOpen={authModalOpen}
        authError={authError}
        isSigningIn={isSigningIn}
        onClose={() => setAuthModalOpen(false)}
        onGoogleSignIn={handleGoogleSignIn}
      />
    </div>
  );
}
