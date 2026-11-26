import { auth } from '../firebase';
import type { Organization, WhatsAppReminder } from '../types';
import { updateWhatsAppReminderStatus } from './firestoreService';

export interface WhatsAppApiStatus {
  configured: boolean;
  mode: 'cloud_api' | 'webhook' | 'none';
}

export interface WhatsAppDispatchResult {
  ok: boolean;
  configured: boolean;
  provider?: string;
  messageId?: string;
  error?: string;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Usuário não autenticado.');
  }
  const token = await currentUser.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

export async function fetchWhatsAppApiStatus(): Promise<WhatsAppApiStatus> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/whatsapp/status', { headers });
    if (!res.ok) {
      return { configured: false, mode: 'none' };
    }
    const data = (await res.json()) as Partial<WhatsAppApiStatus>;
    return {
      configured: Boolean(data.configured),
      mode: data.mode || 'none',
    };
  } catch {
    return { configured: false, mode: 'none' };
  }
}

export async function dispatchWhatsAppReminder(
  org: Organization,
  reminder: WhatsAppReminder,
): Promise<WhatsAppDispatchResult> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/whatsapp/send', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        phone: reminder.recipientPhone,
        message: reminder.message,
        horseName: reminder.horseName,
        procedureType: reminder.procedureType,
        title: reminder.title,
        dueDateMillis: reminder.dueDateMillis,
      }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      configured?: boolean;
      provider?: string;
      messageId?: string;
      error?: string;
    };

    if (!res.ok || !data.ok) {
      const errMsg = data.error || `Falha ao enviar lembrete (HTTP ${res.status}).`;
      await updateWhatsAppReminderStatus(org, reminder.id, {
        status: 'ERRO',
        lastError: errMsg,
      });
      return {
        ok: false,
        configured: Boolean(data.configured),
        error: errMsg,
      };
    }

    await updateWhatsAppReminderStatus(org, reminder.id, {
      status: 'ENVIADO',
      sentAtMillis: Date.now(),
      providerMessageId: data.messageId || '',
      lastError: '',
    });

    return {
      ok: true,
      configured: true,
      provider: data.provider,
      messageId: data.messageId,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Erro de comunicação ao enviar lembrete WhatsApp.';
    await updateWhatsAppReminderStatus(org, reminder.id, {
      status: 'ERRO',
      lastError: errMsg,
    });
    return {
      ok: false,
      configured: false,
      error: errMsg,
    };
  }
}

export function normalizeWhatsAppDigits(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }
  return digits;
}

export function buildWhatsAppWebUrl(phone: string, message: string): string {
  const digits = normalizeWhatsAppDigits(phone);
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
