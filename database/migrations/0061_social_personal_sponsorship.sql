begin;

-- A Social request identifies its agent and owner, without a Clerk session.
-- Resolve only this active agent's personal entitlement. No client-supplied
-- identifiers, subscription rows or payment fields cross this boundary.
create or replace function app.current_social_personal_slots()
returns integer
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
  select coalesce(max(case
    when sub.plan_id = 'enterprise' then 10
    when sub.plan_id in ('pro', 'team') then 1
    else 0
  end), 0)::integer
  from app.social_agents agent
  join app.profiles owner on owner.id = agent.owner_profile_id
  join app.subscriptions sub on sub.clerk_user_id = owner.clerk_user_id
  where app.current_context_service() = 'web'
    and app.current_actor_kind() = 'social'
    and agent.id = app.current_social_agent_id()
    and agent.owner_profile_id = app.current_profile_id()
    and agent.status = 'active'
    and agent.sponsor_organization_id is null
    and sub.organization_id is null
    and sub.status = 'active'
    and (sub.current_period_end is null or sub.current_period_end > now())
$$;

revoke all on function app.current_social_personal_slots()
  from public, superii_payment_backend, superii_publishing_backend, superii_runtime_backend;
grant execute on function app.current_social_personal_slots() to superii_web_backend;

create or replace function app.social_agent_slot_limit(
  p_profile_id uuid,
  p_organization_id uuid default null
)
returns integer
language plpgsql
stable
security invoker
set search_path = app, pg_catalog
as $$
declare
  slot_limit integer := 0;
begin
  if p_profile_id is null then
    return 0;
  end if;

  if p_organization_id is null then
    if app.current_actor_kind() = 'social' then
      if p_profile_id is distinct from app.current_profile_id() then
        return 0;
      end if;
      return app.current_social_personal_slots();
    end if;

    select coalesce(max(case
      when subscription.plan_id = 'enterprise' then 10
      when subscription.plan_id in ('pro', 'team') then 1
      else 0
    end), 0)::integer
    into slot_limit
    from app.subscriptions subscription
    join app.profiles profile on profile.clerk_user_id = subscription.clerk_user_id
    where profile.id = p_profile_id
      and subscription.organization_id is null
      and subscription.status = 'active'
      and (subscription.current_period_end is null or subscription.current_period_end > now());
    return slot_limit;
  end if;

  if not exists (
    select 1 from app.organization_members member
    where member.organization_id = p_organization_id
      and member.profile_id = p_profile_id
      and member.role in ('owner', 'admin')
  ) then
    return 0;
  end if;

  select coalesce(max(case
    when subscription.plan_id = 'enterprise' then 25
    when subscription.plan_id = 'team' then 3
    when subscription.plan_id = 'pro' then 1
    else 0
  end), 0)::integer
  into slot_limit
  from app.subscriptions subscription
  join app.organizations organization on organization.id = p_organization_id
  where (
      subscription.organization_id = p_organization_id
      or (
        subscription.clerk_organization_id is not null
        and subscription.clerk_organization_id = organization.clerk_organization_id
      )
    )
    and subscription.status = 'active'
    and (subscription.current_period_end is null or subscription.current_period_end > now());
  return slot_limit;
end;
$$;

commit;
