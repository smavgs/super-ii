import { contactMailSqlClient, runtimeValue } from './db';
import { brandedEmail, escapeEmailHtml as esc } from './email-brand';
import { sendSigmaMail, SigmaMailError } from './sigma-email';

export const contactTopics = {
  'founding-circle': ['Founding Circle', 'Thank you for your interest in the Super ii Founding Circle. Your message is with our team for review.'],
  'founding-team': ['Founding Team', 'Thank you for your interest in joining the Super ii founding team. We have received your message and will review what you shared.'],
  creator: ['Creator', 'Thank you for telling us about your work. Our team has received your creator inquiry.'],
  pro: ['Pro', 'We have received your question about Super ii Pro. Our team will review the details.'],
  team: ['Team', 'We have received your inquiry about using Super ii with your team.'],
  enterprise: ['Enterprise', 'We have received your enterprise inquiry. Our team will review your requirements before following up.'],
  security: ['Security', 'Thank you for reporting a security concern. Your report has been received for review. Please do not send passwords, tokens or private keys by email.'],
  privacy: ['Privacy', 'We have received your privacy request. If more information is needed to handle it securely, our team will contact you.'],
  feedback: ['Feedback', 'Thank you for helping improve Super ii. Your feedback has been received by our team.'],
} as const;

type Delivery = {
  id: string; lease: string; kind: 'team' | 'receipt'; submission_id: string;
  name: string; email: string; interest: keyof typeof contactTopics; message: string;
  created_at: string; payload: ProviderPayload | null;
};
type ProviderPayload = { from: string; to: string; replyTo: string; subject: string; html: string; text: string };
const address = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

export function contactMailConfig(locals: App.Locals) {
  const key = runtimeValue(locals, 'RESEND_API_KEY');
  const from = runtimeValue(locals, 'CONTACT_EMAIL_FROM');
  const to = runtimeValue(locals, 'CONTACT_EMAIL_TO');
  const replyTo = runtimeValue(locals, 'CONTACT_EMAIL_REPLY_TO');
  if (!key || !from || /[\r\n]/.test(from) || !to || !address.test(to) || !replyTo || !address.test(replyTo)) return null;
  return { key, from, to, replyTo };
}

export function contactEmail(job: Delivery, config: NonNullable<ReturnType<typeof contactMailConfig>>): ProviderPayload {
  const [topic, acknowledgement] = contactTopics[job.interest];
  const reference = job.submission_id;
  if (job.kind === 'receipt') {
    // Do not reflect arbitrary submitted text, names or links to an unverified
    // recipient. The receipt confirms storage, not membership or acceptance.
    const subject = `Super ii · ${topic} · Message received`;
    return {
      from: config.from, to: job.email, replyTo: config.replyTo, subject,
      text: `${acknowledgement}\n\nReference: ${reference}\nYou can reply to this email to add details. This receipt is not an acceptance or approval.\n\nIf you did not send this message, you can ignore this receipt. You have not been subscribed to a mailing list.\n\nSuper ii · https://superii.site`,
      html: brandedEmail(topic, `<h1 style="font-size:24px;margin-top:0">Message received</h1><p>${esc(acknowledgement)}</p><p style="font-size:13px">Reference: ${esc(reference)}</p><p>You can reply to this email to add details. This receipt is not an acceptance or approval.</p>`, 'If you did not send this message, you can ignore this receipt. You have not been subscribed to a mailing list.'),
    };
  }
  const subject = `Super ii · ${topic} · New message [${reference.slice(0, 8)}]`;
  return {
    from: config.from, to: config.to, replyTo: job.email, subject,
    text: `${topic}\nReference: ${reference}\nReceived: ${job.created_at}\nFrom: ${job.name} <${job.email}>\n\n${job.message}\n\nReply to this email to contact the sender. This is user-submitted content; the sender's email is not independently verified.`,
    html: brandedEmail('Team inbox', `<h1 style="font-size:24px;margin-top:0">${esc(topic)}</h1><p><strong>${esc(job.name)}</strong><br>${esc(job.email)}</p><p style="font-size:13px">Reference: ${esc(reference)}<br>Received: ${esc(job.created_at)}</p><div style="white-space:pre-wrap;padding:16px;background:#f5f3ed;border-left:4px solid #ffdf20">${esc(job.message)}</div><p>Reply to this email to contact the sender.</p>`, "This is user-submitted content. The sender's email is not independently verified."),
  };
}

export async function deliverContactMail(locals: App.Locals, submissionId: string | null = null, limit = 2) {
  const config = contactMailConfig(locals);
  const sql = contactMailSqlClient(locals);
  if (!config || !sql) { console.warn('contact_delivery_not_configured'); return; }
  const rows = await sql`select app.claim_contact_deliveries(${submissionId}::uuid,${limit}::integer) as jobs`;
  const jobs = (rows[0]?.jobs ?? []) as Delivery[];
  for (const job of jobs) {
    try {
      const prepared = await sql`select app.prepare_contact_delivery(${job.id}::uuid,${job.lease}::uuid,${JSON.stringify(job.payload ?? contactEmail(job, config))}::jsonb) as payload`;
      const payload = prepared[0].payload as ProviderPayload;
      const providerId = await sendSigmaMail({ key: config.key, from: payload.from }, { ...payload, key: `contact/${job.id}` }, fetch, 10_000);
      await sql`select app.finish_contact_delivery(${job.id}::uuid,${job.lease}::uuid,${providerId},null)`;
    } catch (error) {
      // Never log submission contents, recipient addresses, credentials or a
      // provider response body. Unknown outcomes retry with the same payload/key.
      const reason = error instanceof SigmaMailError && error.definitive ? 'provider_rejected' : 'delivery_deferred';
      console.warn('contact_delivery_deferred', { id: job.id, reason });
      await sql`select app.finish_contact_delivery(${job.id}::uuid,${job.lease}::uuid,null,${reason})`;
    }
  }
}
