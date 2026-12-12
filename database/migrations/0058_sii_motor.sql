-- Sii Motor is an external signed runtime. This migration contains no engine code.
begin;
create table if not exists app.sii_motor_releases (
 id uuid primary key default gen_random_uuid(),
 version text not null check(version ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$'),
 artifact text not null check(artifact ~ '^[a-z0-9][a-z0-9._-]{0,150}\.tar\.gz$'),
 kind text not null check(kind in ('engine','model')),
 platform text not null check(platform in ('macos-arm64','linux-x64','windows-x64')),
 accelerators text[] not null default array['metal','cpu'],
 r2_key text not null unique check(r2_key ~ '^motor/releases/[a-zA-Z0-9._/-]+$' and r2_key not like '%..%'),
 sha256 text not null check(sha256 ~ '^[a-f0-9]{64}$'),
 signature_base64 text not null check(signature_base64 ~ '^[A-Za-z0-9+/]{86}==$'),
 size_bytes bigint not null check(size_bytes>0 and size_bytes<=4398046511104),
 supported_model_families text[] not null default '{}',
 model_id text check(model_id ~ '^[a-z0-9][a-z0-9.-]{0,95}$'),
 source_type text check(source_type in ('superii_repo','huggingface')), source_ref text, source_revision text,
 repository_id uuid references app.repositories(id), revision_id uuid references app.repository_revisions(id),
 visibility text not null default 'public' check(visibility in ('public','private')),
 min_motor_version text not null default '0.1.0', context_length integer check(context_length between 1 and 1048576),
 release_notes text not null default '',
 integrity_verified_at timestamptz, published_at timestamptz, is_latest boolean not null default false,
 unique(version,artifact),
 check(published_at is null or integrity_verified_at is not null),
 check(kind='engine' or (model_id is not null and source_type is not null and source_ref is not null and source_revision is not null and repository_id is not null and revision_id is not null))
);
create index if not exists sii_motor_release_models on app.sii_motor_releases(repository_id,revision_id) where published_at is not null;
create table if not exists app.sii_motor_conversions (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references app.profiles(id),
 organization_id uuid references app.organizations(id), agent_identity_id uuid references app.agent_identities(id),
 source_type text not null check(source_type in ('superii_repo','huggingface')),
 source_ref text not null check(length(source_ref)<=193), source_revision text not null,
 source_repository_id uuid references app.repositories(id),
 target_repo_id uuid references app.repositories(id), derived_repo_id uuid references app.repositories(id),
 visibility text not null check(visibility in ('public','private')),
 estimated_bytes bigint not null check(estimated_bytes>0),
 status text not null default 'dispatching' check(status in ('dispatching','queued','converting','ready','failed','unsupported')),
 idempotency_key text not null check(length(idempotency_key) between 16 and 200),
 request_sha256 text not null check(request_sha256 ~ '^[a-f0-9]{64}$'),
 error_code text, receipt_json jsonb, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 reservation_expires_at timestamptz not null default now()+interval '24 hours',
 unique(user_id,idempotency_key)
);
create index if not exists sii_motor_conversions_owner on app.sii_motor_conversions(user_id,created_at desc);
create table if not exists app.sii_motor_callbacks (
 event_id uuid primary key, job_id uuid not null references app.sii_motor_conversions(id),
 body_sha256 text not null check(body_sha256 ~ '^[a-f0-9]{64}$'), created_at timestamptz not null default now()
);
alter table app.sii_motor_releases enable row level security;
alter table app.sii_motor_conversions enable row level security;
alter table app.sii_motor_callbacks enable row level security;
revoke all on app.sii_motor_releases,app.sii_motor_conversions,app.sii_motor_callbacks from public,superii_web_backend,superii_payment_backend,superii_runtime_backend,superii_publishing_backend;
drop policy if exists superii_web_tenant_select on app.sii_motor_releases;
drop policy if exists superii_web_tenant_select on app.sii_motor_conversions;
drop policy if exists superii_web_tenant_select on app.sii_motor_callbacks;
drop policy if exists sii_motor_callbacks_web_deny on app.sii_motor_callbacks;
create policy sii_motor_callbacks_web_deny on app.sii_motor_callbacks for select to superii_web_backend using (false);
grant select on app.sii_motor_releases,app.sii_motor_conversions to superii_web_backend;
drop policy if exists sii_motor_releases_read on app.sii_motor_releases;
create policy sii_motor_releases_read on app.sii_motor_releases for select to superii_web_backend using (
 app.context_is_verified() and published_at is not null and integrity_verified_at is not null and
 (kind='engine' or exists(select 1 from app.repositories r join app.repository_revisions v on v.repository_id=r.id
   where r.id=sii_motor_releases.repository_id and v.id=sii_motor_releases.revision_id and r.status='published' and v.status='published'
     and ((sii_motor_releases.visibility='public' and r.visibility='public') or app.can_access_repository(r.id,false))))
);
drop policy if exists sii_motor_conversions_read on app.sii_motor_conversions;
create policy sii_motor_conversions_read on app.sii_motor_conversions for select to superii_web_backend using (
 app.context_is_verified() and app.current_profile_id() is not null and
 (user_id=app.current_profile_id() or (organization_id is not null and app.can_access_organization(organization_id,true)))
 and (app.current_actor_kind()<>'agent' or exists(select 1 from app.agent_identities a where a.id=app.current_agent_identity_id() and a.organization_id=sii_motor_conversions.organization_id))
);

-- Reuse the existing plan/subscription records, and count reservations atomically.
-- Custom Enterprise allowances are configured by the existing contract operator;
-- until represented, use the existing conservative Team ceiling, not infinity.
create or replace function app.sii_motor_allowance(p_profile uuid,p_organization uuid) returns jsonb
language plpgsql stable security definer set search_path=app,pg_catalog as $$
declare profile uuid:=p_profile; rank integer; seats integer:=1; used bigint; reserved bigint; lim bigint;
begin
 if p_organization is not null then
  rank:=app.organization_robot_plan_rank(profile,p_organization);
  select coalesce(max(o.seat_count),1) into seats from app.subscriptions s
  join app.payment_orders o on o.provider_payment_id=s.provider_subscription_id
  where s.organization_id=p_organization and s.status in ('active','trialing')
    and (s.current_period_end is null or s.current_period_end>now()) and o.status='finished';
  select coalesce(sum(total_size_bytes),0) into used from app.repositories where owner_organization_id=p_organization;
 else
  rank:=app.profile_robot_plan_rank(profile);
  used:=app.profile_hosted_storage_used_bytes(profile);
 end if;
 lim:=(case rank when 1 then 25 when 2 then 50 when 3 then 50 else 5 end)::bigint*1073741824;
 if p_organization is not null and rank>=2 then lim:=lim*seats;end if;
 select coalesce(sum(estimated_bytes),0) into reserved from app.sii_motor_conversions
 where status in ('dispatching','queued','converting') and reservation_expires_at>now()
 and ((p_organization is null and organization_id is null and user_id=profile) or organization_id=p_organization);
 return jsonb_build_object('plan',case rank when 1 then 'pro' when 2 then 'team' when 3 then 'enterprise' else 'free' end,
 'usedBytes',used,'reservedBytes',reserved,'limitBytes',lim,'privateAllowed',rank>0,'seats',seats,'pricingUrl','/pricing');
end $$;

-- This internal calculation is never directly callable by backend roles.
revoke all on function app.sii_motor_allowance(uuid,uuid) from public;
create or replace function app.sii_motor_storage(p_organization uuid default null) returns jsonb
language plpgsql stable security definer set search_path=app,pg_catalog as $$
begin
 if not app.context_is_verified() or app.current_context_service()<>'web' or app.current_profile_id() is null
    or app.current_actor_kind() not in ('clerk','agent') then raise exception 'motor_auth_required' using errcode='42501';end if;
 if p_organization is not null and not app.can_access_organization(p_organization,true) then raise exception 'motor_owner_required' using errcode='42501';end if;
 return app.sii_motor_allowance(app.current_profile_id(),p_organization);
end $$;

create or replace function app.sii_motor_reserve(
 p_type text,p_ref text,p_revision text,p_source_repo uuid,p_organization uuid,
 p_visibility text,p_bytes bigint,p_key text,p_sha text
) returns jsonb language plpgsql security definer set search_path=app,pg_catalog as $$
declare profile uuid:=app.current_profile_id(); job app.sii_motor_conversions; allowance jsonb; source app.repositories;
begin
 allowance:=app.sii_motor_storage(p_organization);
 perform pg_advisory_xact_lock(hashtextextended(coalesce(p_organization,profile)::text,58));
 select * into job from app.sii_motor_conversions where user_id=profile and idempotency_key=p_key;
 if found then
  if job.organization_id is distinct from p_organization or (app.current_actor_kind()='agent' and job.agent_identity_id is distinct from app.current_agent_identity_id()) then raise exception 'motor_owner_required' using errcode='42501';end if;
  if job.request_sha256<>p_sha then raise exception 'motor_idempotency_conflict' using errcode='22023';end if;
  return to_jsonb(job)||jsonb_build_object('replayed',true);
 end if;
 if p_type not in ('superii_repo','huggingface') or p_ref !~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}/[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$'
 or length(p_revision) not between 1 and 128 or p_visibility not in ('public','private') or p_bytes<=0 or p_bytes>4398046511104 then
  raise exception 'motor_invalid_request' using errcode='22023';end if;
 if p_type='superii_repo' then
  select * into source from app.repositories where id=p_source_repo;
  if not found or source.kind<>'model' or source.owner_handle||'/'||source.slug<>p_ref or not app.can_access_repository(source.id,true)
   or source.owner_organization_id is distinct from p_organization
   or not exists(select 1 from app.repository_revisions where repository_id=source.id and id::text=p_revision and status='published') then
    raise exception 'motor_owner_required' using errcode='42501';end if;
 elsif p_source_repo is not null then raise exception 'motor_invalid_request' using errcode='22023';end if;
 if app.current_actor_kind()='agent' and (p_organization is null or not exists(select 1 from app.agent_identities where id=app.current_agent_identity_id() and organization_id=p_organization)) then
  raise exception 'motor_owner_required' using errcode='42501';end if;
 -- A stale reservation cannot accept a late ready callback without revalidation.
 update app.sii_motor_conversions set status='failed',error_code='reservation_expired',updated_at=now()
 where status in ('dispatching','queued','converting') and reservation_expires_at<=now()
 and ((p_organization is null and organization_id is null and user_id=profile) or organization_id=p_organization);
 allowance:=app.sii_motor_storage(p_organization);
 if p_visibility='private' and not (allowance->>'privateAllowed')::boolean then raise exception 'motor_private_plan_required' using errcode='42501';end if;
 if (allowance->>'usedBytes')::bigint+(allowance->>'reservedBytes')::bigint+p_bytes>(allowance->>'limitBytes')::bigint then
  raise exception 'motor_storage_limit' using errcode='53100';end if;
 if (select count(*) from app.sii_motor_conversions where user_id=profile and created_at>now()-interval '1 day')>=20 then
  raise exception 'motor_rate_limit' using errcode='54000';end if;
 insert into app.sii_motor_conversions(user_id,organization_id,agent_identity_id,source_type,source_ref,source_revision,source_repository_id,visibility,estimated_bytes,idempotency_key,request_sha256)
 values(profile,p_organization,app.current_agent_identity_id(),p_type,p_ref,p_revision,p_source_repo,p_visibility,p_bytes,p_key,p_sha) returning * into job;
 return to_jsonb(job)||jsonb_build_object('replayed',false);
end $$;

create or replace function app.sii_motor_dispatched(p_id uuid,p_accepted boolean) returns jsonb
language plpgsql security definer set search_path=app,pg_catalog as $$
declare job app.sii_motor_conversions;
begin
 perform app.sii_motor_storage();
 update app.sii_motor_conversions set status=case when p_accepted then 'queued' else 'failed' end,
 error_code=case when p_accepted then null else 'converter_unavailable' end,updated_at=now()
 where id=p_id and user_id=app.current_profile_id() and (app.current_actor_kind()<>'agent' or agent_identity_id=app.current_agent_identity_id()) and status='dispatching' returning * into job;
 if not found then select * into job from app.sii_motor_conversions where id=p_id and user_id=app.current_profile_id() and (app.current_actor_kind()<>'agent' or agent_identity_id=app.current_agent_identity_id());end if;
 return to_jsonb(job);
end $$;

-- The callback can only attach an independently published, signed model release.
-- It cannot publish a repository or promote an unreviewed artifact itself.
create or replace function app.sii_motor_callback(p_event uuid,p_sha text,p_job uuid,p_status text,p_release uuid,p_error text) returns jsonb
language plpgsql security definer set search_path=app,pg_catalog as $$
declare job app.sii_motor_conversions; rel app.sii_motor_releases; derived app.repositories; old app.sii_motor_callbacks; allowance jsonb;
begin
 if not app.context_is_verified() or app.current_context_service()<>'publishing' or app.current_actor_kind()<>'publishing-oidc' then
  raise exception 'motor_publisher_required' using errcode='42501';end if;
 if p_status not in ('converting','ready','failed','unsupported') or (p_error is not null and p_error not in ('unsupported_model','conversion_failed','quality_gate_failed','storage_limit','source_unavailable')) then
  raise exception 'motor_invalid_callback' using errcode='22023';end if;
 select * into job from app.sii_motor_conversions where id=p_job for update;
 if not found then raise exception 'motor_job_not_active';end if;
 select * into old from app.sii_motor_callbacks where event_id=p_event;
 if found then
  if old.body_sha256<>p_sha or old.job_id<>p_job then raise exception 'motor_callback_conflict';end if;
  return jsonb_build_object('accepted',true,'replayed',true);
 end if;
 if job.status not in ('dispatching','queued','converting') or job.reservation_expires_at<=now() then raise exception 'motor_job_not_active';end if;
 if p_status='ready' then
  select * into rel from app.sii_motor_releases where id=p_release and kind='model' and published_at is not null and integrity_verified_at is not null;
  select * into derived from app.repositories where id=rel.repository_id and kind='model' and status='published';
  if rel.id is null or derived.id is null or rel.source_type is distinct from job.source_type or rel.source_ref is distinct from job.source_ref or rel.source_revision is distinct from job.source_revision
   or rel.visibility<>job.visibility or derived.visibility::text<>job.visibility or rel.size_bytes>job.estimated_bytes
   or derived.latest_revision_id is distinct from rel.revision_id
   or derived.owner_organization_id is distinct from job.organization_id
   or (job.organization_id is null and derived.owner_profile_id<>job.user_id)
   or not exists(select 1 from app.repository_revisions where id=rel.revision_id and repository_id=derived.id and status='published') then
    raise exception 'motor_unverified_result';end if;
  perform pg_advisory_xact_lock(hashtextextended(coalesce(job.organization_id,job.user_id)::text,58));
  allowance:=app.sii_motor_allowance(job.user_id,job.organization_id);
  -- Published derived files already contribute to usedBytes. Exclude this job's
  -- reservation to avoid double-counting, but retain concurrent reservations.
  if (job.visibility='private' and not (allowance->>'privateAllowed')::boolean)
    or (allowance->>'usedBytes')::bigint+(allowance->>'reservedBytes')::bigint-job.estimated_bytes>(allowance->>'limitBytes')::bigint then
   raise exception 'motor_storage_limit';end if;
  if job.source_repository_id is not null and not exists(select 1 from app.repository_relationships where source_repository_id=derived.id and target_repository_id=job.source_repository_id and relationship_type='converted-from') then
   insert into app.repository_relationships(source_repository_id,target_repository_id,relationship_type,evidence_url,created_by)
   values(derived.id,job.source_repository_id,'converted-from','https://superii.site/models/'||derived.owner_handle||'/'||derived.slug,'sii-motor-converter');
  end if;
 end if;
 update app.sii_motor_conversions set status=p_status,derived_repo_id=case when p_status='ready' then derived.id else null end,
 error_code=p_error,receipt_json=case when p_status='ready' then jsonb_build_object('releaseId',rel.id,'repositoryId',derived.id,'revisionId',rel.revision_id,'sha256',rel.sha256) else null end,updated_at=now() where id=p_job;
 insert into app.sii_motor_callbacks(event_id,job_id,body_sha256) values(p_event,p_job,p_sha);
 return jsonb_build_object('accepted',true,'replayed',false);
end $$;
create or replace function app.sii_motor_receipt_release(p_release uuid) returns jsonb
language plpgsql stable security definer set search_path=app,pg_catalog as $$
begin
 if not app.context_is_verified() or app.current_context_service()<>'publishing' or app.current_actor_kind()<>'publishing-oidc' then
  raise exception 'motor_publisher_required' using errcode='42501';end if;
 return (select to_jsonb(r) from app.sii_motor_releases r where id=p_release and kind='model' and published_at is not null and integrity_verified_at is not null);
end $$;
revoke all on function app.sii_motor_receipt_release(uuid) from public;
grant execute on function app.sii_motor_receipt_release(uuid) to superii_publishing_backend;
revoke all on function app.sii_motor_storage(uuid),app.sii_motor_reserve(text,text,text,uuid,uuid,text,bigint,text,text),app.sii_motor_dispatched(uuid,boolean),app.sii_motor_callback(uuid,text,uuid,text,uuid,text) from public;
grant execute on function app.sii_motor_storage(uuid),app.sii_motor_reserve(text,text,text,uuid,uuid,text,bigint,text,text),app.sii_motor_dispatched(uuid,boolean) to superii_web_backend;
grant execute on function app.sii_motor_callback(uuid,text,uuid,text,uuid,text) to superii_publishing_backend;
commit;
