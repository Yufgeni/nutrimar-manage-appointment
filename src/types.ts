export type UserRole = 'patient' | 'admin';
export type AppointmentStatus =
  | 'scheduled'
  | 'completed'
  | 'cancelled'
  | 'no_show'
  | 'auto_cancelled';
export type PaymentStatus = 'paid' | 'pending' | 'refunded';
export type PolicyEventType = 'reschedule' | 'no_show' | 'auto_cancellation';
export type NotificationType =
  | 'booking_confirmed'
  | 'rescheduled'
  | 'reminder_24h'
  | 'reminder_2h'
  | 'auto_cancelled'
  | 'payment_receipt';
export type EmailDeliveryStatus = 'sent_smtp' | 'queued_sandbox' | 'scheduled';

export type ConsultationServiceId = 'eval_inicial' | 'seguimiento' | 'deportiva' | 'metabolico';

export interface ConsultationService {
  id: ConsultationServiceId;
  name: string;
  durationMinutes: number;
  priceMxn: number;
  summary: string;
  includes: string[];
}

export interface ClinicSettings {
  settingsId: 'main';
  clinicName: string;
  nutritionistName: string;
  credentials: string;
  contactEmail: string;
  contactPhone: string;
  location: string;
  hoursLabel: string;
  servicePrices: Record<ConsultationServiceId, number>;
  updatedAt: string;
}

export interface BulletinPost {
  bulletinId: string;
  title: string;
  content: string;
  imageUrl: string;
  publishDate: string; // YYYY-MM-DD
  authorName: string;
  published: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UserProfile {
  uid: string;
  fullName: string;
  email: string;
  phone: string;
  role: UserRole;
  weeklyStrikeCount: number;
  strikeWeekKey: string;
  policyBlockedWeek: string;
  clinicalGoal: string;
  allergies: string;
  currentWeightKg: number;
  createdAt: string;
  updatedAt: string;
}

export interface SlotLock {
  slotId: string; // YYYY-MM-DD_HH-mm
  date: string;   // YYYY-MM-DD
  time: string;   // HH:mm
  status: 'booked' | 'blocked';
  appointmentId: string;
  ownerId: string;
  createdAt: string;
}

export interface Appointment {
  appointmentId: string;
  patientId: string;
  patientName: string;
  patientEmail: string;
  serviceId: string;
  serviceName: string;
  date: string;
  time: string;
  slotId: string;
  durationMinutes: number;
  priceMxn: number;
  status: AppointmentStatus;
  paymentStatus: PaymentStatus;
  paymentId: string;
  notes: string;
  rescheduleCount: number;
  weekKey: string;
  reminder24hSent: boolean;
  reminder2hSent: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentRecord {
  paymentId: string;
  appointmentId: string;
  patientId: string;
  patientName: string;
  amountMxn: number;
  currency: 'MXN';
  method: 'card' | 'transfer';
  cardLast4: string;
  receiptCode: string;
  status: 'paid' | 'refunded';
  createdAt: string;
  updatedAt: string;
}

export interface PolicyEvent {
  eventId: string;
  patientId: string;
  appointmentId: string;
  type: PolicyEventType;
  weekKey: string;
  reason: string;
  createdAt: string;
}

export interface NotificationLog {
  logId: string;
  recipientUid: string;
  recipientEmail: string;
  appointmentId: string;
  type: NotificationType;
  subject: string;
  bodyPreview: string;
  deliveryStatus: EmailDeliveryStatus;
  createdAt: string;
}

export interface PaymentCardInput {
  cardholderName: string;
  cardNumber: string;
  expiry: string; // MM/YY
  cvc: string;
}

export type AppRoute = 'book' | 'bulletin' | 'appointments' | 'payments' | 'profile' | 'admin';
