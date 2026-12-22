import 'server-only';
import * as webpush from 'web-push';

export interface PushSubscriptionRow {
  id?: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag?: string;
}

export type PushSendResult =
  | { ok: true }
  | { ok: false; expired: boolean; unconfigured?: boolean; error: string };

let configured = false;

function ensureVapid(): { ok: boolean; error?: string } {
  if (configured) return { ok: true };
  const publicKey = process.env.VAPID_PUBLIC_KEY || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || 'mailto:notifications@spaces.local';
  if (!publicKey || !privateKey) {
    return { ok: false, error: 'VAPID keys are not configured on the server.' };
  }
  webpush.setVapidDetails(subject, publicKey, privateKey);
  configured = true;
  return { ok: true };
}

export function isWebPushConfigured(): boolean {
  return Boolean((process.env.VAPID_PUBLIC_KEY || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY) && process.env.VAPID_PRIVATE_KEY);
}

const ALLOWED_PUSH_HOST_SUFFIXES = [
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  '.push.apple.com',
  '.notify.windows.com',
  '.push.services.mozilla.com',
];

export function isAllowedPushEndpoint(endpoint: string): boolean {
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_PUSH_HOST_SUFFIXES.some(suffix =>
      suffix.startsWith('.') ? host.endsWith(suffix) : host === suffix
    );
  } catch {
    return false;
  }
}

/**
 * Sends a single Web Push notification using VAPID credentials.
 * Never logs subscription credentials, private keys, or notification contents.
 */
export async function sendWebPush(
  sub: PushSubscriptionRow,
  payload: PushPayload
): Promise<PushSendResult> {
  const vapid = ensureVapid();
  if (!vapid.ok) {
    return { ok: false, expired: false, unconfigured: true, error: vapid.error ?? 'VAPID not configured.' };
  }
  if (!isAllowedPushEndpoint(sub.endpoint)) {
    return { ok: false, expired: true, error: 'Blocked disallowed push endpoint.' };
  }

  try {
    await webpush.sendNotification(
      {
        endpoint: sub.endpoint,
        keys: {
          p256dh: sub.p256dh,
          auth: sub.auth,
        },
      },
      JSON.stringify({
        title: payload.title,
        body: payload.body,
        url: payload.url,
        tag: payload.tag || `spaces-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      }),
      { TTL: 86400 }
    );
    return { ok: true };
  } catch (err: unknown) {
    const statusCode = (err as { statusCode?: number })?.statusCode;
    const expired = statusCode === 404 || statusCode === 410;
    return {
      ok: false,
      expired,
      error: expired ? 'Push subscription expired.' : 'Push delivery failed.',
    };
  }
}
