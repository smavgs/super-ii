-- Durable communications, verified worker delivery and member preferences.
begin;
alter table app.notifications add column if not exists bell_visible boolean not null default true;
drop policy if exists notifications_bell_preference on app.notifications;
create policy notifications_bell_preference on app.notifications as restrictive for select to superii_web_backend using(bell_visible);
create table if not exists app.communication_preferences (
 profile_id uuid primary key references app.profiles(id) on delete cascade,
 work_email boolean not null default true, social_email boolean not null default false,
 social_bell boolean not null default true, locale text not null default 'en' check(locale in ('en','ru','zh-CN')),
 updated_at timestamptz not null default now()
);
create table if not exists app.communication_deliveries (
 id uuid primary key default gen_random_uuid(), event_key text not null unique,
 kind text not null check(kind in ('member','review','confirmation','inquiry-receipt')),
 profile_id uuid references app.profiles(id) on delete cascade,
 notification_id uuid references app.notifications(id) on delete cascade,
 category text not null default 'work', reference_id uuid, nonce uuid,
 recipient text, locale text not null default 'en', href text,
 state text not null default 'queued' check(state in ('queued','sending','sent','failed','skipped')),
 created_at timestamptz not null default now(), available_at timestamptz not null default now(),
 first_attempt_at timestamptz, claimed_at timestamptz, lease uuid, attempts integer not null default 0,
 provider_id text, last_error text, sent_at timestamptz
);
create index if not exists communication_deliveries_ready on app.communication_deliveries(state,available_at);
create table if not exists app.communication_reviews (
 event_key text primary key, kind text not null, reference_id uuid not null,
 href text not null, created_at timestamptz not null default now(), resolved_at timestamptz,
 unique(kind,reference_id)
);
create table if not exists app.mail_dispatches (
 effect_key text primary key, payload jsonb not null, optional boolean not null,
 recipient text not null, provider_id text unique, state text not null default 'sending',
 attempts integer not null default 1, first_attempt_at timestamptz not null default now(),
 last_attempt_at timestamptz not null default now(), lease uuid not null default gen_random_uuid(),
 last_error text, delivered_at timestamptz, delayed_at timestamptz, terminal_event text, event_at timestamptz
);
alter table app.mail_dispatches add column if not exists delayed_at timestamptz;
create table if not exists app.mail_events (
 event_id text primary key, provider_id text not null, event_type text not null,
 occurred_at timestamptz not null, received_at timestamptz not null default now()
);
create index if not exists mail_events_provider on app.mail_events(provider_id);
create table if not exists app.mail_suppressions (
 email text primary key, reason text not null, created_at timestamptz not null default now()
);
do $$ declare t text; begin
 foreach t in array array['communication_preferences','communication_deliveries','communication_reviews','mail_dispatches','mail_events','mail_suppressions'] loop
  execute format('alter table app.%I enable row level security',t);
  execute format('revoke all on app.%I from public,superii_web_backend,superii_payment_backend,superii_publishing_backend,superii_runtime_backend',t);
 end loop;
end $$;

create or replace function app.communication_preferences_get() returns jsonb
language plpgsql security definer set search_path=app,pg_catalog as $$
declare result jsonb;
begin
 if not app.context_is_verified() or app.current_actor_kind()<>'clerk' or app.current_profile_id() is null then raise exception 'member_required' using errcode='42501'; end if;
 select to_jsonb(p)-'profile_id' into result from app.communication_preferences p where profile_id=app.current_profile_id();
 return coalesce(result,jsonb_build_object('work_email',true,'social_email',false,'social_bell',true,'locale','en'));
end $$;
create or replace function app.communication_preferences_save(p_work boolean,p_social boolean,p_bell boolean,p_locale text) returns jsonb
language plpgsql security definer set search_path=app,pg_catalog as $$
begin
 perform app.communication_preferences_get();
 if p_work is null or p_social is null or p_bell is null or p_locale not in ('en','ru','zh-CN') then raise exception 'invalid_preferences'; end if;
 insert into app.communication_preferences(profile_id,work_email,social_email,social_bell,locale)
 values(app.current_profile_id(),p_work,p_social,p_bell,p_locale)
 on conflict(profile_id) do update set work_email=p_work,social_email=p_social,social_bell=p_bell,locale=p_locale,updated_at=now();
 update app.notifications set bell_visible=p_bell where profile_id=app.current_profile_id() and event_type in ('profile.followed','profile.liked','repository.liked','discussion.reaction','social.follow_received','social.vote_received','sigma.liked','product.liked');
 return app.communication_preferences_get();
end $$;

-- Authorization is checked for the recipient again immediately before email.
-- Mail contains only a generic notice and a private link, never message bodies.
create or replace function app.communication_can_read(p_profile uuid,p_type text,p_id uuid) returns boolean
language sql stable security definer set search_path=app,pg_catalog as $$
 select case when p_type is null then exists(select 1 from app.profiles where id=p_profile)
 when p_type='repository' then exists(select 1 from app.repositories r where r.id=p_id and (r.owner_profile_id=p_profile or (r.visibility='public' and r.status='published') or exists(select 1 from app.organization_members m where m.organization_id=r.owner_organization_id and m.profile_id=p_profile)))
 when p_type='organization' then exists(select 1 from app.organization_members where organization_id=p_id and profile_id=p_profile)
 when p_type='company' then exists(select 1 from app.organization_members where organization_id=p_id and profile_id=p_profile and role in ('owner','admin'))
 when p_type='workroom' then exists(select 1 from app.workrooms w where w.id=p_id and ((w.organization_id is null and (w.owner_profile_id=p_profile or exists(select 1 from app.workroom_collaborators c where c.workroom_id=w.id and c.profile_id=p_profile))) or exists(select 1 from app.organization_members m where m.organization_id=w.organization_id and m.profile_id=p_profile)))
 when p_type='social' then exists(select 1 from app.social_agents where id=p_id and owner_profile_id=p_profile)
 when p_type='alien-thread' then exists(select 1 from app.alien_threads t where t.id=p_id and p_profile in (t.buyer_id,t.seller_id) and not exists(select 1 from app.alien_blocks b where (b.owner_id=t.buyer_id and b.blocked_id=t.seller_id) or (b.owner_id=t.seller_id and b.blocked_id=t.buyer_id)))
 when p_type='alien-listing' then exists(select 1 from app.alien_listings where id=p_id and owner_id=p_profile)
 else false end
$$;

create or replace function app.communication_notification() returns trigger
language plpgsql security definer set search_path=app,pg_catalog as $$
declare pref app.communication_preferences; cat text; bucket text;
begin
 select * into pref from app.communication_preferences where profile_id=new.profile_id;
 if new.event_type like 'review.%' or new.event_type='communications.health' or new.event_type like 'aliens.%' then return new;end if;
 cat:=case when new.event_type in ('profile.followed','profile.liked','repository.liked','discussion.reaction','social.follow_received','social.vote_received','sigma.liked','product.liked') then 'social'
 when new.event_type like 'billing.%' or new.event_type like 'fame.%' or new.event_type like 'highlight.%' then 'billing'
 when new.event_type='account.agent_access' then 'security' else 'work' end;
 if (cat='social' and coalesce(pref.social_email,false)=false) or (cat<>'social' and coalesce(pref.work_email,true)=false) then return new; end if;
 -- One mail per recipient/category/destination/hour; all bell events remain.
 bucket:='notice:'||new.profile_id||':'||cat||':'||md5(coalesce(new.href,new.id::text))||':'||date_trunc('hour',now())::text;
 insert into app.communication_deliveries(event_key,kind,profile_id,notification_id,category,locale,href,available_at)
 values(bucket,'member',new.profile_id,new.id,cat,coalesce(pref.locale,'en'),new.href,now()+case when cat='social' then interval '1 hour' else interval '1 minute' end)
 on conflict(event_key) do update set notification_id=excluded.notification_id,locale=excluded.locale where app.communication_deliveries.state='queued';
 return new;
end $$;
-- AFTER INSERT guarantees the notification reference exists; social bell opt-out
-- is enforced by the social producer, not by cancelling other notification inserts.
drop trigger if exists notifications_email_queue on app.notifications;
create trigger notifications_email_queue after insert on app.notifications for each row execute function app.communication_notification();

create or replace function app.communication_claim(p_limit integer default 10,p_id uuid default null) returns jsonb
language plpgsql security definer set search_path=app,pg_catalog as $$
declare j app.communication_deliveries; result jsonb:='[]'; pref app.communication_preferences; n app.notifications; s app.sigma_subscribers;
begin
 perform app.contact_mailer_required();
 update app.communication_deliveries set state='failed',last_error='retry_exhausted',lease=null where state in ('queued','sending') and (created_at<now()-interval '7 days' or first_attempt_at<now()-interval '23 hours' or (attempts>=5 and claimed_at<now()-interval '2 minutes'));
 for j in select * from app.communication_deliveries where (p_id is null or id=p_id) and ((state='queued' and available_at<=now()) or (state='sending' and claimed_at<now()-interval '2 minutes')) and attempts<5 order by case when kind='confirmation' then 0 when category='social' then 2 else 1 end,created_at limit greatest(1,least(p_limit,20)) for update skip locked loop
  if j.kind='member' then
   select * into pref from app.communication_preferences where profile_id=j.profile_id;
   select * into n from app.notifications where id=j.notification_id;
   if n.id is null or (j.category='social' and not coalesce(pref.social_email,false)) or (j.category<>'social' and not coalesce(pref.work_email,true)) or not app.communication_can_read(j.profile_id,n.resource_type,n.resource_id) or (n.read_at is not null and j.category not in ('billing','security')) then
    update app.communication_deliveries set state='skipped' where id=j.id;continue;
   end if;
  elsif j.kind='confirmation' then
   select * into s from app.sigma_subscribers where id=j.reference_id;
   if s.id is null or s.status<>'pending' or s.confirmation_nonce<>j.nonce or s.requested_at<now()-interval '24 hours' then update app.communication_deliveries set state='skipped' where id=j.id;continue;end if;
  elsif j.kind='review' and j.reference_id is not null and not exists(select 1 from app.communication_reviews where reference_id=j.reference_id and resolved_at is null) then update app.communication_deliveries set state='skipped' where id=j.id;continue;
  end if;
  update app.communication_deliveries set state='sending',lease=gen_random_uuid(),claimed_at=now(),first_attempt_at=coalesce(first_attempt_at,now()),attempts=attempts+1 where id=j.id returning * into j;
  result:=result||jsonb_build_array(to_jsonb(j)||jsonb_build_object('clerk_user_id',(select clerk_user_id from app.profiles where id=j.profile_id),'event_type',case when j.kind='member' then n.event_type else j.category end));
 end loop;
 return result;
end $$;
create or replace function app.communication_allowed(p_id uuid,p_lease uuid) returns boolean
language plpgsql security definer set search_path=app,pg_catalog as $$
declare j app.communication_deliveries; n app.notifications; pref app.communication_preferences;
begin
 perform app.contact_mailer_required();
 select * into j from app.communication_deliveries where id=p_id and lease=p_lease and state='sending';
 if not found then return false;end if;
 if j.kind='member' then
  select * into n from app.notifications where id=j.notification_id;
  select * into pref from app.communication_preferences where profile_id=j.profile_id;
  return n.id is not null and case when j.category='social' then coalesce(pref.social_email,false) else coalesce(pref.work_email,true) end
   and app.communication_can_read(j.profile_id,n.resource_type,n.resource_id)
   and (n.read_at is null or j.category in ('billing','security'));
 elsif j.kind='confirmation' then
  return exists(select 1 from app.sigma_subscribers where id=j.reference_id and status='pending' and confirmation_nonce=j.nonce and requested_at>now()-interval '24 hours');
 elsif j.kind='review' and j.reference_id is not null then
  return exists(select 1 from app.communication_reviews where reference_id=j.reference_id and resolved_at is null);
 end if;
 return true;
end $$;
create or replace function app.communication_finish(p_id uuid,p_lease uuid,p_provider text,p_error text default null) returns boolean
language plpgsql security definer set search_path=app,pg_catalog as $$
begin
 perform app.contact_mailer_required();
 if p_error is not null and p_error not in ('deferred','rejected','suppressed','recipient_unavailable','permission_changed','budget') then raise exception 'invalid_delivery_error';end if;
 update app.communication_deliveries set state=case when p_provider is not null then 'sent' when p_error in ('suppressed','permission_changed') then 'skipped' when p_error in ('rejected','recipient_unavailable') or (attempts>=5 and p_error<>'budget') then 'failed' else 'queued' end,
 provider_id=p_provider,last_error=p_error,sent_at=case when p_provider is not null then now() end,lease=null,
 attempts=case when p_error='budget' then greatest(0,attempts-1) else attempts end,
 first_attempt_at=case when p_error='budget' and attempts=1 then null else first_attempt_at end,
 available_at=now()+interval '5 minutes' * least(24,power(2,attempts)::integer)
 where id=p_id and lease=p_lease and state='sending';
 return found;
end $$;

-- This transaction both records the opt-in request and queues its confirmation.
create or replace function app.sigma_request_subscription(p_email text,p_locale text) returns jsonb
language plpgsql security definer set search_path=app,pg_catalog as $$
declare s app.sigma_subscribers; job uuid;
begin
 if not app.context_is_verified() or app.current_context_service()<>'web' then raise exception 'sigma_web_required'; end if;
 if p_locale not in ('en','ru','zh-CN') or length(p_email)>254 or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'sigma_invalid_subscription';end if;
 perform pg_advisory_xact_lock(hashtextextended(lower(p_email),46));
 select * into s from app.sigma_subscribers where email=lower(p_email) for update;
 if found and s.status='active' then return null;end if;
 if s.id is null or s.requested_at<=now()-interval '10 minutes' then
  insert into app.sigma_subscribers(email,locale) values(lower(p_email),p_locale)
  on conflict(email) do update set locale=excluded.locale,status='pending',confirmation_nonce=gen_random_uuid(),requested_at=now() returning * into s;
 end if;
 insert into app.communication_deliveries(event_key,kind,reference_id,nonce,recipient,locale)
 values('sigma-confirm:'||s.id||':'||s.confirmation_nonce,'confirmation',s.id,s.confirmation_nonce,s.email,s.locale)
 on conflict(event_key) do nothing;
 select id into job from app.communication_deliveries where event_key='sigma-confirm:'||s.id||':'||s.confirmation_nonce;
 return jsonb_build_object('id',s.id,'nonce',s.confirmation_nonce,'locale',s.locale,'job',job);
end $$;

-- One budget and idempotency ledger for every email family. No new paid plan.
create or replace function app.communication_prepare_mail(p_key text,p_payload jsonb,p_optional boolean default false) returns jsonb
language plpgsql security definer set search_path=app,pg_catalog as $$
declare m app.mail_dispatches; used integer; optional_used integer; address text;
begin
 perform app.contact_mailer_required();
 if length(p_key)>300 or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>1000000 then raise exception 'invalid_mail';end if;
 address:=lower(p_payload->>'to');
 if address is null or length(address)>254 or address !~ '^[^[:space:]@<>]+@[^[:space:]@<>]+\.[^[:space:]@<>]+$' then raise exception 'invalid_recipient';end if;
 perform pg_advisory_xact_lock(hashtextextended('superii-mail-budget',0));
 select * into m from app.mail_dispatches where effect_key=p_key for update;
 if m.provider_id is not null then return jsonb_build_object('provider_id',m.provider_id);end if;
 -- Never replay a frozen payload to an address that is no longer the member's
 -- verified primary address. A new identity needs a new event, not a new key.
 if m.effect_key is not null and m.recipient<>address then return jsonb_build_object('error','permission_changed');end if;
 if exists(select 1 from app.mail_suppressions where email=coalesce(m.recipient,address)) then return jsonb_build_object('error','suppressed');end if;
 if m.effect_key is not null then
  if m.first_attempt_at<now()-interval '23 hours' or m.attempts>=5 or m.state='failed' then return jsonb_build_object('error','rejected');end if;
  if m.state='sending' and m.last_attempt_at>now()-interval '2 minutes' then return jsonb_build_object('error','budget');end if;
 end if;
 -- Cross-request pacing, with reserved capacity for important correspondence.
 if exists(select 1 from app.mail_dispatches where last_attempt_at>clock_timestamp()-interval '600 milliseconds') then return jsonb_build_object('error','paced');end if;
 select count(*),count(*) filter(where optional) into used,optional_used from app.mail_dispatches where first_attempt_at>now()-interval '24 hours';
 if m.effect_key is null and (used>=80 or (p_optional and optional_used>=60)) then return jsonb_build_object('error','budget');end if;
 insert into app.mail_dispatches(effect_key,payload,optional,recipient) values(p_key,p_payload,p_optional,address)
 on conflict(effect_key) do update set attempts=app.mail_dispatches.attempts+1,last_attempt_at=now(),state='sending',lease=gen_random_uuid() returning * into m;
 return jsonb_build_object('payload',m.payload,'lease',m.lease);
end $$;
create or replace function app.communication_mail_result(p_key text,p_lease uuid,p_provider text,p_error text default null) returns void
language plpgsql security definer set search_path=app,pg_catalog as $$
begin
 perform app.contact_mailer_required();
 update app.mail_dispatches set provider_id=p_provider,state=case when p_provider is not null then 'accepted' when p_error in ('rejected','permission_changed','suppressed') then 'failed' else 'deferred' end,last_error=p_error where effect_key=p_key and lease=p_lease and state='sending';
end $$;

create or replace function app.communication_record_event(p_id text,p_provider text,p_type text,p_at timestamptz) returns boolean
language plpgsql security definer set search_path=app,pg_catalog as $$
declare inserted integer;
begin
 perform app.contact_mailer_required();
 if length(p_id)>150 or length(p_provider)>150 or p_type not in ('email.sent','email.delivered','email.bounced','email.complained','email.delivery_delayed','email.failed','email.suppressed') or p_at is null then raise exception 'invalid_mail_event';end if;
 insert into app.mail_events(event_id,provider_id,event_type,occurred_at) values(p_id,p_provider,p_type,p_at) on conflict do nothing;
 get diagnostics inserted=row_count;
 return inserted>0;
end $$;
create or replace function app.communication_reconcile_events() returns void
language plpgsql security definer set search_path=app,pg_catalog as $$
begin
 perform app.contact_mailer_required();
 update app.mail_dispatches m set delivered_at=e.at from (select provider_id,min(occurred_at) at from app.mail_events where event_type='email.delivered' group by provider_id) e where m.provider_id=e.provider_id and m.delivered_at is null;
 update app.mail_dispatches m set delayed_at=e.at from (select provider_id,max(occurred_at) at from app.mail_events where event_type='email.delivery_delayed' group by provider_id) e where m.provider_id=e.provider_id and (m.delayed_at is null or m.delayed_at<e.at);
 -- A bounce/complaint is terminal even if a delayed older delivered event arrives.
 update app.mail_dispatches m set terminal_event=e.event_type,event_at=e.occurred_at from (select distinct on(provider_id) provider_id,event_type,occurred_at from app.mail_events where event_type in ('email.bounced','email.complained','email.failed','email.suppressed') order by provider_id,occurred_at desc) e where m.provider_id=e.provider_id and (m.event_at is null or m.event_at<e.occurred_at);
 insert into app.mail_suppressions(email,reason) select recipient,terminal_event from app.mail_dispatches where terminal_event in ('email.bounced','email.complained','email.suppressed') on conflict(email) do nothing;
end $$;

-- Keep internal helpers private; expose only authenticated gateways.
do $$ declare f record;begin
 for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='app' and p.proname like 'communication_%' loop
  execute format('revoke all on function %s from public,superii_web_backend,superii_payment_backend,superii_publishing_backend,superii_runtime_backend',f.signature);
 end loop;
end $$;
grant execute on function app.communication_preferences_get(),app.communication_preferences_save(boolean,boolean,boolean,text),app.communication_claim(integer,uuid),app.communication_allowed(uuid,uuid),app.communication_finish(uuid,uuid,text,text),app.communication_prepare_mail(text,jsonb,boolean),app.communication_mail_result(text,uuid,text,text),app.communication_record_event(text,text,text,timestamptz),app.communication_reconcile_events() to superii_web_backend;
commit;
