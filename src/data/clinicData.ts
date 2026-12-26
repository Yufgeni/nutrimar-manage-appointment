import type {
  Appointment,
  BulletinPost,
  ClinicSettings,
  ConsultationService,
  ConsultationServiceId,
  NotificationLog,
  PaymentRecord,
  PolicyEvent,
  SlotLock,
  UserProfile,
} from '../types';
import { buildSlotId, getIsoWeekKey, toDateStr } from '../utils/bookingPolicy';

export const CLINIC_IMAGES = {
  heroClinic: '/src/assets/images/hero_nutrition_clinic_1798260153097.jpg',
  nutritionistPortrait: '/src/assets/images/nutritionist_portrait_1798260153490.jpg',
  editorialMealPlan: '/src/assets/images/consultation_editorial_1798260153931.jpg',
} as const;

export const DEFAULT_SERVICE_PRICES: Record<ConsultationServiceId, number> = {
  eval_inicial: 950,
  seguimiento: 750,
  deportiva: 1100,
  metabolico: 1050,
};

export const DEFAULT_CLINIC_SETTINGS: ClinicSettings = {
  settingsId: 'main',
  clinicName: 'NutriMar',
  nutritionistName: 'Dra. Valeria Mendoza',
  credentials: 'Lic. en Nutrición Clínica · Céd. Prof. 11849203',
  contactEmail: 'contacto@nutrimar.mx',
  contactPhone: '+52 55 4120 8900',
  location: 'Consultorio Roma Norte, CDMX y videoconsulta en línea',
  hoursLabel: 'Lunes a sábado · 09:00 a 19:00',
  servicePrices: { ...DEFAULT_SERVICE_PRICES },
  updatedAt: new Date().toISOString(),
};

export const BASE_CONSULTATION_SERVICES: ConsultationService[] = [
  {
    id: 'eval_inicial',
    name: 'Evaluación Nutricional Inicial',
    durationMinutes: 60,
    priceMxn: DEFAULT_SERVICE_PRICES.eval_inicial,
    summary: 'Historia clínica completa, composición corporal, diagnóstico nutricional y plan alimentario personalizado.',
    includes: [
      'Análisis de biomarcadores y hábitos',
      'Plan semanal adaptable a tu rutina',
      'Guía de equivalentes y lista de compras',
    ],
  },
  {
    id: 'seguimiento',
    name: 'Consulta de Seguimiento',
    durationMinutes: 45,
    priceMxn: DEFAULT_SERVICE_PRICES.seguimiento,
    summary: 'Revisión de avances quincenal o mensual, ajuste de porciones, renovación de menús y resolución de dudas.',
    includes: [
      'Evaluación de progreso antropométrico',
      'Actualización de menú quincenal',
      'Ajuste por objetivos o síntomas',
    ],
  },
  {
    id: 'deportiva',
    name: 'Nutrición Deportiva',
    durationMinutes: 60,
    priceMxn: DEFAULT_SERVICE_PRICES.deportiva,
    summary: 'Periodización nutricional para rendimiento, recuperación muscular, hidratación y suplementación basada en evidencia.',
    includes: [
      'Cálculo energético por carga de entrenamiento',
      'Protocolo pre y post entrenamiento',
      'Suplementación personalizada segura',
    ],
  },
  {
    id: 'metabolico',
    name: 'Control Metabólico y Clínico',
    durationMinutes: 60,
    priceMxn: DEFAULT_SERVICE_PRICES.metabolico,
    summary: 'Manejo nutricional especializado para resistencia a la insulina, perfil lipídico, tiroides o salud digestiva.',
    includes: [
      'Interpretación nutricional de estudios de laboratorio',
      'Plan antiinflamatorio y control glucémico',
      'Seguimiento de síntomas digestivos',
    ],
  },
];

export function getServicesWithPrices(settings: ClinicSettings): ConsultationService[] {
  return BASE_CONSULTATION_SERVICES.map((service) => ({
    ...service,
    priceMxn:
      typeof settings.servicePrices[service.id] === 'number' &&
      settings.servicePrices[service.id] > 0
        ? settings.servicePrices[service.id]
        : service.priceMxn,
  }));
}

function getNextBusinessDates(base: Date, count: number): string[] {
  const result: string[] = [];
  const cursor = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  while (result.length < count) {
    cursor.setDate(cursor.getDate() + 1);
    if (cursor.getDay() !== 0) {
      result.push(toDateStr(cursor));
    }
  }
  return result;
}

export interface DemoDataset {
  users: UserProfile[];
  appointments: Appointment[];
  slots: SlotLock[];
  payments: PaymentRecord[];
  policyEvents: PolicyEvent[];
  notifications: NotificationLog[];
  bulletins: BulletinPost[];
  clinicSettings: ClinicSettings;
}

export function createDeterministicDemoDataset(referenceDate: Date = new Date()): DemoDataset {
  const [day1, day2, day3, day4] = getNextBusinessDates(referenceDate, 4);
  const week1 = getIsoWeekKey(day1);
  const week2 = getIsoWeekKey(day2);
  const todayStr = toDateStr(referenceDate);
  const yesterday = new Date(referenceDate);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = toDateStr(yesterday);
  const nowIso = referenceDate.toISOString();

  const clinicSettings: ClinicSettings = {
    ...DEFAULT_CLINIC_SETTINGS,
    servicePrices: { ...DEFAULT_SERVICE_PRICES },
    updatedAt: nowIso,
  };

  const bulletins: BulletinPost[] = [
    {
      bulletinId: 'bul_demo_001',
      title: 'Cómo equilibrar tus desayunos para mantener energía estable toda la mañana',
      content:
        'Comenzar el día combinando proteína de alta calidad, fibra soluble y grasas saludables ayuda a estabilizar la glucosa y evita picos de hambre a media mañana. Una opción práctica de 5 minutos: huevo o yogur griego natural con avena integral, frutos rojos y semillas de chía.\n\nRecuerda acompañar tu desayuno con un vaso de agua natural antes del café para optimizar tu hidratación celular.',
      imageUrl: CLINIC_IMAGES.editorialMealPlan,
      publishDate: todayStr,
      authorName: clinicSettings.nutritionistName,
      published: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      bulletinId: 'bul_demo_002',
      title: 'Guía rápida de hidratación y electrolitos para esta semana',
      content:
        'Durante jornadas largas o días de entrenamiento, la sed aparece cuando ya existe un déficit leve de hidratación. Distribuye tu ingesta en tomas pequeñas cada 60 a 90 minutos y prioriza agua natural o infusiones sin azúcar añadida.\n\nSi realizas más de 60 minutos de ejercicio moderado a intenso, revisaremos en tu consulta la proporción ideal de sodio y potasio según tu tasa de sudoración.',
      imageUrl: CLINIC_IMAGES.heroClinic,
      publishDate: yesterdayStr,
      authorName: clinicSettings.nutritionistName,
      published: true,
      createdAt: yesterday.toISOString(),
      updatedAt: yesterday.toISOString(),
    },
  ];

  const users: UserProfile[] = [
    {
      uid: 'demo_admin_owner',
      fullName: 'Dra. Valeria Mendoza',
      email: 'fernoxxo@gmail.com',
      phone: '+52 55 4120 8900',
      role: 'admin',
      weeklyStrikeCount: 0,
      strikeWeekKey: week1,
      policyBlockedWeek: '',
      clinicalGoal: 'Administración NutriMar',
      allergies: 'Ninguna',
      currentWeightKg: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      uid: 'demo_patient_sofia',
      fullName: 'Sofía Ramírez',
      email: 'sofia.ramirez@correo.mx',
      phone: '+52 55 2918 4412',
      role: 'patient',
      weeklyStrikeCount: 1,
      strikeWeekKey: week1,
      policyBlockedWeek: '',
      clinicalGoal: 'Mejorar energía diaria y composición corporal',
      allergies: 'Intolerancia leve a la lactosa',
      currentWeightKg: 64.5,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      uid: 'demo_patient_carlos',
      fullName: 'Carlos Herrera',
      email: 'carlos.herrera@correo.mx',
      phone: '+52 55 8372 1904',
      role: 'patient',
      weeklyStrikeCount: 2,
      strikeWeekKey: week1,
      policyBlockedWeek: '',
      clinicalGoal: 'Control de glucosa y triglicéridos',
      allergies: 'Mariscos',
      currentWeightKg: 86.2,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      uid: 'demo_patient_elena',
      fullName: 'Elena Morales',
      email: 'elena.morales@correo.mx',
      phone: '+52 55 6044 7721',
      role: 'patient',
      weeklyStrikeCount: 0,
      strikeWeekKey: week1,
      policyBlockedWeek: '',
      clinicalGoal: 'Preparación nutricional para medio maratón',
      allergies: 'Ninguna registrada',
      currentWeightKg: 58.0,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const appointments: Appointment[] = [
    {
      appointmentId: 'apt_demo_001',
      patientId: 'demo_patient_sofia',
      patientName: 'Sofía Ramírez',
      patientEmail: 'sofia.ramirez@correo.mx',
      serviceId: 'seguimiento',
      serviceName: 'Consulta de Seguimiento',
      date: day1,
      time: '10:00',
      slotId: buildSlotId(day1, '10:00'),
      durationMinutes: 45,
      priceMxn: 750,
      status: 'scheduled',
      paymentStatus: 'paid',
      paymentId: 'pay_demo_001',
      notes: 'Traer laboratorios de química sanguínea recientes.',
      rescheduleCount: 1,
      weekKey: week1,
      reminder24hSent: false,
      reminder2hSent: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      appointmentId: 'apt_demo_002',
      patientId: 'demo_patient_carlos',
      patientName: 'Carlos Herrera',
      patientEmail: 'carlos.herrera@correo.mx',
      serviceId: 'metabolico',
      serviceName: 'Control Metabólico y Clínico',
      date: day1,
      time: '12:00',
      slotId: buildSlotId(day1, '12:00'),
      durationMinutes: 60,
      priceMxn: 1050,
      status: 'scheduled',
      paymentStatus: 'paid',
      paymentId: 'pay_demo_002',
      notes: 'Revisión de curva de glucosa en ayuno.',
      rescheduleCount: 2,
      weekKey: week1,
      reminder24hSent: true,
      reminder2hSent: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      appointmentId: 'apt_demo_003',
      patientId: 'demo_patient_elena',
      patientName: 'Elena Morales',
      patientEmail: 'elena.morales@correo.mx',
      serviceId: 'deportiva',
      serviceName: 'Nutrición Deportiva',
      date: day2,
      time: '11:00',
      slotId: buildSlotId(day2, '11:00'),
      durationMinutes: 60,
      priceMxn: 1100,
      status: 'scheduled',
      paymentStatus: 'paid',
      paymentId: 'pay_demo_003',
      notes: 'Ajuste de carga de carbohidratos semana previa a carrera.',
      rescheduleCount: 0,
      weekKey: week2,
      reminder24hSent: false,
      reminder2hSent: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      appointmentId: 'apt_demo_004',
      patientId: 'demo_patient_sofia',
      patientName: 'Sofía Ramírez',
      patientEmail: 'sofia.ramirez@correo.mx',
      serviceId: 'eval_inicial',
      serviceName: 'Evaluación Nutricional Inicial',
      date: day4,
      time: '17:00',
      slotId: buildSlotId(day4, '17:00'),
      durationMinutes: 60,
      priceMxn: 950,
      status: 'completed',
      paymentStatus: 'paid',
      paymentId: 'pay_demo_004',
      notes: 'Primera consulta completada con entrega de plan fase 1.',
      rescheduleCount: 0,
      weekKey: getIsoWeekKey(day4),
      reminder24hSent: true,
      reminder2hSent: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const slots: SlotLock[] = [
    {
      slotId: buildSlotId(day1, '10:00'),
      date: day1,
      time: '10:00',
      status: 'booked',
      appointmentId: 'apt_demo_001',
      ownerId: 'demo_patient_sofia',
      createdAt: nowIso,
    },
    {
      slotId: buildSlotId(day1, '12:00'),
      date: day1,
      time: '12:00',
      status: 'booked',
      appointmentId: 'apt_demo_002',
      ownerId: 'demo_patient_carlos',
      createdAt: nowIso,
    },
    {
      slotId: buildSlotId(day2, '11:00'),
      date: day2,
      time: '11:00',
      status: 'booked',
      appointmentId: 'apt_demo_003',
      ownerId: 'demo_patient_elena',
      createdAt: nowIso,
    },
    {
      slotId: buildSlotId(day3, '13:00'),
      date: day3,
      time: '13:00',
      status: 'blocked',
      appointmentId: '',
      ownerId: 'demo_admin_owner',
      createdAt: nowIso,
    },
  ];

  const payments: PaymentRecord[] = [
    {
      paymentId: 'pay_demo_001',
      appointmentId: 'apt_demo_001',
      patientId: 'demo_patient_sofia',
      patientName: 'Sofía Ramírez',
      amountMxn: 750,
      currency: 'MXN',
      method: 'card',
      cardLast4: '4242',
      receiptCode: 'NM-20261224-A1F4',
      status: 'paid',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      paymentId: 'pay_demo_002',
      appointmentId: 'apt_demo_002',
      patientId: 'demo_patient_carlos',
      patientName: 'Carlos Herrera',
      amountMxn: 1050,
      currency: 'MXN',
      method: 'card',
      cardLast4: '8819',
      receiptCode: 'NM-20261224-B92C',
      status: 'paid',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      paymentId: 'pay_demo_003',
      appointmentId: 'apt_demo_003',
      patientId: 'demo_patient_elena',
      patientName: 'Elena Morales',
      amountMxn: 1100,
      currency: 'MXN',
      method: 'card',
      cardLast4: '5512',
      receiptCode: 'NM-20261225-C41E',
      status: 'paid',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      paymentId: 'pay_demo_004',
      appointmentId: 'apt_demo_004',
      patientId: 'demo_patient_sofia',
      patientName: 'Sofía Ramírez',
      amountMxn: 950,
      currency: 'MXN',
      method: 'card',
      cardLast4: '4242',
      receiptCode: 'NM-20261215-99D0',
      status: 'paid',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const policyEvents: PolicyEvent[] = [
    {
      eventId: 'pol_demo_001',
      patientId: 'demo_patient_sofia',
      appointmentId: 'apt_demo_001',
      type: 'reschedule',
      weekKey: week1,
      reason: 'Cambio de horario solicitado por el paciente (1/3 incidencias esta semana).',
      createdAt: nowIso,
    },
    {
      eventId: 'pol_demo_002',
      patientId: 'demo_patient_carlos',
      appointmentId: 'apt_demo_002',
      type: 'reschedule',
      weekKey: week1,
      reason: 'Primer reagendamiento en la semana.',
      createdAt: nowIso,
    },
    {
      eventId: 'pol_demo_003',
      patientId: 'demo_patient_carlos',
      appointmentId: 'apt_demo_002',
      type: 'reschedule',
      weekKey: week1,
      reason: 'Segundo reagendamiento en la semana (advertencia de política automática).',
      createdAt: nowIso,
    },
  ];

  const notifications: NotificationLog[] = [
    {
      logId: 'not_demo_001',
      recipientUid: 'demo_patient_sofia',
      recipientEmail: 'sofia.ramirez@correo.mx',
      appointmentId: 'apt_demo_001',
      type: 'booking_confirmed',
      subject: 'Cita confirmada — Consulta de Seguimiento',
      bodyPreview: `Tu cita quedó confirmada para el ${day1} a las 10:00 h. Recibo NM-20261224-A1F4 ($750 MXN).`,
      deliveryStatus: 'queued_sandbox',
      createdAt: nowIso,
    },
    {
      logId: 'not_demo_002',
      recipientUid: 'demo_patient_carlos',
      recipientEmail: 'carlos.herrera@correo.mx',
      appointmentId: 'apt_demo_002',
      type: 'reminder_24h',
      subject: 'Recordatorio 24 h — Control Metabólico y Clínico',
      bodyPreview: `Te recordamos tu consulta mañana ${day1} a las 12:00 h en NutriMar. Llevas 2/3 incidencias semanales.`,
      deliveryStatus: 'queued_sandbox',
      createdAt: nowIso,
    },
    {
      logId: 'not_demo_003',
      recipientUid: 'demo_patient_elena',
      recipientEmail: 'elena.morales@correo.mx',
      appointmentId: 'apt_demo_003',
      type: 'payment_receipt',
      subject: 'Recibo de pago en línea NM-20261225-C41E',
      bodyPreview: 'Pago aprobado por $1,100 MXN con tarjeta terminación 5512 para Nutrición Deportiva.',
      deliveryStatus: 'queued_sandbox',
      createdAt: nowIso,
    },
  ];

  return {
    users,
    appointments,
    slots,
    payments,
    policyEvents,
    notifications,
    bulletins,
    clinicSettings,
  };
}
