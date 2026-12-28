import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  Calendar,
  CalendarX,
  CheckCircle2,
  CreditCard,
  Download,
  Lock,
  Mail,
  Newspaper,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import type {
  Appointment,
  AppointmentStatus,
  BulletinPost,
  ClinicSettings,
  ConsultationService,
  NotificationLog,
  PaymentRecord,
  PolicyEvent,
  SlotLock,
  UserProfile,
} from '../types';
import {
  buildSlotId,
  CLINIC_HOURS,
  findDueReminders,
  formatCurrencyMxn,
  formatDateShortEs,
  getActiveWeeklyStrikes,
  getIsoWeekKey,
  isClinicOpenDay,
  toDateStr,
  WEEKLY_STRIKE_LIMIT,
} from '../utils/bookingPolicy';
import { AdminBulletinManager } from './AdminBulletinManager';
import { AdminSettingsManager } from './AdminSettingsManager';

type AdminTab =
  | 'appointments'
  | 'patients'
  | 'bulletin'
  | 'settings'
  | 'payments'
  | 'reminders'
  | 'availability';

interface AdminDashboardViewProps {
  currentUser: UserProfile;
  users: UserProfile[];
  appointments: Appointment[];
  slots: SlotLock[];
  payments: PaymentRecord[];
  notifications: NotificationLog[];
  policyEvents: PolicyEvent[];
  bulletins: BulletinPost[];
  clinicSettings: ClinicSettings;
  services: ConsultationService[];
  onCompleteAppointment: (appt: Appointment) => Promise<void>;
  onMarkNoShow: (
    appt: Appointment
  ) => Promise<{ triggeredAutoCancellation: boolean; newStrikeCount: number }>;
  onCancelAppointment: (appt: Appointment) => Promise<void>;
  onSendManualReminder: (appt: Appointment) => Promise<void>;
  onRunAutomatedReminders: () => Promise<number>;
  onRefundPayment: (payment: PaymentRecord) => Promise<void>;
  onUpdatePatientClinical: (
    uid: string,
    updates: {
      clinicalGoal: string;
      allergies: string;
      currentWeightKg: number;
      phone: string;
    }
  ) => Promise<void>;
  onResetPatientPolicyLock: (uid: string) => Promise<void>;
  onToggleBlockSlot: (date: string, time: string) => Promise<void>;
  onPublishBulletin: (params: {
    title: string;
    content: string;
    imageUrl: string;
    publishDate: string;
    authorName: string;
  }) => Promise<void>;
  onDeleteBulletin: (bulletinId: string) => Promise<void>;
  onSaveClinicSettings: (
    next: Omit<ClinicSettings, 'settingsId' | 'updatedAt'>
  ) => Promise<void>;
}

const STATUS_META: Record<AppointmentStatus, { label: string; tone: string }> = {
  scheduled: { label: 'Confirmada', tone: 'text-sage-ink font-medium' },
  completed: { label: 'Completada', tone: 'text-ink-secondary font-medium' },
  cancelled: { label: 'Cancelada', tone: 'text-ink-muted' },
  no_show: { label: 'No asistió', tone: 'text-red-700 font-medium' },
  auto_cancelled: { label: 'Auto-cancelada (3/3)', tone: 'text-red-700 font-semibold' },
};

const TAB_TITLES: Record<AdminTab, string> = {
  appointments: 'Agenda y citas',
  patients: 'Pacientes y expedientes',
  bulletin: 'Boletín informativo diario',
  settings: 'Contacto y precios',
  payments: 'Pagos en línea',
  reminders: 'Recordatorios por correo',
  availability: 'Bloqueo de horarios',
};

export function AdminDashboardView({
  users,
  appointments,
  slots,
  payments,
  notifications,
  policyEvents,
  bulletins,
  clinicSettings,
  services,
  onCompleteAppointment,
  onMarkNoShow,
  onCancelAppointment,
  onSendManualReminder,
  onRunAutomatedReminders,
  onRefundPayment,
  onUpdatePatientClinical,
  onResetPatientPolicyLock,
  onToggleBlockSlot,
  onPublishBulletin,
  onDeleteBulletin,
  onSaveClinicSettings,
}: AdminDashboardViewProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('appointments');
  const [statusFilter, setStatusFilter] = useState<'all' | AppointmentStatus>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'warning' | 'error'; text: string } | null>(
    null
  );

  // Patient clinical edit modal
  const [editingPatient, setEditingPatient] = useState<UserProfile | null>(null);
  const [editWeight, setEditWeight] = useState<string>('');
  const [editPhone, setEditPhone] = useState<string>('');
  const [editGoal, setEditGoal] = useState<string>('');
  const [editAllergies, setEditAllergies] = useState<string>('');

  // Availability blocker date
  const nextOpenDates = useMemo(() => {
    const out: string[] = [];
    const cursor = new Date();
    cursor.setHours(0, 0, 0, 0);
    while (out.length < 14) {
      cursor.setDate(cursor.getDate() + 1);
      const d = toDateStr(cursor);
      if (isClinicOpenDay(d)) out.push(d);
    }
    return out;
  }, []);
  const [blockDate, setBlockDate] = useState<string>(nextOpenDates[0] || toDateStr(new Date()));

  const currentWeekKey = useMemo(() => getIsoWeekKey(toDateStr(new Date())), []);

  const kpis = useMemo(() => {
    const scheduledCount = appointments.filter((a) => a.status === 'scheduled').length;
    const paidRevenue = payments
      .filter((p) => p.status === 'paid')
      .reduce((acc, p) => acc + p.amountMxn, 0);
    const patientsCount = users.filter((u) => u.role === 'patient').length;
    const policyAlerts = users.filter((u) => {
      const info = getActiveWeeklyStrikes(u.weeklyStrikeCount, u.strikeWeekKey, currentWeekKey);
      const isBlocked = Boolean(u.policyBlockedWeek && u.policyBlockedWeek >= currentWeekKey);
      return info.count >= 2 || isBlocked;
    }).length;
    return { scheduledCount, paidRevenue, patientsCount, policyAlerts };
  }, [appointments, payments, users, currentWeekKey]);

  const dueRemindersCount = useMemo(
    () => findDueReminders(appointments, new Date()).length,
    [appointments]
  );

  const filteredAppointments = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return appointments.filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (!q) return true;
      return (
        a.patientName.toLowerCase().includes(q) ||
        a.patientEmail.toLowerCase().includes(q) ||
        a.serviceName.toLowerCase().includes(q) ||
        a.date.includes(q)
      );
    });
  }, [appointments, statusFilter, searchTerm]);

  const filteredPatients = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return users.filter((u) => {
      if (!q) return true;
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.clinicalGoal.toLowerCase().includes(q)
      );
    });
  }, [users, searchTerm]);

  async function handleAction(id: string, fn: () => Promise<void>, successMessage: string) {
    setBusyId(id);
    setNotice(null);
    try {
      await fn();
      setNotice({ tone: 'success', text: successMessage });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Ocurrió un error al ejecutar la acción.',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleNoShowClick(appt: Appointment) {
    setBusyId(appt.appointmentId);
    setNotice(null);
    try {
      const outcome = await onMarkNoShow(appt);
      if (outcome.triggeredAutoCancellation) {
        setNotice({
          tone: 'warning',
          text: `${appt.patientName} alcanzó ${WEEKLY_STRIKE_LIMIT}/${WEEKLY_STRIKE_LIMIT} incidencias en la semana. Se aplicó cancelación automática, se liberaron horarios y se envió correo de aviso.`,
        });
      } else {
        setNotice({
          tone: 'success',
          text: `Inasistencia registrada para ${appt.patientName} (${outcome.newStrikeCount}/${WEEKLY_STRIKE_LIMIT} esta semana). Horario liberado.`,
        });
      }
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'No se pudo registrar la inasistencia.',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleRunBatchReminders() {
    setBusyId('batch_reminders');
    setNotice(null);
    try {
      const sent = await onRunAutomatedReminders();
      setNotice({
        tone: 'success',
        text:
          sent > 0
            ? `Se despacharon ${sent} recordatorios automáticos por correo electrónico.`
            : 'Todas las citas próximas ya tienen sus recordatorios de 24 h / 2 h al día.',
      });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'No se pudieron procesar los recordatorios.',
      });
    } finally {
      setBusyId(null);
    }
  }

  function openPatientEditor(u: UserProfile) {
    setEditingPatient(u);
    setEditWeight(u.currentWeightKg ? String(u.currentWeightKg) : '');
    setEditPhone(u.phone);
    setEditGoal(u.clinicalGoal);
    setEditAllergies(u.allergies);
  }

  async function handleSavePatientEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingPatient) return;
    const weightNum = Number(editWeight) || 0;
    await handleAction(
      editingPatient.uid,
      async () => {
        await onUpdatePatientClinical(editingPatient.uid, {
          phone: editPhone.trim(),
          clinicalGoal: editGoal.trim(),
          allergies: editAllergies.trim(),
          currentWeightKg: Math.max(0, Math.min(400, weightNum)),
        });
        setEditingPatient(null);
      },
      `Expediente clínico de ${editingPatient.fullName} actualizado.`
    );
  }

  function handleExportPaymentsCsv() {
    const header = ['Recibo', 'Paciente', 'Monto_MXN', 'Tarjeta', 'Estado', 'Fecha'];
    const rows = payments.map((p) => [
      p.receiptCode,
      `"${p.patientName.replace(/"/g, '""')}"`,
      String(p.amountMxn),
      `****${p.cardLast4}`,
      p.status,
      p.createdAt,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `nutrimar-pagos-${toDateStr(new Date())}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] gap-6 items-start">
      {/* Admin Sidebar Navigation */}
      <aside className="bg-linen-card border border-linen-border rounded-xl p-4 space-y-6">
        <div className="px-2 pt-1 space-y-0.5">
          <p className="text-xs font-medium text-sage-ink">Panel de administración</p>
          <h1 className="text-lg font-semibold text-ink">Gestión clínica</h1>
        </div>

        <nav className="space-y-1" aria-label="Secciones del panel administrativo">
          {(
            [
              { id: 'appointments', label: 'Agenda y citas', icon: Calendar, count: kpis.scheduledCount },
              { id: 'bulletin', label: 'Boletín diario', icon: Newspaper, count: bulletins.length },
              { id: 'settings', label: 'Contacto y precios', icon: SlidersHorizontal, count: services.length },
              { id: 'patients', label: 'Pacientes', icon: Users, count: kpis.patientsCount },
              { id: 'payments', label: 'Pagos en línea', icon: CreditCard, count: payments.length },
              { id: 'reminders', label: 'Recordatorios y correo', icon: Mail, count: notifications.length },
              { id: 'availability', label: 'Bloqueo de horarios', icon: Lock, count: slots.filter((s) => s.status === 'blocked').length },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setSearchTerm('');
                }}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  active
                    ? 'bg-sage text-linen-card'
                    : 'text-ink-secondary hover:bg-linen-muted hover:text-ink'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                <span
                  className={`text-xs font-mono tabular-nums ${
                    active ? 'text-linen/85' : 'text-ink-muted'
                  }`}
                >
                  {item.count}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="pt-4 border-t border-linen-border px-2 space-y-2">
          <p className="text-xs font-medium text-ink">Regla de cancelación semanal</p>
          <p className="text-xs text-ink-muted leading-relaxed">
            Al registrar la 3.ª falta o reagendamiento de un paciente en la semana{' '}
            <span className="font-mono text-ink-secondary">{currentWeekKey}</span>, sus citas activas se cancelan automáticamente.
          </p>
        </div>
      </aside>

      {/* Main Admin Workspace */}
      <div className="min-w-0 space-y-6">
        {/* Contextual Breadcrumb & Primary Action Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-linen-border pb-4">
          <div className="space-y-0.5">
            <p className="text-xs text-ink-muted">
              Panel clínico / <span className="text-ink font-medium">{TAB_TITLES[activeTab]}</span>
            </p>
            <h2 className="text-xl font-semibold text-ink">{TAB_TITLES[activeTab]}</h2>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={busyId === 'batch_reminders'}
              onClick={() => void handleRunBatchReminders()}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-linen-card bg-sage hover:bg-sage-hover disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <BellRing className="w-3.5 h-3.5" />
              <span>
                {busyId === 'batch_reminders'
                  ? 'Enviando…'
                  : `Ejecutar recordatorios (${dueRemindersCount})`}
              </span>
            </button>
          </div>
        </div>

        {/* KPI Metric Strip — Flat Single Elevation with Crisp Hairline Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-linen-border border border-linen-border rounded-xl overflow-hidden">
          <div className="bg-linen-card p-4 sm:p-5">
            <p className="text-xs text-ink-muted">Citas confirmadas</p>
            <p className="text-2xl font-mono font-semibold text-ink tabular-nums mt-1">
              {kpis.scheduledCount}
            </p>
          </div>
          <div className="bg-linen-card p-4 sm:p-5">
            <p className="text-xs text-ink-muted">Ingresos cobrados</p>
            <p className="text-2xl font-mono font-semibold text-sage-ink tabular-nums mt-1">
              {formatCurrencyMxn(kpis.paidRevenue)}
            </p>
          </div>
          <div className="bg-linen-card p-4 sm:p-5">
            <p className="text-xs text-ink-muted">Pacientes activos</p>
            <p className="text-2xl font-mono font-semibold text-ink tabular-nums mt-1">
              {kpis.patientsCount}
            </p>
          </div>
          <div className="bg-linen-card p-4 sm:p-5">
            <p className="text-xs text-ink-muted">Alertas de política</p>
            <p
              className={`text-2xl font-mono font-semibold tabular-nums mt-1 ${
                kpis.policyAlerts > 0 ? 'text-amber-700' : 'text-ink'
              }`}
            >
              {kpis.policyAlerts}
            </p>
          </div>
        </div>

        {notice && (
          <div
            role="status"
            className={`p-4 rounded-xl border text-sm flex items-start justify-between gap-3 ${
              notice.tone === 'error'
                ? 'bg-red-50 border-red-200 text-red-900'
                : notice.tone === 'warning'
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-sage/15 border-sage/45 text-sage-deep'
            }`}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Cerrar notificación"
              className="opacity-70 hover:opacity-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* TAB 1: APPOINTMENTS */}
        {activeTab === 'appointments' && (
          <div className="bg-linen-card border border-linen-border rounded-xl overflow-hidden">
            <div className="p-4 sm:px-6 border-b border-linen-border flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-linen-muted rounded-lg">
                {(
                  [
                    { id: 'all', label: 'Todas' },
                    { id: 'scheduled', label: 'Confirmadas' },
                    { id: 'completed', label: 'Completadas' },
                    { id: 'no_show', label: 'Inasistencias' },
                    { id: 'auto_cancelled', label: 'Auto-canceladas' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      statusFilter === tab.id
                        ? 'bg-linen-card text-ink shadow-sm'
                        : 'text-ink-secondary hover:text-ink'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full md:w-64">
                <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar paciente o consulta…"
                  aria-label="Buscar citas por paciente o consulta"
                  className="w-full pl-8 pr-3 py-1.5 text-xs text-ink bg-linen border border-linen-border-strong rounded-lg focus:bg-linen-card focus:border-sage"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-linen-border text-xs font-medium text-ink-muted bg-linen/70">
                    <th className="py-3 px-3.5">Fecha y hora</th>
                    <th className="py-3 px-3.5">Paciente</th>
                    <th className="py-3 px-3.5">Consulta</th>
                    <th className="py-3 px-3.5">Estado</th>
                    <th className="py-3 px-3.5 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-linen-border text-sm">
                  {filteredAppointments.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-xs text-ink-muted">
                        No hay citas que coincidan con el filtro actual.
                      </td>
                    </tr>
                  ) : (
                    filteredAppointments.map((appt) => {
                      const meta = STATUS_META[appt.status];
                      const isBusy = busyId === appt.appointmentId;
                      return (
                        <tr key={appt.appointmentId} className="hover:bg-linen/60">
                          <td className="py-3 px-3.5 whitespace-nowrap">
                            <p className="font-mono text-xs font-medium text-ink tabular-nums">
                              {formatDateShortEs(appt.date)} · {appt.time}
                            </p>
                            <p className="text-[11px] text-ink-muted font-mono tabular-nums">
                              {appt.weekKey}
                            </p>
                          </td>
                          <td className="py-3 px-3.5 max-w-[200px]">
                            <p className="font-medium text-ink text-sm truncate">{appt.patientName}</p>
                            <p className="text-xs text-ink-muted truncate">{appt.patientEmail}</p>
                          </td>
                          <td className="py-3 px-3.5 max-w-[190px]">
                            <p className="text-xs font-medium text-ink truncate">{appt.serviceName}</p>
                            <p className="text-[11px] text-ink-muted font-mono tabular-nums whitespace-nowrap">
                              {formatCurrencyMxn(appt.priceMxn)} ·{' '}
                              {appt.paymentStatus === 'paid' ? 'Pagado' : appt.paymentStatus}
                            </p>
                          </td>
                          <td className="py-3 px-3.5 whitespace-nowrap text-xs">
                            <span className={meta.tone}>{meta.label}</span>
                          </td>
                          <td className="py-3 px-3.5 whitespace-nowrap text-right">
                            {appt.status === 'scheduled' ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void handleAction(
                                      appt.appointmentId,
                                      () => onCompleteAppointment(appt),
                                      `Cita de ${appt.patientName} marcada como completada.`
                                    )
                                  }
                                  className="px-2 py-1 text-xs font-medium text-sage-ink hover:bg-sage/15 border border-sage/45 rounded-md transition-colors"
                                >
                                  Completar
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleNoShowClick(appt)}
                                  className="px-2 py-1 text-xs font-medium text-amber-800 hover:bg-amber-50 border border-amber-200 rounded-md transition-colors"
                                >
                                  No asistió
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void handleAction(
                                      appt.appointmentId,
                                      () => onSendManualReminder(appt),
                                      `Recordatorio enviado por correo a ${appt.patientEmail}.`
                                    )
                                  }
                                  className="px-2 py-1 text-xs font-medium text-ink-secondary hover:bg-linen-muted border border-linen-border rounded-md transition-colors"
                                >
                                  Recordar
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void handleAction(
                                      appt.appointmentId,
                                      () => onCancelAppointment(appt),
                                      `Cita cancelada y horario ${appt.date} ${appt.time} liberado.`
                                    )
                                  }
                                  aria-label={`Cancelar cita de ${appt.patientName}`}
                                  className="p-1 text-red-600 hover:bg-red-50 border border-red-200 rounded-md transition-colors"
                                >
                                  <CalendarX className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <span className="text-xs text-ink-muted">Sin acciones</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: PATIENTS & USERS */}
        {activeTab === 'patients' && (
          <div className="bg-linen-card border border-linen-border rounded-xl overflow-hidden">
            <div className="p-4 sm:px-6 border-b border-linen-border flex items-center justify-between gap-3">
              <p className="text-xs text-ink-secondary">
                Directorio de pacientes registrados (administración exclusiva del titular) y estado de incidencias semanales.
              </p>
              <div className="relative w-64">
                <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar paciente…"
                  aria-label="Buscar pacientes"
                  className="w-full pl-8 pr-3 py-1.5 text-xs text-ink bg-linen border border-linen-border-strong rounded-lg focus:bg-linen-card focus:border-sage"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-linen-border text-xs font-medium text-ink-muted bg-linen/70">
                    <th className="py-3 px-4">Usuario</th>
                    <th className="py-3 px-4">Objetivo / Alergias</th>
                    <th className="py-3 px-4">Teléfono</th>
                    <th className="py-3 px-4">Incidencias ({currentWeekKey})</th>
                    <th className="py-3 px-4 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-linen-border text-sm">
                  {filteredPatients.map((u) => {
                    const strikeInfo = getActiveWeeklyStrikes(
                      u.weeklyStrikeCount,
                      u.strikeWeekKey,
                      currentWeekKey
                    );
                    const strikes = strikeInfo.count;
                    const blocked = Boolean(u.policyBlockedWeek && u.policyBlockedWeek >= currentWeekKey);
                    return (
                      <tr key={u.uid} className="hover:bg-linen/60">
                        <td className="py-3.5 px-4">
                          <p className="font-medium text-ink">{u.fullName}</p>
                          <p className="text-xs text-ink-muted">
                            {u.email} · {u.role === 'admin' ? 'Administrador titular' : 'Paciente'}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 max-w-xs">
                          <p className="text-xs text-ink truncate">
                            {u.clinicalGoal || 'Sin objetivo registrado'}
                          </p>
                          <p className="text-[11px] text-ink-muted truncate">
                            {u.currentWeightKg > 0 ? `${u.currentWeightKg} kg · ` : ''}
                            {u.allergies || 'Sin alergias'}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap text-xs font-mono text-ink-secondary tabular-nums">
                          {u.phone || 'Sin teléfono'}
                        </td>
                        <td className="py-3.5 px-5 whitespace-nowrap">
                          <span
                            className={`font-mono text-xs tabular-nums font-semibold ${
                              blocked || strikes >= 3
                                ? 'text-red-700'
                                : strikes === 2
                                  ? 'text-amber-700'
                                  : 'text-ink-secondary'
                            }`}
                          >
                            {strikes} / {WEEKLY_STRIKE_LIMIT}
                            {blocked ? ' · Bloqueado' : ''}
                          </span>
                        </td>
                        <td className="py-3.5 px-5 whitespace-nowrap text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openPatientEditor(u)}
                              className="px-2.5 py-1.5 text-xs font-medium text-ink-secondary hover:bg-linen-muted border border-linen-border rounded-md transition-colors"
                            >
                              Expediente
                            </button>
                            {(strikes > 0 || blocked) && (
                              <button
                                type="button"
                                disabled={busyId === u.uid}
                                onClick={() =>
                                  void handleAction(
                                    u.uid,
                                    () => onResetPatientPolicyLock(u.uid),
                                    `Incidencias semanales de ${u.fullName} restablecidas.`
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-sage-ink hover:bg-sage/15 border border-sage/45 rounded-md transition-colors"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Restablecer</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: PAYMENTS */}
        {activeTab === 'payments' && (
          <div className="bg-linen-card border border-linen-border rounded-xl overflow-hidden">
            <div className="p-4 sm:px-6 border-b border-linen-border flex items-center justify-between gap-3">
              <p className="text-xs text-ink-secondary">
                Cobros en línea validados y gestión de reembolsos.
              </p>
              <button
                type="button"
                onClick={handleExportPaymentsCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink-secondary hover:bg-linen-muted border border-linen-border rounded-lg whitespace-nowrap transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Exportar CSV</span>
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-linen-border text-xs font-medium text-ink-muted bg-linen/70">
                    <th className="py-3 px-5">Folio</th>
                    <th className="py-3 px-5">Paciente</th>
                    <th className="py-3 px-5">Tarjeta</th>
                    <th className="py-3 px-5">Estado</th>
                    <th className="py-3 px-5 text-right">Monto</th>
                    <th className="py-3 px-5 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-linen-border text-sm">
                  {payments.map((pay) => (
                    <tr key={pay.paymentId} className="hover:bg-linen/60">
                      <td className="py-3.5 px-5 font-mono text-xs font-medium text-ink tabular-nums">
                        {pay.receiptCode}
                      </td>
                      <td className="py-3.5 px-5 text-ink">{pay.patientName}</td>
                      <td className="py-3.5 px-5 font-mono text-xs text-ink-secondary tabular-nums">
                        •••• {pay.cardLast4}
                      </td>
                      <td className="py-3.5 px-5 text-xs">
                        <span
                          className={
                            pay.status === 'paid'
                              ? 'text-sage-ink font-medium'
                              : 'text-amber-700 font-medium'
                          }
                        >
                          {pay.status === 'paid' ? 'Pagado' : 'Reembolsado'}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-right font-mono font-semibold text-ink tabular-nums">
                        {formatCurrencyMxn(pay.amountMxn)}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        {pay.status === 'paid' ? (
                          <button
                            type="button"
                            disabled={busyId === pay.paymentId}
                            onClick={() =>
                              void handleAction(
                                pay.paymentId,
                                () => onRefundPayment(pay),
                                `Reembolso registrado para folio ${pay.receiptCode}.`
                              )
                            }
                            className="px-2.5 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-50 border border-amber-200 rounded-md transition-colors"
                          >
                            Reembolsar
                          </button>
                        ) : (
                          <span className="text-xs text-ink-muted">Procesado</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: EMAIL REMINDERS & POLICY LOGS */}
        {activeTab === 'reminders' && (
          <div className="space-y-6">
            <div className="bg-linen-card border border-linen-border rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-linen-border flex items-center justify-between">
                <h3 className="text-sm font-semibold text-ink">
                  Bitácora de correos y recordatorios automáticos
                </h3>
                <span className="text-xs text-ink-muted tabular-nums">
                  {notifications.length} enviados
                </span>
              </div>
              <div className="divide-y divide-linen-border max-h-[420px] overflow-y-auto">
                {notifications.map((n) => (
                  <div key={n.logId} className="p-4 px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="text-sm font-medium text-ink">{n.subject}</p>
                      <p className="text-xs text-ink-secondary">{n.bodyPreview}</p>
                      <p className="text-[11px] text-ink-muted">
                        Para: {n.recipientEmail} · Estado:{' '}
                        {n.deliveryStatus === 'sent_smtp' ? 'Enviado por SMTP' : 'Registrado en buzón local'}
                      </p>
                    </div>
                    <span className="text-xs font-mono text-ink-muted tabular-nums shrink-0">
                      {new Date(n.createdAt).toLocaleString('es-MX', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-linen-card border border-linen-border rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-linen-border flex items-center justify-between">
                <h3 className="text-sm font-semibold text-ink flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-700" />
                  <span>Auditoría de política semanal (reagendamientos y faltas)</span>
                </h3>
                <span className="text-xs text-ink-muted tabular-nums">{policyEvents.length}</span>
              </div>
              <div className="divide-y divide-linen-border">
                {policyEvents.map((ev) => (
                  <div key={ev.eventId} className="p-4 px-6 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold text-ink">
                        {ev.type === 'auto_cancellation'
                          ? 'Cancelación automática (3/3)'
                          : ev.type === 'no_show'
                            ? 'Inasistencia registrada'
                            : 'Reagendamiento'}
                      </p>
                      <p className="text-xs text-ink-secondary mt-0.5">{ev.reason}</p>
                    </div>
                    <span className="text-xs font-mono text-ink-muted tabular-nums shrink-0">
                      {ev.weekKey}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: AVAILABILITY / SLOT BLOCKER */}
        {activeTab === 'availability' && (
          <div className="bg-linen-card border border-linen-border rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-linen-border pb-4">
              <div>
                <h3 className="text-sm font-semibold text-ink">
                  Control manual de horarios del consultorio
                </h3>
                <p className="text-xs text-ink-muted mt-0.5">
                  Bloquea o libera horarios específicos para evitar reservaciones durante ausencias o congresos.
                </p>
              </div>
              <select
                aria-label="Seleccionar fecha para bloquear horarios"
                value={blockDate}
                onChange={(e) => setBlockDate(e.target.value)}
                className="px-3 py-2 text-xs text-ink bg-linen border border-linen-border-strong rounded-lg focus:border-sage"
              >
                {nextOpenDates.map((d) => (
                  <option key={d} value={d}>
                    {formatDateShortEs(d)} ({d})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {CLINIC_HOURS.map((time) => {
                const slotId = buildSlotId(blockDate, time);
                const existingSlot = slots.find((s) => s.slotId === slotId);
                const isBooked = existingSlot?.status === 'booked';
                const isBlocked = existingSlot?.status === 'blocked';
                return (
                  <button
                    key={slotId}
                    type="button"
                    disabled={isBooked || busyId === slotId}
                    onClick={() =>
                      void handleAction(
                        slotId,
                        () => onToggleBlockSlot(blockDate, time),
                        isBlocked
                          ? `Horario ${blockDate} ${time} liberado.`
                          : `Horario ${blockDate} ${time} bloqueado en el calendario.`
                      )
                    }
                    className={`p-3.5 rounded-lg border text-left space-y-1 transition-colors ${
                      isBooked
                        ? 'bg-linen-muted border-linen-border text-ink-muted/70 cursor-not-allowed'
                        : isBlocked
                          ? 'bg-amber-50/70 border-amber-300 text-amber-900 hover:bg-amber-100/70'
                          : 'bg-linen border-linen-border text-ink hover:border-sage'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-sm font-semibold tabular-nums">{time}</span>
                      {isBlocked ? (
                        <Lock className="w-3.5 h-3.5 text-amber-700" />
                      ) : isBooked ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-ink-muted/70" />
                      ) : (
                        <Unlock className="w-3.5 h-3.5 text-sage-ink" />
                      )}
                    </div>
                    <p className="text-[11px]">
                      {isBooked
                        ? 'Reservado por paciente'
                        : isBlocked
                          ? 'Bloqueado (clic para abrir)'
                          : 'Disponible (clic para bloquear)'}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 6: DAILY PATIENT BULLETIN */}
        {activeTab === 'bulletin' && (
          <AdminBulletinManager
            bulletins={bulletins}
            defaultAuthorName={clinicSettings.nutritionistName}
            onPublishBulletin={onPublishBulletin}
            onDeleteBulletin={onDeleteBulletin}
            onNotify={(tone, text) => setNotice({ tone, text })}
          />
        )}

        {/* TAB 7: CONTACT & PRICES SETTINGS */}
        {activeTab === 'settings' && (
          <AdminSettingsManager
            clinicSettings={clinicSettings}
            services={services}
            onSaveSettings={onSaveClinicSettings}
            onNotify={(tone, text) => setNotice({ tone, text })}
          />
        )}
      </div>

      {/* Patient Clinical File Modal */}
      {editingPatient && (
        <div
          className="fixed inset-0 z-50 bg-ink/45 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="patient-editor-title"
        >
          <form
            onSubmit={handleSavePatientEdit}
            className="bg-linen-card border border-linen-border rounded-xl w-full max-w-md p-6 space-y-4 relative"
          >
            <button
              type="button"
              onClick={() => setEditingPatient(null)}
              aria-label="Cerrar expediente"
              className="absolute top-4 right-4 p-2 text-ink-muted hover:text-ink rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="pr-8">
              <h3 id="patient-editor-title" className="text-lg font-semibold text-ink">
                Expediente: {editingPatient.fullName}
              </h3>
              <p className="text-xs text-ink-muted">{editingPatient.email}</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="admin-weight" className="block text-xs font-medium text-ink-secondary">
                  Peso actual (kg)
                </label>
                <input
                  id="admin-weight"
                  type="number"
                  step="0.1"
                  min="0"
                  max="400"
                  value={editWeight}
                  onChange={(e) => setEditWeight(e.target.value)}
                  className="w-full px-3 py-2 text-sm text-ink bg-linen font-mono tabular-nums border border-linen-border-strong rounded-lg focus:border-sage"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="admin-phone" className="block text-xs font-medium text-ink-secondary">
                  Teléfono
                </label>
                <input
                  id="admin-phone"
                  type="tel"
                  maxLength={30}
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm text-ink bg-linen border border-linen-border-strong rounded-lg focus:border-sage"
                />
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor="admin-goal" className="block text-xs font-medium text-ink-secondary">
                Objetivo clínico
              </label>
              <input
                id="admin-goal"
                type="text"
                maxLength={180}
                value={editGoal}
                onChange={(e) => setEditGoal(e.target.value)}
                className="w-full px-3 py-2 text-sm text-ink bg-linen border border-linen-border-strong rounded-lg focus:border-sage"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="admin-allergies" className="block text-xs font-medium text-ink-secondary">
                Alergias e intolerancias
              </label>
              <textarea
                id="admin-allergies"
                rows={2}
                maxLength={280}
                value={editAllergies}
                onChange={(e) => setEditAllergies(e.target.value)}
                className="w-full px-3 py-2 text-sm text-ink bg-linen border border-linen-border-strong rounded-lg focus:border-sage"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-linen-border">
              <button
                type="button"
                onClick={() => setEditingPatient(null)}
                className="px-4 py-2 text-xs font-medium text-ink-secondary hover:bg-linen-muted rounded-lg transition-colors"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-linen-card bg-sage hover:bg-sage-hover rounded-lg transition-colors"
              >
                Guardar expediente
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
