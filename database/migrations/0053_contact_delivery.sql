-- Repair contact topics and persist submissions, lead interest and email jobs atomically.
-- Existing messages are not re-sent. Delivery data is never exposed to public callers.
begin;

alter table app.contact_submissions drop constraint if exists contact_submissions_interest_check;
alter table app.contact_submissions add constraint contact_submissions_interest_check
 check (interest in ('founding-circle','founding-team','creator','pro','team','enterprise','security','privacy','feedback'));
alter table app.waitlist drop constraint if exists waitlist_interest_check;
alter table app.waitlist add constraint waitlist_interest_check
 check (interest in ('founding-circle','founding-team','creator','pro','team','enterprise'));
create index if not exists contact_submissions_email_created_idx on app.contact_submissions(email,created_at desc);

create table if not exists app.contact_deliveries (
 id uuid primary key default gen_random_uuid(),
 submission_id uuid not null references app.contact_submissions(id) on delete cascade,
 kind text not null check (kind in ('team','receipt')),
 state text not null default 'queued' check (state in ('queued','sending','sent','failed')),
 attempts integer not null default 0 check (attempts between 0 and 5),
 available_at timestamptz not null default now(),
 created_at timestamptz not null default now(),
 first_attempt_at timestamptz,
 claimed_at timestamptz,
 lease uuid,
 payload jsonb check (payload is null or (jsonb_typeof(payload)='object' and octet_length(payload::text)<=60000)),
 provider_id text,
 last_error text,
 sent_at timestamptz,
 unique (submission_id,kind)
);
create index if not exists contact_deliveries_due_idx on app.contact_deliveries(available_at,created_at)
 where state in ('queued','sending');
create index if not exists contact_deliveries_attempt_idx on app.contact_deliveries(first_attempt_at);
alter table app.contact_deliveries enable row level security;
revoke all on app.contact_deliveries from public,superii_web_backend,superii_payment_backend,superii_publishing_backend,superii_runtime_backend;

create or replace function app.begin_request_context(
  p_service text,
  p_key_id text,
  p_actor_kind text,
  p_clerk_user_id text,
  p_clerk_organization_id text,
  p_profile_id uuid,
  p_organization_id uuid,
  p_agent_identity_id uuid,
  p_social_agent_id uuid,
  p_is_admin boolean,
  p_expires_at bigint,
  p_nonce uuid,
  p_signature text
)
returns void
language plpgsql
security definer
set search_path = app_private, app, pg_catalog, public
as $context$
declare
  secret_value text;
  expected_signature text;
  signed_payload text;
  context_expires_at timestamptz := to_timestamp(p_expires_at);
  required_role text;
begin
  required_role := case p_service
    when 'web' then 'superii_web_backend'
    when 'payment' then 'superii_payment_backend'
    when 'publishing' then 'superii_publishing_backend'
    else null
  end;
  if required_role is null
    or not pg_has_role(session_user, required_role, 'member') then
    raise exception 'database_context_service_forbidden' using errcode = '42501';
  end if;
  if p_key_id is null or p_nonce is null
    or p_signature !~ '^[a-f0-9]{64}$'
    or context_expires_at < clock_timestamp() - interval '5 seconds'
    or context_expires_at > clock_timestamp() + interval '60 seconds' then
    raise exception 'database_context_invalid' using errcode = '28000';
  end if;
  if strpos(coalesce(p_clerk_user_id, ''), E'\n') > 0
    or strpos(coalesce(p_clerk_organization_id, ''), E'\n') > 0 then
    raise exception 'database_context_invalid' using errcode = '28000';
  end if;

  if p_service = 'web' and p_actor_kind not in ('public','clerk','agent','scoped','social','contact-mailer') then
    raise exception 'database_context_actor_forbidden' using errcode = '42501';
  elsif p_service = 'payment' and p_actor_kind not in ('public','clerk','commerce','payment-webhook') then
    raise exception 'database_context_actor_forbidden' using errcode = '42501';
  elsif p_service = 'publishing' and p_actor_kind <> 'publishing-oidc' then
    raise exception 'database_context_actor_forbidden' using errcode = '42501';
  end if;
  if p_actor_kind in ('public','contact-mailer') and (
    p_clerk_user_id is not null or p_clerk_organization_id is not null
    or p_profile_id is not null or p_organization_id is not null
    or p_agent_identity_id is not null or p_social_agent_id is not null
    or p_is_admin
  ) then
    raise exception 'database_context_public_identity_forbidden' using errcode = '42501';
  elsif p_actor_kind = 'clerk' and nullif(btrim(p_clerk_user_id), '') is null then
    raise exception 'database_context_clerk_identity_required' using errcode = '42501';
  elsif p_actor_kind = 'agent' and (
    p_profile_id is null or p_organization_id is null or p_agent_identity_id is null
  ) then
    raise exception 'database_context_agent_identity_required' using errcode = '42501';
  elsif p_actor_kind = 'scoped' and p_profile_id is null then
    raise exception 'database_context_scoped_identity_required' using errcode = '42501';
  elsif p_actor_kind = 'social' and (p_profile_id is null or p_social_agent_id is null) then
    raise exception 'database_context_social_identity_required' using errcode = '42501';
  elsif p_actor_kind = 'commerce' and p_profile_id is null then
    raise exception 'database_context_commerce_identity_required' using errcode = '42501';
  end if;

  select context_secret.secret into secret_value
  from app_private.context_secrets as context_secret
  where context_secret.service = p_service and context_secret.key_id = p_key_id
    and context_secret.revoked_at is null
    and (context_secret.expires_at is null or context_secret.expires_at > clock_timestamp());
  if secret_value is null then
    raise exception 'database_context_key_unavailable' using errcode = '28000';
  end if;

  signed_payload := array_to_string(array[
    'superii-db-context-v1', p_service, p_key_id, p_actor_kind,
    coalesce(p_clerk_user_id, ''), coalesce(p_clerk_organization_id, ''),
    coalesce(p_profile_id::text, ''), coalesce(p_organization_id::text, ''),
    coalesce(p_agent_identity_id::text, ''), coalesce(p_social_agent_id::text, ''),
    case when p_is_admin then '1' else '0' end,
    p_expires_at::text, p_nonce::text
  ], E'\n');
  expected_signature := encode(public.hmac(signed_payload, secret_value, 'sha256'), 'hex');
  if expected_signature <> p_signature then
    raise exception 'database_context_signature_invalid' using errcode = '28000';
  end if;

  delete from app_private.request_contexts
  where expires_at < clock_timestamp()
     or (backend_pid = pg_backend_pid() and transaction_id <> pg_current_xact_id()::text);
  insert into app_private.request_contexts (
    backend_pid, transaction_id, service, key_id, actor_kind,
    clerk_user_id, clerk_organization_id, profile_id, organization_id,
    agent_identity_id, social_agent_id, is_admin, nonce, expires_at
  ) values (
    pg_backend_pid(), pg_current_xact_id()::text, p_service, p_key_id, p_actor_kind,
    p_clerk_user_id, p_clerk_organization_id, p_profile_id, p_organization_id,
    p_agent_identity_id, p_social_agent_id, p_is_admin, p_nonce, context_expires_at
  );
end
$context$;


-- The request UUID is a retry key, not a public lookup token. Reusing it for other
-- contents is rejected; no message data is returned. Locks also serialize limits.
create or replace function app.submit_contact_request(
 p_request_id uuid,p_name text,p_email text,p_interest text,p_message text,p_network_hash text,p_user_agent text
) returns uuid language plpgsql security definer set search_path=app,pg_catalog as $$
declare existing app.contact_submissions%rowtype; result_id uuid;
begin
 if p_request_id is null or p_email is null or length(p_email)>254
    or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
   raise exception 'invalid_contact' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('contact-id:'||p_request_id::text,0));
 select * into existing from app.contact_submissions where id=p_request_id;
 if found then
   if (existing.name,existing.email,existing.interest,existing.message)
      is distinct from (p_name,lower(p_email),p_interest,p_message) then
     raise exception 'contact_request_conflict' using errcode='22023';
   end if;
   return existing.id;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('contact-email:'||lower(p_email),0));
 perform pg_advisory_xact_lock(hashtextextended('contact-network:'||p_network_hash,0));
 if (select count(*) from app.contact_submissions where network_hash=p_network_hash and created_at>now()-interval '5 minutes')>=3
 or (select count(*) from app.contact_submissions where email=lower(p_email) and created_at>now()-interval '15 minutes')>=2
 or (select count(*) from app.contact_submissions where email=lower(p_email) and created_at>now()-interval '24 hours')>=5 then
   raise exception 'rate_limited' using errcode='P0001';
 end if;
 insert into app.contact_submissions(id,name,email,interest,message,network_hash,user_agent)
 values(p_request_id,p_name,lower(p_email),p_interest,p_message,p_network_hash,left(nullif(p_user_agent,''),500))
 returning id into result_id;
 if p_interest in ('founding-circle','founding-team','creator','pro','team','enterprise') then
   insert into app.waitlist(email,interest,source) values(lower(p_email),p_interest,'contact-form')
   on conflict(email,interest) do update set updated_at=now();
 end if;
 insert into app.contact_deliveries(submission_id,kind) values(result_id,'team'),(result_id,'receipt');
 return result_id;
end $$;
revoke all on function app.submit_contact_request(uuid,text,text,text,text,text,text) from public;
grant execute on function app.submit_contact_request(uuid,text,text,text,text,text,text) to superii_web_backend;

-- Preserve callers such as the governed enterprise quote gateway.
create or replace function app.submit_contact(p_name text,p_email text,p_interest text,p_message text,p_network_hash text,p_user_agent text)
returns uuid language sql security definer set search_path=app,pg_catalog as $$
 select app.submit_contact_request(gen_random_uuid(),p_name,p_email,p_interest,p_message,p_network_hash,p_user_agent)
$$;
revoke all on function app.submit_contact(text,text,text,text,text,text) from public;
grant execute on function app.submit_contact(text,text,text,text,text,text) to superii_web_backend;

create or replace function app.contact_mailer_required() returns void
language plpgsql security definer set search_path=app,pg_catalog as $$
begin
 if app.context_is_verified() is not true or app.current_context_service() is distinct from 'web'
    or app.current_actor_kind() is distinct from 'contact-mailer' then
   raise exception 'contact_mailer_forbidden' using errcode='42501';
 end if;
end $$;
revoke all on function app.contact_mailer_required() from public;

-- Reserve at most 80 new messages per rolling day, shared across requests and cron.
-- Retry only inside Resend's 24-hour idempotency window, with a one-hour margin.
create or replace function app.claim_contact_deliveries(p_submission uuid default null,p_limit integer default 2)
returns jsonb language plpgsql security definer set search_path=app,pg_catalog as $$
declare job app.contact_deliveries%rowtype; result jsonb:='[]'; used integer; claimed integer:=0;
begin
 perform app.contact_mailer_required();
 perform pg_advisory_xact_lock(hashtextextended('contact-delivery-budget',0));
 update app.contact_deliveries set state='failed',last_error='delivery_retry_exhausted',lease=null
 where state in ('queued','sending') and (first_attempt_at<now()-interval '23 hours'
 or created_at<now()-interval '7 days'
 or (attempts>=5 and (state='queued' or claimed_at<now()-interval '2 minutes')));
 select count(*) into used from app.contact_deliveries where first_attempt_at>now()-interval '24 hours';
 for job in select d.* from app.contact_deliveries d
   where (p_submission is null or d.submission_id=p_submission)
   and ((d.state='queued' and d.available_at<=now()) or (d.state='sending' and d.claimed_at<now()-interval '2 minutes'))
   and d.attempts<5 and (d.first_attempt_at is not null or used<80)
   order by d.created_at, d.kind desc limit greatest(1,least(coalesce(p_limit,2),10)) for update skip locked
 loop
   if job.first_attempt_at is null and used>=80 then continue; end if;
   update app.contact_deliveries set state='sending',attempts=attempts+1,claimed_at=now(),
     first_attempt_at=coalesce(first_attempt_at,now()),lease=gen_random_uuid()
     where id=job.id returning * into job;
   if job.attempts=1 then used:=used+1; end if;
   result:=result||jsonb_build_array((select jsonb_build_object('id',job.id,'lease',job.lease,'kind',job.kind,
     'submission_id',c.id,'name',c.name,'email',c.email,'interest',c.interest,'message',c.message,'created_at',c.created_at,'payload',job.payload)
     from app.contact_submissions c where c.id=job.submission_id));
   claimed:=claimed+1;
 end loop;
 return result;
end $$;

-- Freeze the exact provider payload before sending, even across deployments/retries.
create or replace function app.prepare_contact_delivery(p_id uuid,p_lease uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=app,pg_catalog as $$
declare result jsonb;
begin
 perform app.contact_mailer_required();
 update app.contact_deliveries set payload=coalesce(payload,p_payload)
 where id=p_id and lease=p_lease and state='sending' returning payload into result;
 if result is null then raise exception 'contact_delivery_lease_expired'; end if;
 return result;
end $$;

create or replace function app.finish_contact_delivery(p_id uuid,p_lease uuid,p_provider_id text,p_error text default null)
returns boolean language plpgsql security definer set search_path=app,pg_catalog as $$
begin
 perform app.contact_mailer_required();
 if p_provider_id is not null and p_provider_id !~ '^[a-zA-Z0-9-]{8,100}$' then raise exception 'invalid_delivery_id'; end if;
 if p_error is not null and p_error not in ('provider_rejected','delivery_deferred') then raise exception 'invalid_delivery_error'; end if;
 update app.contact_deliveries set state=case when p_provider_id is not null then 'sent'
   when p_error='provider_rejected' or attempts>=5 then 'failed' else 'queued' end,
   provider_id=p_provider_id,last_error=p_error,sent_at=case when p_provider_id is not null then now() end,
   available_at=now()+make_interval(mins=>least(120,5*power(2,attempts-1)::integer)),lease=null
 where id=p_id and lease=p_lease and state='sending';
 return found;
end $$;
revoke all on function app.claim_contact_deliveries(uuid,integer),app.prepare_contact_delivery(uuid,uuid,jsonb),app.finish_contact_delivery(uuid,uuid,text,text) from public;
grant execute on function app.claim_contact_deliveries(uuid,integer),app.prepare_contact_delivery(uuid,uuid,jsonb),app.finish_contact_delivery(uuid,uuid,text,text) to superii_web_backend;
commit;
