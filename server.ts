import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface FirebaseAppletConfig {
  projectId?: string;
}

function loadFirebaseProjectId(): string {
  try {
    const raw = fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as FirebaseAppletConfig;
    return parsed.projectId || '';
  } catch {
    return '';
  }
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> = {};
let certsExpiresAtMillis = 0;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certsExpiresAtMillis && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }

  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Falha ao carregar chaves públicas do Firebase Auth (${res.status}).`);
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;

  cachedCerts = (await res.json()) as Record<string, string>;
  certsExpiresAtMillis = now + Math.max(60, maxAgeSec) * 1000;
  return cachedCerts;
}

interface VerifiedUser {
  uid: string;
  email?: string;
}

function base64UrlToBuffer(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=');
  return Buffer.from(padded, 'base64');
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedUser> {
  if (!FIREBASE_PROJECT_ID) {
    throw new Error('Firebase projectId não configurado no servidor.');
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Token JWT inválido.');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(base64UrlToBuffer(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(base64UrlToBuffer(payloadB64).toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Cabeçalho de assinatura inválido.');
  }

  const certs = await getGooglePublicCerts();
  const cert = certs[header.kid];
  if (!cert) {
    throw new Error('Chave de assinatura não reconhecida.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signatureValid = verifier.verify(cert, base64UrlToBuffer(signatureB64));
  if (!signatureValid) {
    throw new Error('Assinatura do token Firebase inválida.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Audiência do token inválida.');
  }
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error('Emissor do token inválido.');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Identificador de usuário ausente.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Sessão expirada. Faça login novamente.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Timestamp de emissão do token inválido.');
  }

  return { uid: payload.sub, email: payload.email };
}

interface AuthenticatedRequest extends Request {
  authUser?: VerifiedUser;
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ ok: false, error: 'Autenticação obrigatória.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  try {
    req.authUser = await verifyFirebaseIdToken(token);
    next();
  } catch (err) {
    res.status(401).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Token de autenticação inválido.',
    });
  }
}

function normalizeWhatsAppPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) {
    return null;
  }
  // Assume Brazil (+55) when user enters 10 or 11 local DDD+number digits
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }
  return digits;
}

function isSafeHttpsWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.google.internal'
    ) {
      return false;
    }
    const ipVersion = net.isIP(host);
    if (ipVersion === 4) {
      const octets = host.split('.').map(Number);
      if (
        octets[0] === 10 ||
        octets[0] === 127 ||
        (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
        (octets[0] === 192 && octets[1] === 168) ||
        (octets[0] === 169 && octets[1] === 254)
      ) {
        return false;
      }
    }
    if (ipVersion === 6 && (host === '::1' || host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd'))) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function getWhatsAppConfigStatus(): { configured: boolean; mode: 'cloud_api' | 'webhook' | 'none' } {
  const token = (process.env.WHATSAPP_API_TOKEN || '').trim();
  const phoneId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const webhookUrl = (process.env.WHATSAPP_WEBHOOK_URL || '').trim();

  if (token && phoneId) {
    return { configured: true, mode: 'cloud_api' };
  }
  if (webhookUrl && isSafeHttpsWebhookUrl(webhookUrl)) {
    return { configured: true, mode: 'webhook' };
  }
  return { configured: false, mode: 'none' };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/whatsapp/status', requireFirebaseAuth, (_req: AuthenticatedRequest, res: Response) => {
    const status = getWhatsAppConfigStatus();
    res.json({ ok: true, ...status });
  });

  app.post('/api/whatsapp/send', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body || {}) as {
      phone?: unknown;
      message?: unknown;
      horseName?: unknown;
      procedureType?: unknown;
      title?: unknown;
      dueDateMillis?: unknown;
    };

    if (typeof body.phone !== 'string' || typeof body.message !== 'string') {
      res.status(400).json({ ok: false, error: 'Informe o telefone e a mensagem do lembrete.' });
      return;
    }

    const normalizedPhone = normalizeWhatsAppPhone(body.phone);
    if (!normalizedPhone) {
      res.status(400).json({
        ok: false,
        error: 'Número de WhatsApp inválido. Informe DDD + número (10 a 15 dígitos).',
      });
      return;
    }

    const cleanMessage = body.message.trim().slice(0, 1000);
    if (!cleanMessage) {
      res.status(400).json({ ok: false, error: 'A mensagem do lembrete não pode estar vazia.' });
      return;
    }

    const token = (process.env.WHATSAPP_API_TOKEN || '').trim();
    const phoneId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
    const webhookUrl = (process.env.WHATSAPP_WEBHOOK_URL || '').trim();
    const webhookSecret = (process.env.WHATSAPP_WEBHOOK_SECRET || '').trim();

    if (token && phoneId) {
      if (!/^[a-zA-Z0-9_-]{4,64}$/.test(phoneId)) {
        res.status(500).json({ ok: false, configured: false, error: 'WHATSAPP_PHONE_NUMBER_ID inválido.' });
        return;
      }

      try {
        const metaRes = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: normalizedPhone,
            type: 'text',
            text: {
              preview_url: false,
              body: cleanMessage,
            },
          }),
        });

        const metaData = (await metaRes.json().catch(() => ({}))) as {
          messages?: Array<{ id?: string }>;
          error?: { message?: string };
        };

        if (!metaRes.ok) {
          res.status(502).json({
            ok: false,
            configured: true,
            error: metaData.error?.message || `Erro da API do WhatsApp (${metaRes.status}).`,
          });
          return;
        }

        res.json({
          ok: true,
          configured: true,
          provider: 'whatsapp_cloud_api',
          messageId: metaData.messages?.[0]?.id || '',
        });
        return;
      } catch (err) {
        res.status(502).json({
          ok: false,
          configured: true,
          error: err instanceof Error ? err.message : 'Falha de rede ao enviar via WhatsApp Cloud API.',
        });
        return;
      }
    }

    if (webhookUrl && isSafeHttpsWebhookUrl(webhookUrl)) {
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (webhookSecret) {
          headers['X-Webhook-Secret'] = webhookSecret;
        }
        const hookRes = await fetch(webhookUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            phone: normalizedPhone,
            message: cleanMessage,
            horseName: typeof body.horseName === 'string' ? body.horseName.slice(0, 80) : '',
            procedureType: typeof body.procedureType === 'string' ? body.procedureType.slice(0, 30) : '',
            title: typeof body.title === 'string' ? body.title.slice(0, 120) : '',
            dueDateMillis: typeof body.dueDateMillis === 'number' ? body.dueDateMillis : undefined,
            requestedByUid: req.authUser?.uid || '',
          }),
        });

        if (!hookRes.ok) {
          res.status(502).json({
            ok: false,
            configured: true,
            error: `Gateway WhatsApp retornou HTTP ${hookRes.status}.`,
          });
          return;
        }

        const hookData = (await hookRes.json().catch(() => ({}))) as { messageId?: string; id?: string };
        res.json({
          ok: true,
          configured: true,
          provider: 'webhook',
          messageId: hookData.messageId || hookData.id || '',
        });
        return;
      } catch (err) {
        res.status(502).json({
          ok: false,
          configured: true,
          error: err instanceof Error ? err.message : 'Falha ao conectar ao gateway WhatsApp.',
        });
        return;
      }
    }

    res.status(503).json({
      ok: false,
      configured: false,
      error:
        'API do WhatsApp não configurada no servidor. Defina WHATSAPP_API_TOKEN e WHATSAPP_PHONE_NUMBER_ID (ou WHATSAPP_WEBHOOK_URL) nos Secrets para envio automático.',
    });
  });

  // PWA Service Worker & Manifest routes with correct headers
  app.get('/sw.js', (_req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Service-Worker-Allowed', '/');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    const swPath =
      process.env.NODE_ENV === 'production'
        ? path.resolve(__dirname, 'dist/sw.js')
        : path.resolve(__dirname, 'public/sw.js');
    res.sendFile(swPath);
  });

  app.get('/manifest.json', (_req, res) => {
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    const manifestPath =
      process.env.NODE_ENV === 'production'
        ? path.resolve(__dirname, 'dist/manifest.json')
        : path.resolve(__dirname, 'public/manifest.json');
    res.sendFile(manifestPath);
  });

  if (process.env.NODE_ENV !== 'production') {
    app.use(express.static(path.resolve(__dirname, 'public')));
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
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`EquiGestão Pro server listening on http://0.0.0.0:${port}`);
  });
}

void startServer();
