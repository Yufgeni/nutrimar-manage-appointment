import type { EmailDeliveryStatus, PaymentCardInput } from '../types';

export interface CheckoutPaymentResponse {
  ok: boolean;
  paymentId: string;
  receiptCode: string;
  cardLast4: string;
  amountMxn: number;
  currency: 'MXN';
  gatewayMode: 'stripe_configured' | 'validated_sandbox';
  processedAt: string;
}

export interface SendEmailResponse {
  ok: boolean;
  deliveryStatus: EmailDeliveryStatus;
  messageId: string;
  sentAt: string;
}

async function postJson<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await response.json()) as T & { error?: string };
  if (!response.ok) {
    throw new Error(data.error || 'Error al comunicarse con el servidor.');
  }
  return data;
}

export function sendClinicEmail(params: {
  to: string;
  subject: string;
  body: string;
}): Promise<SendEmailResponse> {
  return postJson<SendEmailResponse>('/api/email/send', params);
}

export function processOnlinePayment(params: {
  amountMxn: number;
  serviceName: string;
  card: PaymentCardInput;
}): Promise<CheckoutPaymentResponse> {
  return postJson<CheckoutPaymentResponse>('/api/payments/checkout', {
    amountMxn: params.amountMxn,
    serviceName: params.serviceName,
    cardholderName: params.card.cardholderName,
    cardNumber: params.card.cardNumber,
    expiry: params.card.expiry,
    cvc: params.card.cvc,
  });
}
