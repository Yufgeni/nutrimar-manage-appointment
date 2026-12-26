import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CreditCard,
  Mail,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  Appointment,
  NotificationLog,
  PaymentRecord,
  PolicyEvent,
  SlotLock,
  UserProfile,
} from '../types';
import {
  buildSlotId,
  CLINIC_HOURS,
  formatCurrencyMxn,
  formatDateLongEs,
  formatDateShortEs,
  getActiveWeeklyStrikes,
  getIsoWeekKey,
  isClinicOpenDay,
  isSlotAvailable,
  toDateStr,
  WEEKLY_STRIKE_LIMIT,
} from '../utils/bookingPolicy';

interface PatientPortalViewProps {
  activeSection: 'appointments' | 'payments' | 'profile';
  currentUser: UserProfile;
  appointments: Appointment[];
  slots: SlotLock[];
  payments: PaymentRecord[];
  notifications: NotificationLog[];
  policyEvents: PolicyEvent[];
  onRescheduleAppointment: (params: {
    appointment: Appointment;
    newDate: string;
    newTime: string;
  }) => Promise<{ triggeredAutoCancellation: boolean; newStrikeCount: number }>;
  onCancelAppointment: (appointment: Appointment) => Promise<void>;
  onUpdateProfile: (updates: {
    phone: string;
    clinicalGoal: string;
    allergies: string;
  }) => Promise<void>;
  onGoToBook: () => void;
}

const STATUS_LABELS: Record<Appointment['status'], { label: string; className: string }> = {
  scheduled: { label: 'Confirmada', className: 'text-[#0F5C4D] font-medium' },
  completed: { label: 'Completada', className: 'text-slate-700 font-medium' },
  cancelled: { label: 'Cancelada', className: 'text-slate-500 font-medium' },
  no_show: { label: 'Inasistencia', className: 'text-red-700 font-medium' },
  auto_cancelled: { label: 'Cancelada por política (3/3)', className: 'text-red-700 font-semibold' },
};

export function PatientPortalView({
  activeSection,
  currentUser,
  appointments,
  slots,
  payments,
  notifications,
  policyEvents,
  onRescheduleAppointment,
  onCancelAppointment,
  onUpdateProfile,
  onGoToBook,
}: PatientPortalViewProps) {
  const currentWeekKey = useMemo(() => getIsoWeekKey(toDateStr(new Date())), []);
  const activeStrikeInfo = getActiveWeeklyStrikes(
    currentUser.weeklyStrikeCount,
    currentUser.strikeWeekKey,
    currentWeekKey
  );
  const activeWeeklyStrikes = activeStrikeInfo.count;
  const activePolicyWeekKey = activeStrikeInfo.weekKey;

  const [reschedulingAppt, setReschedulingAppt] = useState<Appointment | null>(null);
  const [newDate, setNewDate] = useState<string>('');
  const [newTime, setNewTime] = useState<string>('');
  const [actionBusy, setActionBusy] = useState<boolean>(false);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    tone: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  const [phoneInput, setPhoneInput] = useState(currentUser.phone);
  const [goalInput, setGoalInput] = useState(currentUser.clinicalGoal);
  const [allergiesInput, setAllergiesInput] = useState(currentUser.allergies);

  const upcomingDates = useMemo(() => {
    const list: string[] = [];
    const cursor = new Date();
    cursor.setHours(0, 0, 0, 0);
    while (list.length < 14) {
      cursor.setDate(cursor.getDate() + 1);
      const dateStr = toDateStr(cursor);
      if (isClinicOpenDay(dateStr)) {
        list.push(dateStr);
      }
    }
    return list;
  }, []);

  const myAppointments = useMemo(
    () => appointments.filter((a) => a.patientId === currentUser.uid),
    [appointments, currentUser.uid]
  );

  const myPayments = useMemo(
    () => payments.filter((p) => p.patientId === currentUser.uid),
    [payments, currentUser.uid]
  );

  const myNotifications = useMemo(
    () => notifications.filter((n) => n.recipientUid === currentUser.uid),
    [notifications, currentUser.uid]
  );

  const myPolicyEvents = useMemo(
    () => policyEvents.filter((e) => e.patientId === currentUser.uid),
    [policyEvents, currentUser.uid]
  );

  function openRescheduleDialog(appt: Appointment) {
    setReschedulingAppt(appt);
    const firstDate = upcomingDates[0] || appt.date;
    setNewDate(firstDate);
    setNewTime('');
    setFeedbackBanner(null);
  }

  async function handleConfirmReschedule(e: React.FormEvent) {
    e.preventDefault();
    if (!reschedulingAppt || !newDate || !newTime) return;

    const targetSlot = buildSlotId(newDate, newTime);
    if (!isSlotAvailable(targetSlot, slots) && targetSlot !== reschedulingAppt.slotId) {
      setFeedbackBanner({
        tone: 'error',
        text: 'El horario seleccionado ya está ocupado. Elige otro espacio disponible.',
      });
      return;
    }

    setActionBusy(true);
    try {
      const outcome = await onRescheduleAppointment({
        appointment: reschedulingAppt,
        newDate,
        newTime,
      });
      setReschedulingAppt(null);
      if (outcome.triggeredAutoCancellation) {
        setFeedbackBanner({
          tone: 'error',
          text: `Se alcanzó el límite de ${WEEKLY_STRIKE_LIMIT} incidencias en la misma semana. Se aplicó la cancelación automática de tus citas de esta semana, se liberaron los horarios y se envió un correo de aviso.`,
        });
      } else if (outcome.newStrikeCount === WEEKLY_STRIKE_LIMIT - 1) {
        setFeedbackBanner({
          tone: 'warning',
          text: `Cita reagendada correctamente. Aviso: acumulas ${outcome.newStrikeCount} de ${WEEKLY_STRIKE_LIMIT} incidencias esta semana; una falta o reagendamiento adicional activará la cancelación automática.`,
        });
      } else {
        setFeedbackBanner({
          tone: 'success',
          text: `Cita reagendada para el ${formatDateShortEs(newDate)} a las ${newTime} h. Enviamos confirmación a tu correo.`,
        });
      }
    } catch (err) {
      setFeedbackBanner({
        tone: 'error',
        text: err instanceof Error ? err.message : 'No fue posible reagendar la cita.',
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCancel(appt: Appointment) {
    setActionBusy(true);
    try {
      await onCancelAppointment(appt);
      setFeedbackBanner({
        tone: 'success',
        text: `Cita del ${formatDateShortEs(appt.date)} cancelada y horario liberado en el calendario.`,
      });
    } catch (err) {
      setFeedbackBanner({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Error al cancelar la cita.',
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setActionBusy(true);
    try {
      await onUpdateProfile({
        phone: phoneInput.trim(),
        clinicalGoal: goalInput.trim(),
        allergies: allergiesInput.trim(),
      });
      setFeedbackBanner({ tone: 'success', text: 'Perfil nutricional actualizado.' });
    } catch (err) {
      setFeedbackBanner({
        tone: 'error',
        text: err instanceof Error ? err.message : 'No se pudo actualizar tu perfil.',
      });
    } finally {
      setActionBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      {feedbackBanner && (
        <div
          role="status"
          className={`p-4 rounded-xl border text-sm flex items-start justify-between gap-3 ${
            feedbackBanner.tone === 'error'
              ? 'bg-red-50 border-red-200 text-red-900'
              : feedbackBanner.tone === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <span>{feedbackBanner.text}</span>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            aria-label="Cerrar mensaje"
            className="text-current opacity-70 hover:opacity-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* SECTION: MIS CITAS & RECORDATORIOS */}
      {activeSection === 'appointments' && (
        <div className="space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-5">
            <div className="space-y-1">
              <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
                Mis citas y recordatorios
              </h1>
              <p className="text-sm text-slate-600">
                Gestiona tus consultas confirmadas, reagenda horarios o revisa tus correos de recordatorio.
              </p>
            </div>
            <button
              type="button"
              onClick={onGoToBook}
              className="px-4 py-2.5 text-sm font-medium text-white bg-[#0F5C4D] hover:bg-[#0B473B] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Nueva reservación
            </button>
          </div>

          {/* Weekly Attendance Policy Status Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900">
                Política semanal de asistencia y reagendamiento ({activePolicyWeekKey})
              </p>
              <p className="text-xs text-slate-600 max-w-2xl">
                Si acumulas 3 inasistencias o reagendamientos dentro de una misma semana, el sistema aplica cancelación automática y libera tus horarios para otros pacientes.
              </p>
            </div>
            <div className="flex items-center gap-4 shrink-0">
              <div className="text-right tabular-nums">
                <p className="text-xs text-slate-500">Incidencias semanales</p>
                <p
                  className={`text-xl font-mono font-semibold ${
                    activeWeeklyStrikes >= 3
                      ? 'text-red-700'
                      : activeWeeklyStrikes === 2
                        ? 'text-amber-700'
                        : 'text-[#0F5C4D]'
                  }`}
                >
                  {activeWeeklyStrikes} / {WEEKLY_STRIKE_LIMIT}
                </p>
              </div>
              {currentUser.policyBlockedWeek && currentUser.policyBlockedWeek >= currentWeekKey && (
                <span className="text-xs font-semibold text-red-700">
                  Cancelación automática aplicada
                </span>
              )}
            </div>
          </div>

          {/* Appointments List */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Historial y próximas citas</h2>
              <span className="text-xs text-slate-500 tabular-nums">
                {myAppointments.length} registradas
              </span>
            </div>

            {myAppointments.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <p className="text-sm font-medium text-slate-900">Aún no tienes citas reservadas</p>
                <p className="text-xs text-slate-500">
                  Selecciona una fecha disponible en el calendario para agendar tu consulta nutricional.
                </p>
                <button
                  type="button"
                  onClick={onGoToBook}
                  className="px-4 py-2 text-xs font-medium text-white bg-[#0F5C4D] hover:bg-[#0B473B] rounded-lg"
                >
                  Ir al calendario
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {myAppointments.map((appt) => {
                  const statusMeta = STATUS_LABELS[appt.status];
                  return (
                    <div
                      key={appt.appointmentId}
                      className="p-5 sm:px-6 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className={statusMeta.className}>{statusMeta.label}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{formatCurrencyMxn(appt.priceMxn)}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {appt.paymentStatus === 'paid'
                              ? 'Pago confirmado'
                              : appt.paymentStatus === 'refunded'
                                ? 'Reembolsado'
                                : 'Pago pendiente'}
                          </span>
                          {appt.rescheduleCount > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">
                                Reagendada {appt.rescheduleCount}{' '}
                                {appt.rescheduleCount === 1 ? 'vez' : 'veces'}
                              </span>
                            </>
                          )}
                        </div>
                        <p className="text-base font-semibold text-slate-900">{appt.serviceName}</p>
                        <p className="text-sm text-slate-600">
                          {formatDateLongEs(appt.date)} ·{' '}
                          <span className="font-mono font-medium text-slate-900 tabular-nums">
                            {appt.time} h
                          </span>
                        </p>
                        {appt.notes && (
                          <p className="text-xs text-slate-500">Nota: {appt.notes}</p>
                        )}
                      </div>

                      {appt.status === 'scheduled' && (
                        <div className="flex items-center gap-2.5 shrink-0">
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => openRescheduleDialog(appt)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap"
                          >
                            <CalendarClock className="w-3.5 h-3.5" />
                            <span>Reagendar</span>
                          </button>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => void handleCancel(appt)}
                            className="px-3.5 py-2 text-xs font-medium text-red-700 hover:bg-red-50 border border-red-200 rounded-lg transition-colors whitespace-nowrap"
                          >
                            Cancelar cita
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Email Notifications & Policy History */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <Mail className="w-4 h-4 text-[#0F5C4D]" />
                  <span>Correos y recordatorios enviados</span>
                </h2>
                <span className="text-xs text-slate-500 tabular-nums">{myNotifications.length}</span>
              </div>
              {myNotifications.length === 0 ? (
                <p className="p-6 text-xs text-slate-500">
                  Tus confirmaciones y recordatorios automáticos aparecerán aquí.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 max-h-80 overflow-y-auto">
                  {myNotifications.map((log) => (
                    <div key={log.logId} className="p-4 px-6 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                        <span className="font-medium text-slate-800">{log.subject}</span>
                        <span className="font-mono tabular-nums shrink-0">
                          {new Date(log.createdAt).toLocaleDateString('es-MX')}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">{log.bodyPreview}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  <span>Registro de política semanal</span>
                </h2>
                <span className="text-xs text-slate-500 tabular-nums">{myPolicyEvents.length}</span>
              </div>
              {myPolicyEvents.length === 0 ? (
                <p className="p-6 text-xs text-slate-500">
                  Sin incidencias de reagendamiento o inasistencia registradas.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 max-h-80 overflow-y-auto">
                  {myPolicyEvents.map((ev) => (
                    <div key={ev.eventId} className="p-4 px-6 space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span
                          className={
                            ev.type === 'auto_cancellation'
                              ? 'font-semibold text-red-700'
                              : 'font-medium text-slate-800'
                          }
                        >
                          {ev.type === 'reschedule'
                            ? 'Reagendamiento'
                            : ev.type === 'no_show'
                              ? 'Inasistencia'
                              : 'Cancelación automática'}
                        </span>
                        <span className="font-mono text-slate-500 tabular-nums">{ev.weekKey}</span>
                      </div>
                      <p className="text-xs text-slate-600">{ev.reason}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SECTION: PAGOS EN LÍNEA */}
      {activeSection === 'payments' && (
        <div className="space-y-6">
          <div className="border-b border-slate-200 pb-5">
            <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
              Historial de pagos y recibos
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Consulta los comprobantes digitales de tus consultas liquidadas en línea.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            {myPayments.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-sm font-medium text-slate-900">Sin pagos registrados</p>
                <p className="text-xs text-slate-500">
                  Cuando reserves una consulta, tu recibo de pago aparecerá aquí.
                </p>
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                    <th className="py-3 px-6">Folio de recibo</th>
                    <th className="py-3 px-6">Método</th>
                    <th className="py-3 px-6">Fecha</th>
                    <th className="py-3 px-6">Estado</th>
                    <th className="py-3 px-6 text-right">Monto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {myPayments.map((pay) => (
                    <tr key={pay.paymentId} className="hover:bg-slate-50/60">
                      <td className="py-3.5 px-6 font-mono text-xs font-medium text-slate-900 tabular-nums">
                        {pay.receiptCode}
                      </td>
                      <td className="py-3.5 px-6 text-slate-600 flex items-center gap-2">
                        <CreditCard className="w-3.5 h-3.5 text-slate-400" />
                        <span className="font-mono text-xs tabular-nums">•••• {pay.cardLast4}</span>
                      </td>
                      <td className="py-3.5 px-6 text-xs text-slate-600 tabular-nums">
                        {new Date(pay.createdAt).toLocaleDateString('es-MX')}
                      </td>
                      <td className="py-3.5 px-6 text-xs">
                        <span
                          className={
                            pay.status === 'paid'
                              ? 'text-[#0F5C4D] font-medium'
                              : 'text-amber-700 font-medium'
                          }
                        >
                          {pay.status === 'paid' ? 'Pagado' : 'Reembolsado'}
                        </span>
                      </td>
                      <td className="py-3.5 px-6 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {formatCurrencyMxn(pay.amountMxn)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* SECTION: MI PERFIL CLÍNICO */}
      {activeSection === 'profile' && (
        <div className="space-y-8">
          <div className="border-b border-slate-200 pb-5">
            <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
              Mi perfil clínico
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Mantén actualizados tus datos de contacto, objetivos nutricionales y alergias para tus consultas en NutriMar.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center text-[#0F5C4D]">
                  <UserCheck className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-base font-semibold text-slate-900 truncate">
                    {currentUser.fullName}
                  </p>
                  <p className="text-xs text-slate-500 truncate">{currentUser.email}</p>
                </div>
              </div>
              <dl className="pt-4 border-t border-slate-200 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500">Tipo de cuenta</dt>
                  <dd className="font-medium text-slate-900">
                    {currentUser.role === 'admin' ? 'Administrador titular' : 'Paciente registrado'}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500">Notificaciones por correo</dt>
                  <dd className="font-medium text-[#0F5C4D]">Activas</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500">Incidencias ({activePolicyWeekKey})</dt>
                  <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                    {activeWeeklyStrikes} / {WEEKLY_STRIKE_LIMIT}
                  </dd>
                </div>
              </dl>
            </div>

            <form
              onSubmit={handleSaveProfile}
              className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
            >
              <h2 className="text-base font-semibold text-slate-900">Datos de contacto y objetivos</h2>
              <div className="space-y-1">
                <label htmlFor="profile-phone" className="block text-xs font-medium text-slate-700">
                  Teléfono de contacto
                </label>
                <input
                  id="profile-phone"
                  type="tel"
                  maxLength={30}
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="+52 55 0000 0000"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="profile-goal" className="block text-xs font-medium text-slate-700">
                  Objetivo nutricional principal
                </label>
                <input
                  id="profile-goal"
                  type="text"
                  maxLength={180}
                  value={goalInput}
                  onChange={(e) => setGoalInput(e.target.value)}
                  placeholder="Ej. Recomposición corporal, salud digestiva…"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="profile-allergies" className="block text-xs font-medium text-slate-700">
                  Alergias o intolerancias alimentarias
                </label>
                <textarea
                  id="profile-allergies"
                  rows={2}
                  maxLength={280}
                  value={allergiesInput}
                  onChange={(e) => setAllergiesInput(e.target.value)}
                  placeholder="Ej. Lactosa, nueces, mariscos…"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={actionBusy}
                className="px-4 py-2.5 text-sm font-medium text-white bg-[#0F5C4D] hover:bg-[#0B473B] disabled:opacity-50 rounded-lg transition-colors"
              >
                Guardar cambios
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Reschedule Modal */}
      {reschedulingAppt && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reschedule-modal-title"
        >
          <form
            onSubmit={handleConfirmReschedule}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-5 relative"
          >
            <button
              type="button"
              onClick={() => setReschedulingAppt(null)}
              aria-label="Cerrar reagendamiento"
              className="absolute top-4 right-4 p-2 text-slate-500 hover:text-slate-900 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="space-y-1 pr-8">
              <h3 id="reschedule-modal-title" className="text-lg font-semibold text-slate-900">
                Reagendar consulta
              </h3>
              <p className="text-xs text-slate-600">
                {reschedulingAppt.serviceName} · Actual: {formatDateShortEs(reschedulingAppt.date)} a las{' '}
                {reschedulingAppt.time} h
              </p>
            </div>

            {activeWeeklyStrikes >= WEEKLY_STRIKE_LIMIT - 1 && (
              <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                <span>
                  Advertencia de política semanal: actualmente tienes{' '}
                  <strong>
                    {activeWeeklyStrikes} de {WEEKLY_STRIKE_LIMIT}
                  </strong>{' '}
                  incidencias esta semana. Confirmar este cambio activará la{' '}
                  <strong>cancelación automática</strong> de tus citas de la semana.
                </span>
              </div>
            )}

            <div className="space-y-2">
              <label htmlFor="reschedule-date" className="block text-xs font-medium text-slate-700">
                Nueva fecha disponible
              </label>
              <select
                id="reschedule-date"
                value={newDate}
                onChange={(e) => {
                  setNewDate(e.target.value);
                  setNewTime('');
                }}
                className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg"
              >
                {upcomingDates.map((d) => (
                  <option key={d} value={d}>
                    {formatDateLongEs(d)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-700">Nuevo horario disponible</p>
              <div className="grid grid-cols-4 gap-2">
                {CLINIC_HOURS.map((t) => {
                  const sid = buildSlotId(newDate, t);
                  const free = isSlotAvailable(sid, slots);
                  const active = newTime === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      disabled={!free}
                      onClick={() => setNewTime(t)}
                      className={`py-2 px-2 rounded-lg text-xs font-mono tabular-nums border transition-colors ${
                        active
                          ? 'bg-[#0F5C4D] text-white border-[#0F5C4D]'
                          : free
                            ? 'bg-white text-slate-800 border-slate-200 hover:border-[#0F5C4D]'
                            : 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                      }`}
                    >
                      {t}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setReschedulingAppt(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
              >
                Volver
              </button>
              <button
                type="submit"
                disabled={actionBusy || !newTime}
                className="px-4 py-2 text-xs font-medium text-white bg-[#0F5C4D] hover:bg-[#0B473B] disabled:opacity-50 rounded-lg"
              >
                {actionBusy ? 'Procesando…' : 'Confirmar nuevo horario'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
