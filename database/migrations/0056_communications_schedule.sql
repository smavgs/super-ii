begin;
alter table app.sigma_editions add column if not exists approved_at timestamptz;
alter table app.sigma_editions add column if not exists approved_by uuid references app.profiles(id);
alter table app.sigma_editions add column if not exists scheduled_for timestamptz;
alter table app.sigma_editions add column if not exists cancelled_at timestamptz;
alter table app.sigma_deliveries add column if not exists attempts integer not null default 0;
alter table app.sigma_deliveries add column if not exists available_at timestamptz not null default now();
alter table app.sigma_deliveries add column if not exists lease uuid;
alter table app.alien_digests add column if not exists provider_id text;
alter table app.alien_digests add column if not exists last_error text;

create or replace function app.sigma_authorize_edition(p_id uuid,p_when timestamptz default null,p_cancel boolean default false) returns void
language plpgsql security definer set search_path=app,pg_catalog as $$
declare e app.sigma_editions;
begin
 if not app.sigma_is_editor() or not app.context_is_admin() then raise exception 'sigma_admin_required' using errcode='42501';end if;
 select * into e from app.sigma_editions where id=p_id for update;
 if e.id is null then raise exception 'sigma_edition_not_found';end if;
 if p_cancel then
  update app.sigma_editions set cancelled_at=now() where id=p_id;
  update app.sigma_deliveries set status='skipped' where edition_id=p_id and status='queued';
  return;
 end if;
 if e.cancelled_at is not null then raise exception 'sigma_edition_cancelled';end if;
 if p_when is not null and (p_when<now()-interval '1 minute' or p_when>now()+interval '60 days') then raise exception 'sigma_schedule_invalid';end if;
 if e.started_at is not null and p_when is not null then raise exception 'sigma_already_started';end if;
 update app.sigma_editions set approved_at=coalesce(approved_at,now()),approved_by=coalesce(approved_by,app.current_profile_id()),scheduled_for=case when e.started_at is null then coalesce(p_when,now()) else scheduled_for end where id=p_id;
end $$;

create or replace function app.communication_sigma_claim(p_edition uuid default null) returns jsonb
language plpgsql security definer set search_path=app,pg_catalog as $$
declare e app.sigma_editions; result jsonb;
begin
 perform app.contact_mailer_required();
 select * into e from app.sigma_editions x where (p_edition is null or x.id=p_edition) and approved_at is not null and cancelled_at is null and scheduled_for<=now()
 and (started_at is null or exists(select 1 from app.sigma_deliveries d where d.edition_id=x.id and d.status in ('queued','sending')))
 order by scheduled_for limit 1 for update skip locked;
 if e.id is null then return '[]';end if;
 if e.started_at is null then
  insert into app.sigma_deliveries(edition_id,subscriber_id,locale,token_version)
  select e.id,id,locale,token_version from app.sigma_subscribers where status='active' on conflict do nothing;
  update app.sigma_editions set started_at=now() where id=e.id;
 end if;
 update app.sigma_deliveries set status='failed' where edition_id=e.id and status in ('queued','sending') and (first_attempt_at<now()-interval '23 hours' or (attempts>=5 and claimed_at<now()-interval '2 minutes'));
 update app.sigma_deliveries d set status='skipped' where d.edition_id=e.id and d.status in ('queued','sending') and not exists(select 1 from app.sigma_subscribers s where s.id=d.subscriber_id and s.status='active' and s.token_version=d.token_version);
 with claim as (select id from app.sigma_deliveries where edition_id=e.id and ((status='queued' and available_at<=now()) or (status='sending' and claimed_at<now()-interval '2 minutes')) order by id limit 3 for update skip locked),
 updated as (update app.sigma_deliveries d set status='sending',claimed_at=now(),first_attempt_at=coalesce(first_attempt_at,now()),attempts=attempts+1,lease=gen_random_uuid() from claim where d.id=claim.id returning d.*)
 select coalesce(jsonb_agg(to_jsonb(u)||jsonb_build_object('email',s.email,'stories',e.stories,'created_at',e.created_at)),'[]') into result from updated u join app.sigma_subscribers s on s.id=u.subscriber_id;
 return result;
end $$;
create or replace function app.communication_sigma_allowed(p_id uuid,p_lease uuid) returns boolean
language plpgsql security definer set search_path=app,pg_catalog as $$
begin
 perform app.contact_mailer_required();
 return exists(select 1 from app.sigma_deliveries d join app.sigma_subscribers s on s.id=d.subscriber_id join app.sigma_editions e on e.id=d.edition_id where d.id=p_id and d.lease=p_lease and d.status='sending' and s.status='active' and s.token_version=d.token_version and e.cancelled_at is null);
end $$;
create or replace function app.communication_sigma_finish(p_id uuid,p_lease uuid,p_provider text,p_error text default null) returns void
language plpgsql security definer set search_path=app,pg_catalog as $$
begin
 perform app.contact_mailer_required();
 if p_error is not null and p_error not in ('deferred','rejected','suppressed','permission_changed','budget') then raise exception 'invalid_delivery_error';end if;
 update app.sigma_deliveries set status=case when p_provider is not null then 'sent' when p_error in ('suppressed','permission_changed') then 'skipped' when p_error='rejected' or (attempts>=5 and p_error<>'budget') then 'failed' else 'queued' end,
 provider_id=p_provider,lease=null,attempts=case when p_error='budget' then greatest(0,attempts-1) else attempts end,
 first_attempt_at=case when p_error='budget' and attempts=1 then null else first_attempt_at end,available_at=now()+interval '5 minutes'
 where id=p_id and lease=p_lease and status='sending';
end $$;
create or replace function app.sigma_editions_list() returns setof jsonb
language sql stable security definer set search_path=app,pg_catalog as $$
 select jsonb_build_object('id',e.id,'stories',e.stories,'created_at',e.created_at,'started_at',e.started_at,'approved_at',e.approved_at,'scheduled_for',e.scheduled_for,'cancelled_at',e.cancelled_at,
 'subscribers',(select count(*) from app.sigma_subscribers where status='active'),
 'sent',(select count(*) from app.sigma_deliveries where edition_id=e.id and status='sent'),
 'remaining',(select count(*) from app.sigma_deliveries where edition_id=e.id and status in ('queued','sending')),
 'failed',(select count(*) from app.sigma_deliveries where edition_id=e.id and status='failed'))
 from app.sigma_editions e where app.sigma_is_editor() order by e.created_at desc limit 20
$$;

create or replace function app.communication_issue_count() returns bigint
language sql stable security definer set search_path=app,pg_catalog as $$
 select
 (select count(*) from app.communication_deliveries where created_at>now()-interval '7 days' and (state='failed' or (state in ('queued','sending') and created_at<now()-interval '24 hours')))+
 (select count(*) from app.contact_deliveries where created_at>now()-interval '7 days' and (state='failed' or (state in ('queued','sending') and created_at<now()-interval '24 hours')))+
 (select count(*) from app.sigma_deliveries where first_attempt_at>now()-interval '7 days' and (status='failed' or (status in ('queued','sending') and first_attempt_at<now()-interval '12 hours')))+
 (select count(*) from app.alien_digests where claimed_at>now()-interval '7 days' and last_error in ('rejected','recipient_unavailable','deferred'))+
 (select count(*) from app.mail_dispatches where first_attempt_at>now()-interval '7 days' and (terminal_event is not null or (delayed_at<now()-interval '24 hours' and delivered_at is null)))
$$;
revoke all on function app.communication_issue_count() from public,superii_web_backend,superii_payment_backend,superii_publishing_backend,superii_runtime_backend;

create or replace function app.communication_dashboard() returns jsonb
language plpgsql security definer set search_path=app,pg_catalog as $$
begin
 if not app.context_is_verified() or not app.context_is_admin() or app.current_actor_kind()<>'clerk' then raise exception 'admin_required' using errcode='42501';end if;
 return jsonb_build_object(
  'reviews',coalesce((select jsonb_agg(x) from (select event_key,kind,reference_id,href,created_at from app.communication_reviews where resolved_at is null order by created_at limit 100) x),'[]'),
  'mail',coalesce((select jsonb_agg(x) from (select effect_key,state,attempts,first_attempt_at,provider_id,delivered_at,delayed_at,terminal_event,last_error from app.mail_dispatches order by first_attempt_at desc limit 100) x),'[]'),
  'queued',(select count(*) from app.communication_deliveries where state in ('queued','sending')),
  'failed',(select count(*) from app.communication_deliveries where state='failed'),
  'contact_failed',(select count(*) from app.contact_deliveries where state='failed'),
  'sigma_failed',(select count(*) from app.sigma_deliveries where status='failed'),
  'delivery_issues',app.communication_issue_count(),
  'pending_confirmations',(select count(*) from app.sigma_subscribers where status='pending'),
  'active_subscribers',(select count(*) from app.sigma_subscribers where status='active'),
  'last_provider_event',(select max(received_at) from app.mail_events),
  'budget_used',(select count(*) from app.mail_dispatches where first_attempt_at>now()-interval '24 hours'),
  'budget_limit',80);
end $$;

create or replace function app.communication_maintenance(p_clerk_ids text[]) returns void
language plpgsql security definer set search_path=app,pg_catalog as $$
declare s record; profile uuid; count_failed bigint;
begin
 perform app.contact_mailer_required();
 perform app.communication_reconcile_events();
 perform app.communication_admin_alerts(p_clerk_ids);
 -- A daily operational summary is itself bounded and is visible in the bell
 -- even if the provider is unavailable. Never include addresses or mail bodies.
 count_failed:=app.communication_issue_count();
 if count_failed>0 then
  for profile in select id from app.profiles where clerk_user_id=any(p_clerk_ids) loop
   perform app.enqueue_member_notification(profile,'mail-health:'||current_date,'communications.health','Email delivery needs attention','Open the private communications desk to inspect failed deliveries.','/workspace/communications',null,null,true);
  end loop;
  insert into app.communication_deliveries(event_key,kind,category,href) values('mail-health:'||current_date,'review','delivery-health','/workspace/communications') on conflict do nothing;
 else
  update app.notifications set needs_action=false where event_type='communications.health' and needs_action;
  update app.communication_deliveries set state='skipped' where category='delivery-health' and state='queued';
 end if;
 update app.notifications n set needs_action=false where n.needs_action and n.event_type in ('billing.expiring','billing.expired') and n.event_key like 'plan-term:%' and not exists(select 1 from app.subscriptions sub where sub.status='active' and sub.current_period_end<now()+interval '3 days' and n.event_key in ('plan-term:'||sub.id||':'||sub.current_period_end::text||':soon','plan-term:'||sub.id||':'||sub.current_period_end::text||':ended'));
 for s in select sub.id,sub.current_period_end,coalesce(p.id,m.profile_id) recipient from app.subscriptions sub left join app.profiles p on p.clerk_user_id=sub.clerk_user_id left join app.organization_members m on m.organization_id=sub.organization_id and m.role in ('owner','admin') where sub.status='active' and sub.current_period_end between now()-interval '1 day' and now()+interval '3 days' loop
  if s.current_period_end<=now() then update app.notifications set needs_action=false where event_key='plan-term:'||s.id||':'||s.current_period_end::text||':soon';end if;
  perform app.enqueue_member_notification(s.recipient,'plan-term:'||s.id||':'||s.current_period_end::text||case when s.current_period_end<=now() then ':ended' else ':soon' end,case when s.current_period_end<=now() then 'billing.expired' else 'billing.expiring' end,case when s.current_period_end<=now() then 'Your prepaid plan term has ended' else 'Your prepaid plan term ends soon' end,'Review your plan and its end date in Workspace.','/account#billing',null,null,true);
 end loop;
end $$;

-- Sending now uses approval, delivery leases and the shared provider ledger.
-- Retire the old browser-loop gateways so they cannot bypass those controls.
revoke all on function app.sigma_claim_deliveries(uuid),app.sigma_finish_delivery(uuid,text,boolean) from public,superii_web_backend,superii_payment_backend,superii_publishing_backend,superii_runtime_backend;

do $$ declare f record;begin
 for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='app' and p.proname in ('sigma_authorize_edition','communication_sigma_claim','communication_sigma_allowed','communication_sigma_finish','communication_dashboard','communication_maintenance') loop
  execute format('revoke all on function %s from public,superii_web_backend,superii_payment_backend,superii_publishing_backend,superii_runtime_backend',f.signature);
  execute format('grant execute on function %s to superii_web_backend',f.signature);
 end loop;
end $$;
create or replace function app.finish_contact_delivery(p_id uuid,p_lease uuid,p_provider_id text,p_error text default null)
returns boolean language plpgsql security definer set search_path=app,pg_catalog as $$
begin
 perform app.contact_mailer_required();
 if p_provider_id is not null and p_provider_id !~ '^[a-zA-Z0-9-]{8,100}$' then raise exception 'invalid_delivery_id'; end if;
 if p_error is not null and p_error not in ('provider_rejected','delivery_deferred','delivery_budget') then raise exception 'invalid_delivery_error'; end if;
 update app.contact_deliveries set state=case when p_provider_id is not null then 'sent'
   when p_error='provider_rejected' or (attempts>=5 and p_error<>'delivery_budget') then 'failed' else 'queued' end,
   attempts=case when p_error='delivery_budget' then greatest(0,attempts-1) else attempts end,
   first_attempt_at=case when p_error='delivery_budget' and attempts=1 then null else first_attempt_at end,
   provider_id=p_provider_id,last_error=p_error,sent_at=case when p_provider_id is not null then now() end,
   available_at=now()+make_interval(mins=>least(120,5*power(2,attempts-1)::integer)),lease=null
 where id=p_id and lease=p_lease and state='sending';
 return found;
end $$;

-- Account for recent pre-upgrade contact sends without resending anything.
insert into app.mail_dispatches(effect_key,payload,optional,recipient,provider_id,state,first_attempt_at,last_attempt_at)
select 'contact/'||id,payload,false,lower(payload->>'to'),provider_id,'accepted',first_attempt_at,first_attempt_at from app.contact_deliveries where state='sent' and payload is not null and provider_id is not null on conflict do nothing;
commit;
