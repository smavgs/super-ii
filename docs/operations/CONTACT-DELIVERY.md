# Contact submissions and email delivery

The nine contact topics (including Founding Circle and Founding Team) use the same contact form and API. Layout is unchanged. Migration 0053 saves the message, optional lead interest and two mail jobs in one transaction. It does not subscribe anyone to Sigma or replay historical messages.

The browser retains one UUID for unchanged retries. A changed payload gets a new UUID; reusing an existing UUID with different contents is rejected. The legacy six-argument database function remains available to governed enterprise quotes.

## Production routing

- Team notifications: `hello@superii.site` (Namecheap Private Email; active mailbox verified December 5, 2026).
- Confirmation sender: `Super ii <hello@news.superii.site>` using the already verified Resend sending domain.
- Visitor replies: `hello@superii.site`.
- Replies to team notifications: the submitted visitor email. This address is not independently verified.
- No private company inquiry or member message is copied to the company contact inbox.

Bindings: existing `RESEND_API_KEY` plus `CONTACT_EMAIL_FROM`, `CONTACT_EMAIL_TO`, `CONTACT_EMAIL_REPLY_TO` in Wrangler. No new subscription or email-domain change is required.

The shared email frame uses the existing Sii image and yellow/navy colors. Contact receipts contain only the topic and reference, never unverified visitor text or links. Team messages HTML-escape submitted content. Sigma and Aliens List retain their existing opt-in/unsubscribe behavior. Clerk still delivers account security emails; its custom template save is a paid feature and was not enabled on the free plan.

## Delivery and operations

Contact POST returns success after storage commits. Cloudflare `waitUntil` attempts both deliveries; existing hourly maintenance retries due jobs (and picks up enterprise quote notifications). Jobs are leased with signed server-only `contact-mailer` context. Public, member and other database roles cannot read the queue or call delivery operations. There is no public queue endpoint.

Each job freezes its provider payload and idempotency key before sending. Retries stop after five attempts or 23 hours from the first attempt, before Resend's 24-hour deduplication window expires. A stale worker cannot acknowledge another worker's lease. Jobs never attempted expire after seven days. Contact delivery reserves at most 80 new emails per rolling 24 hours, leaving capacity for other email traffic; this is a contact-specific limit, not a provider-wide quota. Existing network/email limits remain and each email address may submit at most five new messages per day. Retry keys do not consume another submission slot.

Provider acceptance sets `sent` and stores the provider ID. This means accepted by Resend, not necessarily received in an inbox. Check Resend delivery events/bounces to establish delivery. Rejected or exhausted jobs remain `failed` for operator review; do not blindly re-send them. Inspect the provider record first, particularly for ambiguous outcomes outside the idempotency window.

Owner-only operational query (do not expose contact contents in public logs):

```sql
select kind,state,count(*),min(created_at) as oldest
from app.contact_deliveries group by kind,state;
select id,submission_id,kind,state,attempts,provider_id,last_error
from app.contact_deliveries where state='failed' order by created_at desc limit 50;
```

Worker logs emit only event type, job ID and a fixed error category; never message text, email address or provider response body. Missing configuration leaves queued jobs intact and emits `contact_delivery_not_configured`. Monitor these logs and the failed/old queued counts. Existing contact rows have no automatic backfill: handle any historical inquiries separately, with explicit authorization.

## Release and recovery

Apply only `database/migrations/0053_contact_delivery.sql` with the migration-owner credential. Do not run the entire historical migration set against production for this fix. Deploy the tested Worker immediately afterward. The migration is additive apart from expanding the two topic checks and replacing compatible functions; retain the outbox and saved messages when rolling back code. If disabling delivery is necessary, remove the contact mail configuration rather than deleting jobs or contacts.

Verification: `npm run db:check`, `npm run db:test` (real restricted PostgreSQL roles, all nine topics, atomic rollback, retry conflicts, legacy quote compatibility, private worker denial, mail timeouts, escaping, leases and daily budget; no external email). Run the normal type, content, runtime and build gates. A labelled live test must use owner-controlled addresses, never recreate a real visitor's message.
