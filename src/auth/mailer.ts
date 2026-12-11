import nodemailer, { type Transporter } from 'nodemailer';
import { config } from '../config.js';

let transporter: Transporter | undefined;

function getTransporter(): Transporter | undefined {
  if (!config.SMTP_HOST) return undefined;
  transporter ??= nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_SECURE,
    auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASS ?? '' } : undefined,
  });
  return transporter;
}

export interface MailLinkInput {
  to: string;
  url: string;
  purpose: 'login' | 'invite' | 'password_reset';
}

async function sendAuthLink({ to, url, purpose }: MailLinkInput): Promise<void> {
  const subject = purpose === 'invite' ? 'You have been invited to Sunseve' : 'Your Sunseve sign-in link';
  const text = `${subject}\n\nSign in: ${url}\n\nThis link expires soon and can be used once. If you did not request it, ignore this email.`;

  const transport = getTransporter();
  if (!transport) {
    // Dev fallback only: no SMTP configured. The link is logged server-side for
    // local development and must never be returned in an API response.
    console.info(`[mailer] (dev, no SMTP configured) to=${to} purpose=${purpose} url=${url}`);
    return;
  }
  await transport.sendMail({ from: config.SMTP_FROM, to, subject, text });
}

export function sendMagicLinkEmail(input: MailLinkInput): Promise<void> {
  return sendAuthLink(input);
}

export function sendInviteEmail(input: MailLinkInput): Promise<void> {
  return sendAuthLink({ ...input, purpose: 'invite' });
}
