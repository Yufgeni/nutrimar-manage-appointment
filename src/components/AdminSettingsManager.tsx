import React, { useEffect, useState } from 'react';
import { DollarSign, Mail, Phone, Save } from 'lucide-react';
import type { ClinicSettings, ConsultationService, ConsultationServiceId } from '../types';
import { formatCurrencyMxn } from '../utils/bookingPolicy';

interface AdminSettingsManagerProps {
  clinicSettings: ClinicSettings;
  services: ConsultationService[];
  onSaveSettings: (
    next: Omit<ClinicSettings, 'settingsId' | 'updatedAt'>
  ) => Promise<void>;
  onNotify: (tone: 'success' | 'warning' | 'error', text: string) => void;
}

export function AdminSettingsManager({
  clinicSettings,
  services,
  onSaveSettings,
  onNotify,
}: AdminSettingsManagerProps) {
  const [nutritionistName, setNutritionistName] = useState(clinicSettings.nutritionistName);
  const [credentials, setCredentials] = useState(clinicSettings.credentials);
  const [contactEmail, setContactEmail] = useState(clinicSettings.contactEmail);
  const [contactPhone, setContactPhone] = useState(clinicSettings.contactPhone);
  const [location, setLocation] = useState(clinicSettings.location);
  const [hoursLabel, setHoursLabel] = useState(clinicSettings.hoursLabel);
  const [prices, setPrices] = useState<Record<ConsultationServiceId, string>>({
    eval_inicial: String(clinicSettings.servicePrices.eval_inicial),
    seguimiento: String(clinicSettings.servicePrices.seguimiento),
    deportiva: String(clinicSettings.servicePrices.deportiva),
    metabolico: String(clinicSettings.servicePrices.metabolico),
  });
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setNutritionistName(clinicSettings.nutritionistName);
    setCredentials(clinicSettings.credentials);
    setContactEmail(clinicSettings.contactEmail);
    setContactPhone(clinicSettings.contactPhone);
    setLocation(clinicSettings.location);
    setHoursLabel(clinicSettings.hoursLabel);
    setPrices({
      eval_inicial: String(clinicSettings.servicePrices.eval_inicial),
      seguimiento: String(clinicSettings.servicePrices.seguimiento),
      deportiva: String(clinicSettings.servicePrices.deportiva),
      metabolico: String(clinicSettings.servicePrices.metabolico),
    });
  }, [clinicSettings]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanEmail = contactEmail.trim();
    const cleanPhone = contactPhone.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      onNotify('error', 'Ingresa un correo electrónico de contacto válido.');
      return;
    }
    if (cleanPhone.length < 5) {
      onNotify('error', 'Ingresa un teléfono de contacto válido.');
      return;
    }

    const parsedPrices: Record<ConsultationServiceId, number> = {
      eval_inicial: Math.round(Number(prices.eval_inicial)),
      seguimiento: Math.round(Number(prices.seguimiento)),
      deportiva: Math.round(Number(prices.deportiva)),
      metabolico: Math.round(Number(prices.metabolico)),
    };

    for (const val of Object.values(parsedPrices)) {
      if (!Number.isFinite(val) || val < 1 || val > 50000) {
        onNotify('error', 'Todos los precios deben ser montos válidos entre $1 y $50,000 MXN.');
        return;
      }
    }

    setIsSaving(true);
    try {
      await onSaveSettings({
        clinicName: 'NutriMar',
        nutritionistName: nutritionistName.trim() || clinicSettings.nutritionistName,
        credentials: credentials.trim(),
        contactEmail: cleanEmail,
        contactPhone: cleanPhone,
        location: location.trim(),
        hoursLabel: hoursLabel.trim(),
        servicePrices: parsedPrices,
      });
      onNotify(
        'success',
        'Datos de contacto y precios actualizados. Ya se reflejan en todo NutriMar.'
      );
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'No se pudieron guardar los cambios.'
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* Contact Information Card */}
      <div className="bg-linen-card border border-linen-border rounded-xl p-6 space-y-5">
        <div className="space-y-1 border-b border-linen-border pb-4">
          <h3 className="text-base font-semibold text-ink">
            Datos de contacto y consultorio
          </h3>
          <p className="text-xs text-ink-muted">
            Actualiza tu correo electrónico, teléfono o información de atención en cualquier momento. Los cambios aparecen de inmediato en la portada, boletín y pie de página.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label
              htmlFor="clinic-contact-email"
              className="flex items-center gap-1.5 text-xs font-medium text-ink-secondary"
            >
              <Mail className="w-3.5 h-3.5 text-sage-ink" />
              <span>Correo de contacto</span>
            </label>
            <input
              id="clinic-contact-email"
              type="email"
              required
              maxLength={180}
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              placeholder="contacto@nutrimar.mx"
              className="w-full px-3.5 py-2.5 text-sm bg-linen border border-linen-border-strong rounded-lg focus:border-sage"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="clinic-contact-phone"
              className="flex items-center gap-1.5 text-xs font-medium text-ink-secondary"
            >
              <Phone className="w-3.5 h-3.5 text-sage-ink" />
              <span>Teléfono / WhatsApp de contacto</span>
            </label>
            <input
              id="clinic-contact-phone"
              type="tel"
              required
              maxLength={30}
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              placeholder="+52 55 4120 8900"
              className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-linen border border-linen-border-strong rounded-lg focus:border-sage"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="clinic-nutritionist" className="block text-xs font-medium text-ink-secondary">
              Nombre del especialista
            </label>
            <input
              id="clinic-nutritionist"
              type="text"
              required
              maxLength={120}
              value={nutritionistName}
              onChange={(e) => setNutritionistName(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-linen border border-linen-border-strong rounded-lg focus:border-sage"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="clinic-credentials" className="block text-xs font-medium text-ink-secondary">
              Cédula y especialidad
            </label>
            <input
              id="clinic-credentials"
              type="text"
              maxLength={160}
              value={credentials}
              onChange={(e) => setCredentials(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-linen border border-linen-border-strong rounded-lg focus:border-sage"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="clinic-location" className="block text-xs font-medium text-ink-secondary">
              Ubicación / modalidad
            </label>
            <input
              id="clinic-location"
              type="text"
              maxLength={180}
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-linen border border-linen-border-strong rounded-lg focus:border-sage"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="clinic-hours" className="block text-xs font-medium text-ink-secondary">
              Horario de atención
            </label>
            <input
              id="clinic-hours"
              type="text"
              maxLength={120}
              value={hoursLabel}
              onChange={(e) => setHoursLabel(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-linen border border-linen-border-strong rounded-lg focus:border-sage"
            />
          </div>
        </div>
      </div>

      {/* Consultation Prices Card */}
      <div className="bg-linen-card border border-linen-border rounded-xl p-6 space-y-5">
        <div className="space-y-1 border-b border-linen-border pb-4">
          <h3 className="text-base font-semibold text-ink flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-sage-ink" />
            <span>Precios de consultas (MXN)</span>
          </h3>
          <p className="text-xs text-ink-muted">
            Modifica el costo de cada tipo de consulta. Las nuevas reservaciones tomarán estos precios automáticamente.
          </p>
        </div>

        <div className="divide-y divide-linen-border">
          {services.map((service) => (
            <div
              key={service.id}
              className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-0.5">
                <label
                  htmlFor={`price-${service.id}`}
                  className="text-sm font-semibold text-ink block"
                >
                  {service.name}
                </label>
                <p className="text-xs text-ink-muted">
                  {service.durationMinutes} min · Precio actual:{' '}
                  <span className="font-mono tabular-nums text-ink-secondary">
                    {formatCurrencyMxn(service.priceMxn)}
                  </span>
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="text-sm font-mono text-ink-muted">$</span>
                <input
                  id={`price-${service.id}`}
                  type="number"
                  min={1}
                  max={50000}
                  step={1}
                  required
                  value={prices[service.id]}
                  onChange={(e) =>
                    setPrices((prev) => ({
                      ...prev,
                      [service.id]: e.target.value,
                    }))
                  }
                  className="w-32 px-3 py-2 text-sm font-mono font-semibold text-right tabular-nums bg-linen border border-linen-border-strong rounded-lg focus:border-sage"
                />
                <span className="text-xs font-medium text-ink-muted">MXN</span>
              </div>
            </div>
          ))}
        </div>

        <div className="pt-4 border-t border-linen-border flex items-center justify-end">
          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-linen-card bg-sage hover:bg-sage-hover disabled:opacity-50 rounded-lg transition-colors"
          >
            <Save className="w-4 h-4" />
            <span>{isSaving ? 'Guardando…' : 'Guardar cambios'}</span>
          </button>
        </div>
      </div>
    </form>
  );
}
