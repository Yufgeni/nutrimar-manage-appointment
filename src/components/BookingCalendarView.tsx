import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Lock,
  Mail,
  Newspaper,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import type {
  Appointment,
  BulletinPost,
  ClinicSettings,
  ConsultationService,
  PaymentCardInput,
  SlotLock,
  UserProfile,
} from '../types';
import { CLINIC_IMAGES } from '../data/clinicData';
import {
  buildSlotId,
  capitalizeFirst,
  CLINIC_HOURS,
  formatCurrencyMxn,
  formatDateLongEs,
  getEffectiveWeeklyStrikes,
  getIsoWeekKey,
  isClinicOpenDay,
  isSlotAvailable,
  toDateStr,
  validatePaymentCard,
  WEEKLY_STRIKE_LIMIT,
} from '../utils/bookingPolicy';

interface BookingCalendarViewProps {
  currentUser: UserProfile | null;
  slots: SlotLock[];
  clinicSettings: ClinicSettings;
  services: ConsultationService[];
  latestBulletin: BulletinPost | null;
  onOpenAuth: () => void;
  onConfirmBooking: (params: {
    service: ConsultationService;
    date: string;
    time: string;
    notes: string;
    card: PaymentCardInput;
  }) => Promise<{ appointment: Appointment; receiptCode: string; emailStatus: string }>;
  onGoToAppointments: () => void;
  onGoToBulletin: () => void;
}

const WEEKDAY_HEADERS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

function formatCardNumberDisplay(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 16);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

function formatExpiryDisplay(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (digits.length >= 3) {
    return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  }
  return digits;
}

export function BookingCalendarView({
  currentUser,
  slots,
  clinicSettings,
  services,
  latestBulletin,
  onOpenAuth,
  onConfirmBooking,
  onGoToAppointments,
  onGoToBulletin,
}: BookingCalendarViewProps) {
  const today = useMemo(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }, []);

  const defaultSelectedDate = useMemo(() => {
    const cursor = new Date(today);
    cursor.setDate(cursor.getDate() + 1);
    while (cursor.getDay() === 0) {
      cursor.setDate(cursor.getDate() + 1);
    }
    return toDateStr(cursor);
  }, [today]);

  const [selectedServiceId, setSelectedServiceId] = useState<string>(services[0].id);
  const [calendarMonth, setCalendarMonth] = useState<Date>(
    () => new Date(today.getFullYear(), today.getMonth(), 1)
  );
  const [selectedDate, setSelectedDate] = useState<string>(defaultSelectedDate);
  const [selectedTime, setSelectedTime] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [cardholderName, setCardholderName] = useState<string>(currentUser?.fullName || '');

  useEffect(() => {
    if (currentUser?.fullName && !cardholderName) {
      setCardholderName(currentUser.fullName);
    }
  }, [currentUser?.fullName, cardholderName]);

  const [cardNumber, setCardNumber] = useState<string>('');
  const [expiry, setExpiry] = useState<string>('');
  const [cvc, setCvc] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [confirmedReceipt, setConfirmedReceipt] = useState<{
    appointment: Appointment;
    receiptCode: string;
    emailStatus: string;
  } | null>(null);

  const selectedService = useMemo(
    () => services.find((s) => s.id === selectedServiceId) || services[0],
    [services, selectedServiceId]
  );

  const selectedWeekKey = useMemo(() => getIsoWeekKey(selectedDate), [selectedDate]);
  const userWeeklyStrikes = currentUser
    ? getEffectiveWeeklyStrikes(
        currentUser.weeklyStrikeCount,
        currentUser.strikeWeekKey,
        selectedWeekKey
      )
    : 0;
  const isPolicyBlockedForSelectedWeek = Boolean(
    currentUser && currentUser.policyBlockedWeek === selectedWeekKey
  );

  const calendarDays = useMemo(() => {
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    const firstDay = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const startOffset = (firstDay.getDay() + 6) % 7;
    const cells: Array<{ dateStr: string; dayNum: number; isPast: boolean; isOpen: boolean } | null> =
      [];

    for (let i = 0; i < startOffset; i += 1) {
      cells.push(null);
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const d = new Date(year, month, day);
      const dateStr = toDateStr(d);
      cells.push({
        dateStr,
        dayNum: day,
        isPast: d < today,
        isOpen: isClinicOpenDay(dateStr),
      });
    }
    return cells;
  }, [calendarMonth, today]);

  const monthLabel = useMemo(
    () =>
      capitalizeFirst(
        new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric' }).format(calendarMonth)
      ),
    [calendarMonth]
  );

  const slotsForSelectedDate = useMemo(() => {
    return CLINIC_HOURS.map((time) => {
      const slotId = buildSlotId(selectedDate, time);
      const lock = slots.find((s) => s.slotId === slotId);
      return {
        time,
        slotId,
        available: !lock,
        status: lock?.status || 'available',
      };
    });
  }, [selectedDate, slots]);

  const occupiedCountForDay = (dateStr: string) =>
    slots.filter((s) => s.date === dateStr).length;

  async function handleBookingSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!currentUser) {
      onOpenAuth();
      return;
    }

    if (isPolicyBlockedForSelectedWeek) {
      setFormError(
        `Tu cuenta alcanzó ${WEEKLY_STRIKE_LIMIT} incidencias en la semana ${selectedWeekKey}. Selecciona una fecha de la próxima semana o contacta a recepción.`
      );
      return;
    }

    if (!selectedTime) {
      setFormError('Selecciona un horario disponible en el calendario.');
      return;
    }

    const slotId = buildSlotId(selectedDate, selectedTime);
    if (!isSlotAvailable(slotId, slots)) {
      setFormError('Ese horario acaba de ser reservado. Elige otra hora disponible.');
      setSelectedTime('');
      return;
    }

    const cardPayload: PaymentCardInput = {
      cardholderName: cardholderName.trim() || currentUser.fullName,
      cardNumber,
      expiry,
      cvc,
    };

    const cardCheck = validatePaymentCard(cardPayload);
    if (!cardCheck.valid) {
      setFormError(cardCheck.error || 'Verifica los datos de tu tarjeta.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await onConfirmBooking({
        service: selectedService,
        date: selectedDate,
        time: selectedTime,
        notes: notes.trim(),
        card: cardPayload,
      });
      setConfirmedReceipt(result);
      setSelectedTime('');
      setNotes('');
      setCardNumber('');
      setExpiry('');
      setCvc('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo completar la reservación.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-12">
      {/* Clinical Hero Split — 2-column balanced stretch */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-7 flex flex-col justify-between bg-linen-card border border-linen-border rounded-xl p-8 sm:p-10 space-y-8">
          <div className="space-y-4">
            <p className="text-sm font-medium text-sage-ink">
              {clinicSettings.clinicName} · Consulta nutricional presencial y en línea
            </p>
            <h1 className="text-3xl sm:text-4xl font-semibold text-ink tracking-tight leading-[1.15]">
              Agenda tu consulta nutricional con confirmación inmediata y pago seguro
            </h1>
            <p className="text-base text-ink-secondary leading-relaxed max-w-2xl">
              Elige fecha y hora en tiempo real. Cada reservación bloquea el horario al instante para evitar empalmes, envía recordatorios automáticos por correo electrónico y te mantiene al día con nuestro boletín nutricional diario.
            </p>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-xs text-ink-secondary">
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

          <div className="pt-6 border-t border-linen-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <img
                src={CLINIC_IMAGES.nutritionistPortrait}
                alt={clinicSettings.nutritionistName}
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-full object-cover border border-linen-border shrink-0"
              />
              <div>
                <p className="text-sm font-semibold text-ink">{clinicSettings.nutritionistName}</p>
                <p className="text-xs text-ink-muted">{clinicSettings.credentials}</p>
              </div>
            </div>
            <a
              href="#calendario-reservas"
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-linen-card bg-sage hover:bg-sage-hover rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Calendar className="w-4 h-4" />
              <span>Reservar cita</span>
            </a>
          </div>
        </div>

        <div className="lg:col-span-5 relative rounded-xl overflow-hidden border border-linen-border bg-linen-muted min-h-[260px]">
          <img
            src={CLINIC_IMAGES.heroClinic}
            alt="Consultorio clínico de nutrición NutriMar con iluminación natural"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover lg:absolute lg:inset-0"
          />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink/85 via-ink/40 to-transparent p-6 text-linen-card">
            <p className="text-sm font-medium">{clinicSettings.location}</p>
            <p className="text-xs text-linen mt-0.5">{clinicSettings.hoursLabel}</p>
          </div>
        </div>
      </section>

      {/* Key Operational Guarantees Strip */}
      <section
        aria-label="Garantías del sistema de citas"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-linen-border bg-linen-card rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-linen-border"
      >
        <div className="p-5 space-y-1">
          <p className="text-xs font-medium text-ink-muted">Disponibilidad exacta</p>
          <p className="text-sm font-semibold text-ink">Bloqueo atómico de horarios</p>
          <p className="text-xs text-ink-secondary">Sin reservas duplicadas en el mismo horario.</p>
        </div>
        <div className="p-5 space-y-1">
          <p className="text-xs font-medium text-ink-muted">Notificaciones por correo</p>
          <p className="text-sm font-semibold text-ink">Recordatorios 24 h y 2 h antes</p>
          <p className="text-xs text-ink-secondary">Confirmación, recibo y avisos automáticos.</p>
        </div>
        <div className="p-5 space-y-1">
          <p className="text-xs font-medium text-ink-muted">Contenido clínico</p>
          <p className="text-sm font-semibold text-ink">Boletín informativo diario</p>
          <p className="text-xs text-ink-secondary">Consejos y guías publicadas cada día para pacientes.</p>
        </div>
        <div className="p-5 space-y-1">
          <p className="text-xs font-medium text-ink-muted">Política de asistencia</p>
          <p className="text-sm font-semibold text-ink">Máximo 3 cambios o faltas/semana</p>
          <p className="text-xs text-ink-secondary">Cancelación automática al llegar al límite semanal.</p>
        </div>
      </section>

      {/* Main Booking Flow */}
      <section id="calendario-reservas" className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-linen-border pb-5">
          <div className="space-y-1">
            <h2 className="text-2xl font-semibold text-ink tracking-tight">
              Reserva tu consulta paso a paso
            </h2>
            <p className="text-sm text-ink-secondary">
              Selecciona el tipo de consulta, elige fecha y horario libre y completa tu pago en línea.
            </p>
          </div>
          {currentUser && (
            <div className="text-xs text-ink-secondary flex items-center gap-2 tabular-nums">
              <span>Semana {selectedWeekKey}</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  userWeeklyStrikes >= 2 ? 'text-amber-800 font-semibold' : 'text-ink font-medium'
                }
              >
                Incidencias: {userWeeklyStrikes} / {WEEKLY_STRIKE_LIMIT}
              </span>
            </div>
          )}
        </div>

        {/* Confirmation Banner */}
        {confirmedReceipt && (
          <div
            className="bg-sage/15 border border-sage/50 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4"
            role="status"
          >
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-sage-deep font-semibold text-base">
                <CheckCircle2 className="w-5 h-5 text-sage-ink" />
                <span>Cita reservada y horario bloqueado correctamente</span>
              </div>
              <p className="text-sm text-ink-secondary">
                {confirmedReceipt.appointment.serviceName} ·{' '}
                <span>{formatDateLongEs(confirmedReceipt.appointment.date)}</span> a las{' '}
                <strong className="font-mono tabular-nums text-ink">{confirmedReceipt.appointment.time} h</strong>
              </p>
              <p className="text-xs text-ink-muted font-mono tabular-nums">
                Recibo {confirmedReceipt.receiptCode} · {formatCurrencyMxn(confirmedReceipt.appointment.priceMxn)} ·
                Correo de confirmación y recordatorios programados ({confirmedReceipt.emailStatus})
              </p>
            </div>
            <button
              type="button"
              onClick={onGoToAppointments}
              className="px-4 py-2.5 text-sm font-semibold text-linen-card bg-sage hover:bg-sage-hover rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Ver en Mis citas
            </button>
          </div>
        )}

        {/* Step 1: Service Catalog (Dynamic Editable Prices) */}
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-ink">1. Selecciona el tipo de consulta</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {services.map((service) => {
              const isSelected = service.id === selectedServiceId;
              return (
                <button
                  key={service.id}
                  type="button"
                  onClick={() => setSelectedServiceId(service.id)}
                  aria-pressed={isSelected}
                  className={`text-left p-5 rounded-xl border transition-colors flex flex-col justify-between gap-4 ${
                    isSelected
                      ? 'bg-sage/15 border-sage ring-1 ring-sage'
                      : 'bg-linen-card border-linen-border hover:border-sage/70'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs text-ink-muted tabular-nums">
                      <span>{service.durationMinutes} min</span>
                      <span className="font-mono font-semibold text-ink text-sm">
                        {formatCurrencyMxn(service.priceMxn)}
                      </span>
                    </div>
                    <p className="text-base font-semibold text-ink leading-snug">
                      {service.name}
                    </p>
                    <p className="text-xs text-ink-secondary leading-relaxed">{service.summary}</p>
                  </div>
                  <p className="text-xs font-medium text-sage-ink">
                    {isSelected ? 'Consulta seleccionada' : 'Seleccionar consulta'}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Step 2 & 3: Calendar + Time Slots + Integrated Online Checkout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Calendar & Slots */}
          <div className="lg:col-span-7 bg-linen-card border border-linen-border rounded-xl p-6 space-y-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-ink">
                  2. Fecha y horario disponible
                </h3>
                <p className="text-xs text-ink-muted mt-0.5">{monthLabel}</p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Mes anterior"
                  onClick={() =>
                    setCalendarMonth(
                      new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1)
                    )
                  }
                  className="p-2 text-ink-secondary hover:text-ink hover:bg-linen-muted border border-linen-border rounded-lg transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="Mes siguiente"
                  onClick={() =>
                    setCalendarMonth(
                      new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1)
                    )
                  }
                  className="p-2 text-ink-secondary hover:text-ink hover:bg-linen-muted border border-linen-border rounded-lg transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Weekday Grid */}
            <div className="space-y-2">
              <div className="grid grid-cols-7 gap-1.5 text-center">
                {WEEKDAY_HEADERS.map((wd) => (
                  <span key={wd} className="text-xs font-medium text-ink-muted py-1">
                    {wd}
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {calendarDays.map((cell, idx) => {
                  if (!cell) {
                    return <div key={`empty-${idx}`} className="h-11" />;
                  }
                  const disabled = cell.isPast || !cell.isOpen;
                  const isSelected = cell.dateStr === selectedDate;
                  const occupied = occupiedCountForDay(cell.dateStr);
                  const allFull = occupied >= CLINIC_HOURS.length;

                  return (
                    <button
                      key={cell.dateStr}
                      type="button"
                      disabled={disabled || allFull}
                      onClick={() => {
                        setSelectedDate(cell.dateStr);
                        setSelectedTime('');
                        setFormError(null);
                      }}
                      aria-label={`Seleccionar ${cell.dateStr}`}
                      aria-pressed={isSelected}
                      className={`h-11 rounded-lg text-sm font-medium tabular-nums flex flex-col items-center justify-center transition-colors border ${
                        isSelected
                          ? 'bg-sage text-linen-card border-sage font-semibold'
                          : disabled || allFull
                            ? 'bg-linen text-ink-muted/45 border-transparent cursor-not-allowed'
                            : 'bg-linen-card text-ink border-linen-border hover:border-sage'
                      }`}
                    >
                      <span>{cell.dayNum}</span>
                      {!disabled && occupied > 0 && !isSelected && (
                        <span className="text-[10px] leading-none text-ink-muted">
                          {CLINIC_HOURS.length - occupied} disp.
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Time Slots for Selected Date */}
            <div className="pt-5 border-t border-linen-border space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-ink">
                  Horarios para {formatDateLongEs(selectedDate)}
                </p>
                <p className="text-xs text-ink-muted">
                  Horario de México (CST) · Bloqueo instantáneo
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {slotsForSelectedDate.map((slot) => {
                  const isPicked = selectedTime === slot.time;
                  return (
                    <button
                      key={slot.slotId}
                      type="button"
                      disabled={!slot.available}
                      onClick={() => {
                        setSelectedTime(slot.time);
                        setFormError(null);
                      }}
                      aria-label={
                        slot.available
                          ? `Horario disponible ${slot.time}`
                          : `Horario ocupado ${slot.time}`
                      }
                      aria-pressed={isPicked}
                      className={`px-3 py-3 rounded-lg border text-sm font-mono tabular-nums transition-colors flex flex-col items-center justify-center gap-0.5 ${
                        isPicked
                          ? 'bg-sage text-linen-card border-sage'
                          : slot.available
                            ? 'bg-linen-card text-ink border-linen-border hover:border-sage'
                            : 'bg-linen-muted text-ink-muted/65 border-linen-border cursor-not-allowed'
                      }`}
                    >
                      <span className="font-medium">{slot.time}</span>
                      <span
                        className={`text-[11px] font-sans ${
                          isPicked
                            ? 'text-linen'
                            : slot.available
                              ? 'text-sage-ink'
                              : 'text-ink-muted/75'
                        }`}
                      >
                        {slot.available
                          ? isPicked
                            ? 'Seleccionado'
                            : 'Disponible'
                          : slot.status === 'blocked'
                            ? 'Bloqueado'
                            : 'Ocupado'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Step 3: Checkout & Confirmation Form */}
          <form
            onSubmit={handleBookingSubmit}
            className="lg:col-span-5 bg-linen-card border border-linen-border rounded-xl p-6 space-y-5"
          >
            <div className="space-y-1 border-b border-linen-border pb-4">
              <h3 className="text-sm font-semibold text-ink">
                3. Resumen y pago en línea
              </h3>
              <p className="text-xs text-ink-muted">
                Tu horario queda reservado y bloqueado al aprobarse el pago.
              </p>
            </div>

            {/* Summary Lines */}
            <dl className="space-y-2.5 text-sm">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-ink-muted">Consulta</dt>
                <dd className="font-medium text-ink text-right">{selectedService.name}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-ink-muted">Fecha</dt>
                <dd className="font-medium text-ink text-right">
                  {formatDateLongEs(selectedDate)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-ink-muted">Horario</dt>
                <dd className="font-mono font-medium text-ink tabular-nums">
                  {selectedTime ? `${selectedTime} h (${selectedService.durationMinutes} min)` : 'Sin seleccionar'}
                </dd>
              </div>
              <div className="pt-2.5 border-t border-linen-border flex items-center justify-between gap-2">
                <dt className="font-semibold text-ink">Total a pagar</dt>
                <dd className="text-lg font-mono font-semibold text-sage-ink tabular-nums">
                  {formatCurrencyMxn(selectedService.priceMxn)}
                </dd>
              </div>
            </dl>

            {isPolicyBlockedForSelectedWeek && (
              <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Política semanal activa: alcanzaste 3 incidencias (faltas o reagendamientos) en la semana {selectedWeekKey}. Selecciona una fecha de otra semana o solicita revisión en clínica.
                </span>
              </div>
            )}

            {!currentUser ? (
              <div className="p-4 bg-linen border border-linen-border rounded-lg space-y-3">
                <div className="flex items-start gap-2.5">
                  <Lock className="w-4 h-4 text-sage-ink shrink-0 mt-0.5" />
                  <p className="text-xs text-ink-secondary leading-relaxed">
                    Para reservar y recibir recordatorios automáticos por correo, inicia sesión con tu cuenta registrada en NutriMar.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-linen-card bg-sage hover:bg-sage-hover rounded-lg transition-colors"
                >
                  Iniciar sesión para reservar
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="booking-notes" className="block text-xs font-medium text-ink-secondary">
                    Objetivo o motivo de consulta (opcional)
                  </label>
                  <textarea
                    id="booking-notes"
                    rows={2}
                    maxLength={400}
                    placeholder="Ej. Control de glucosa, plan deportivo, alergias recientes…"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-linen border border-linen-border-strong rounded-lg focus:border-sage"
                  />
                </div>

                {/* Payment Card Fields */}
                <div className="pt-3 border-t border-linen-border space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-ink flex items-center gap-1.5">
                      <CreditCard className="w-3.5 h-3.5 text-sage-ink" />
                      <span>Pago con tarjeta de crédito o débito</span>
                    </span>
                    <span className="text-[11px] text-ink-muted">Validación cifrada</span>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="card-holder" className="block text-xs font-medium text-ink-secondary">
                      Nombre del titular
                    </label>
                    <input
                      id="card-holder"
                      type="text"
                      required
                      value={cardholderName}
                      onChange={(e) => setCardholderName(e.target.value)}
                      placeholder="Nombre como aparece en la tarjeta"
                      className="w-full px-3 py-2 text-sm bg-linen border border-linen-border-strong rounded-lg focus:border-sage"
                    />
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="card-number" className="block text-xs font-medium text-ink-secondary">
                      Número de tarjeta
                    </label>
                    <input
                      id="card-number"
                      type="text"
                      inputMode="numeric"
                      required
                      value={cardNumber}
                      onChange={(e) => setCardNumber(formatCardNumberDisplay(e.target.value))}
                      placeholder="4242 4242 4242 4242"
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-linen border border-linen-border-strong rounded-lg focus:border-sage"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label htmlFor="card-expiry" className="block text-xs font-medium text-ink-secondary">
                        Vencimiento (MM/AA)
                      </label>
                      <input
                        id="card-expiry"
                        type="text"
                        inputMode="numeric"
                        required
                        maxLength={5}
                        value={expiry}
                        onChange={(e) => setExpiry(formatExpiryDisplay(e.target.value))}
                        placeholder="12/28"
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-linen border border-linen-border-strong rounded-lg focus:border-sage"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="card-cvc" className="block text-xs font-medium text-ink-secondary">
                        Código CVC
                      </label>
                      <input
                        id="card-cvc"
                        type="text"
                        inputMode="numeric"
                        required
                        maxLength={4}
                        value={cvc}
                        onChange={(e) => setCvc(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder="424"
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-linen border border-linen-border-strong rounded-lg focus:border-sage"
                      />
                    </div>
                  </div>
                </div>

                {formError && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800" role="alert">
                    {formError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting || !selectedTime || isPolicyBlockedForSelectedWeek}
                  className="w-full flex items-center justify-center gap-2 py-3 px-4 text-sm font-semibold text-linen-card bg-sage hover:bg-sage-hover disabled:opacity-50 rounded-lg transition-colors"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    {isSubmitting
                      ? 'Procesando pago y bloqueando horario…'
                      : `Pagar ${formatCurrencyMxn(selectedService.priceMxn)} y confirmar cita`}
                  </span>
                </button>

                <p className="text-[11px] text-ink-muted leading-relaxed flex items-start gap-1.5">
                  <Mail className="w-3.5 h-3.5 shrink-0 mt-0.5 text-ink-muted" />
                  <span>
                    Enviaremos confirmación, recibo y recordatorios automáticos a{' '}
                    <strong className="text-ink-secondary">{currentUser.email}</strong>. Al acumular 3 reagendamientos o inasistencias en la misma semana se aplica cancelación automática.
                  </span>
                </p>
              </div>
            )}
          </form>
        </div>
      </section>

      {/* Daily Patient Bulletin Preview Strip */}
      {latestBulletin && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center bg-linen-card border border-linen-border rounded-xl p-6 sm:p-8">
          <div className="lg:col-span-5 overflow-hidden rounded-lg border border-linen-border bg-linen-muted">
            <img
              src={latestBulletin.imageUrl || CLINIC_IMAGES.editorialMealPlan}
              alt={latestBulletin.title}
              referrerPolicy="no-referrer"
              className="w-full h-56 sm:h-64 object-cover"
            />
          </div>
          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
              <span className="inline-flex items-center gap-1.5 font-semibold text-sage-ink">
                <Newspaper className="w-3.5 h-3.5" />
                <span>Boletín del día</span>
              </span>
              <span aria-hidden="true">·</span>
              <span>{formatDateLongEs(latestBulletin.publishDate)}</span>
            </div>
            <h3 className="text-xl font-semibold text-ink leading-snug">
              {latestBulletin.title}
            </h3>
            <p className="text-sm text-ink-secondary leading-relaxed line-clamp-3 whitespace-pre-line">
              {latestBulletin.content}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-linen-border">
              <div className="flex items-center gap-4 text-xs text-ink-muted">
                <span className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-sage-ink" />
                  <span>Actualizado por {latestBulletin.authorName}</span>
                </span>
              </div>
              <button
                type="button"
                onClick={onGoToBulletin}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-sage-ink hover:underline"
              >
                <span>Ver boletín completo</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
