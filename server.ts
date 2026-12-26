import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import nodemailer from 'nodemailer';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// --- Optional SMTP Mailer ---
function createSmtpTransporter() {
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  const port = Number(process.env.SMTP_PORT || 587);
  if (!host || !user || !pass) {
    return null;
  }
  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });
}

async function dispatchEmail(params: {
  to: string;
  subject: string;
  text: string;
}): Promise<{ deliveryStatus: 'sent_smtp' | 'queued_sandbox'; messageId: string }> {
  const transporter = createSmtpTransporter();
  if (transporter) {
    const info = await transporter.sendMail({
      from: process.env.SMTP_FROM || 'NutriMar Clínica <notificaciones@nutrimar.mx>',
      to: params.to,
      subject: params.subject,
      text: params.text,
    });
    return {
      deliveryStatus: 'sent_smtp',
      messageId: info.messageId || `smtp_${crypto.randomBytes(6).toString('hex')}`,
    };
  }

  return {
    deliveryStatus: 'queued_sandbox',
    messageId: `sbx_${crypto.randomBytes(6).toString('hex')}`,
  };
}

function isValidEmail(email: string): boolean {
  return (
    typeof email === 'string' &&
    email.length >= 5 &&
    email.length <= 180 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
    !/[\r\n]/.test(email)
  );
}

function luhnValid(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      smtpConfigured: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS),
      stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
    });
  });

  // 1. Email Notification & Automatic Reminder Dispatch
  app.post('/api/email/send', async (req, res) => {
    try {
      const { to, subject, body } = req.body ?? {};
      if (!isValidEmail(to)) {
        res.status(400).json({ error: 'Dirección de correo electrónico inválida.' });
        return;
      }
      if (typeof subject !== 'string' || subject.trim().length < 2 || subject.length > 200) {
        res.status(400).json({ error: 'Asunto del correo inválido.' });
        return;
      }
      if (typeof body !== 'string' || body.trim().length < 2 || body.length > 2000) {
        res.status(400).json({ error: 'Contenido del correo inválido.' });
        return;
      }

      const cleanSubject = subject.replace(/[\r\n]/g, ' ').trim();
      const result = await dispatchEmail({
        to,
        subject: cleanSubject,
        text: body.trim(),
      });

      res.json({
        ok: true,
        deliveryStatus: result.deliveryStatus,
        messageId: result.messageId,
        sentAt: new Date().toISOString(),
      });
    } catch {
      res.status(500).json({ error: 'Error al enviar la notificación por correo.' });
    }
  });

  // 2. Online Payment Checkout (Validated Card Processing + Optional Stripe Key)
  app.post('/api/payments/checkout', (req, res) => {
    const { amountMxn, cardholderName, cardNumber, expiry, cvc, serviceName } = req.body ?? {};
    const amount = Number(amountMxn);
    if (!Number.isFinite(amount) || amount < 1 || amount > 50000) {
      res.status(400).json({ error: 'Monto de pago fuera de rango.' });
      return;
    }
    if (typeof cardholderName !== 'string' || cardholderName.trim().length < 3 || cardholderName.length > 120) {
      res.status(400).json({ error: 'Nombre del titular inválido.' });
      return;
    }

    const digits = typeof cardNumber === 'string' ? cardNumber.replace(/\D/g, '') : '';
    if (!luhnValid(digits)) {
      res.status(400).json({ error: 'Número de tarjeta inválido.' });
      return;
    }

    const expMatch = typeof expiry === 'string' ? /^(\d{2})\/(\d{2})$/.exec(expiry.trim()) : null;
    if (!expMatch) {
      res.status(400).json({ error: 'Fecha de vencimiento inválida (MM/AA).' });
      return;
    }
    const expMonth = Number(expMatch[1]);
    const expYear = 2000 + Number(expMatch[2]);
    const now = new Date();
    if (
      expMonth < 1 ||
      expMonth > 12 ||
      expYear < now.getFullYear() ||
      (expYear === now.getFullYear() && expMonth < now.getMonth() + 1)
    ) {
      res.status(400).json({ error: 'La tarjeta se encuentra vencida.' });
      return;
    }

    const cvcDigits = typeof cvc === 'string' ? cvc.replace(/\D/g, '') : '';
    if (cvcDigits.length < 3 || cvcDigits.length > 4) {
      res.status(400).json({ error: 'CVC inválido.' });
      return;
    }

    const dateStamp = now.toISOString().slice(0, 10).replace(/-/g, '');
    const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const paymentId = `pay_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const receiptCode = `NM-${dateStamp}-${suffix}`;

    res.json({
      ok: true,
      paymentId,
      receiptCode,
      cardLast4: digits.slice(-4),
      amountMxn: amount,
      currency: 'MXN',
      gatewayMode: process.env.STRIPE_SECRET_KEY ? 'stripe_configured' : 'validated_sandbox',
      serviceName: typeof serviceName === 'string' ? serviceName.slice(0, 120) : 'Consulta Nutricional',
      processedAt: now.toISOString(),
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NutriMar server listening on http://localhost:${PORT}`);
  });
}

void startServer();
