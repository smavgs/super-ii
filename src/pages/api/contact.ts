import type { APIRoute } from 'astro';
import { runtimeValue, sqlClient } from '@/lib/db';
import { sameOrigin } from '@/lib/auth';
import { readBoundedJsonObject } from '@/lib/bounded-json';
import { contactTopics, deliverContactMail } from '@/lib/contact-email';
const allowedInterests = new Set(Object.keys(contactTopics));

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function json(body: Record<string, unknown>, status: number, extraHeaders: HeadersInit = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'cache-control': 'no-store',
      'content-type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  });
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' && value.trim().length <= max ? value.trim() : '';
}

async function digest(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export const POST: APIRoute = async ({ request, locals }) => {
  if (!sameOrigin(request)) return json({ message: 'Please send this form from Super ii.' }, 403);
  let payload: Record<string, unknown>;
  try {
    const body = await readBoundedJsonObject(request, 20_000);
    if (!body.ok) return json({ message: 'The request could not be read.' }, body.status);
    payload = body.value;
  } catch {
    return json({ message: 'The request could not be read.' }, 400);
  }

  // Honeypot: return success without storing bot submissions.
  if (typeof payload.website === 'string' && payload.website.trim()) return json({ ok: true }, 202);

  const name = text(payload.name, 100);
  const email = text(payload.email, 254).toLowerCase();
  const interest = text(payload.interest, 40);
  const message = text(payload.message, 4000);
  const requestId = payload.request_id ?? crypto.randomUUID();
  if (typeof requestId !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(requestId)) {
    return json({ message: 'Please reload the form and try again.' }, 422);
  }

  if (name.length < 2 || !emailPattern.test(email) || !allowedInterests.has(interest) || message.length < 10) {
    return json({ message: 'Please complete every field with a valid email and a little more detail.' }, 422);
  }

  const sql = sqlClient(locals);
  const salt = runtimeValue(locals, 'CONTACT_HASH_SALT');
  if (!sql || !salt) {
    return json({ message: 'The secure message service is not active yet. Please try again shortly.' }, 503, { 'retry-after': '300' });
  }

  const network = request.headers.get('cf-connecting-ip') || 'unknown';
  const networkHash = await digest(`${salt}:${network}`);
  const userAgent = text(request.headers.get('user-agent'), 500);

  try {
    const rows = await sql`
      select app.submit_contact_request(
        ${requestId}::uuid,
        ${name},
        ${email},
        ${interest},
        ${message},
        ${networkHash},
        ${userAgent},
        ${locals.locale ?? 'en'}
      ) as submission_id
    `;

    const id = rows[0]?.submission_id;
    if (typeof id !== 'string') throw new Error('contact_reference_missing');
    // The DB transaction has committed. Delivery errors must never turn this
    // into a failed save; the scheduled worker will pick up due jobs.
    const delivery = deliverContactMail(locals, id).catch(() => console.warn('contact_delivery_worker_deferred'));
    const context = (locals as App.Locals & { cfContext?: { waitUntil(promise: Promise<unknown>): void } }).cfContext;
    if (context) context.waitUntil(delivery);
    else await delivery;
    return json({ ok: true, id }, 201);
  } catch (error) {
    const detail = error instanceof Error ? error.message : '';
    if (detail.includes('rate_limited')) {
      return json({ message: 'Please wait a few minutes before sending another message.' }, 429, { 'retry-after': '300' });
    }
    if (detail.includes('contact_request_conflict')) return json({ message: 'This retry contains different details. Please reload the form before sending it.' }, 409);
    console.error('contact_submission_failed', { interest });
    return json({ message: 'We could not store your message. Please try again.' }, 500);
  }
};
