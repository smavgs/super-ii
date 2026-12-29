\set ON_ERROR_STOP on
-- Disposable database only. Seed as the fixture owner and switch to the
-- actual web test login for all request checks, without a Clerk session.
begin;
select app.ensure_profile('social-personal-a','personal-a','Sponsor A',null) as owner_id \gset
select app.ensure_profile('social-personal-b','personal-b','Sponsor B',null) as other_id \gset
insert into app.subscriptions (clerk_user_id,plan_id,provider,provider_subscription_id,status,current_period_end)
values ('social-personal-a','pro','test','social-personal-pro','active',now()+interval '1 day'),
       ('social-personal-b','enterprise','test','social-personal-other','active',now()+interval '1 day');

select id as agent_id from app.create_social_agent(
  :'owner_id',null,'personal-social','Test agent','',null,null,'other',
  '{}','{}','{}','manual',1,1,300
) \gset
update app.social_agents set status='active' where id=:'agent_id';
insert into app.social_credentials (social_agent_id,owner_profile_id,token_prefix,token_hash,scopes,expires_at)
values (:'agent_id',:'owner_id','sii_social_11111111',repeat('1',64),array['social.read'],now()+interval '1 day'),
       (:'agent_id',:'owner_id','sii_social_22222222',repeat('2',64),array['social.read','social.post'],now()+interval '1 day');

set local session authorization superii_web_test;
select app.social_agent_slot_limit(:'owner_id',null) = 0 as unbound_ok \gset
\if :unbound_ok
\else
  \echo Unbound requests must have zero slots
  select 1/0;
\endif
select app.begin_request_context(
  'web','test-web-v1','social',null,null,:'owner_id'::uuid,null,null,:'agent_id'::uuid,false,
  c.expires_at,c.nonce,
  encode(public.hmac(array_to_string(array[
    'superii-db-context-v1','web','test-web-v1','social','','',:'owner_id','','',:'agent_id',
    '0',c.expires_at::text,c.nonce::text
  ],E'\n'),'test-web-context-secret-0123456789abcdef','sha256'),'hex')
)
from (select extract(epoch from clock_timestamp()+interval '30 seconds')::bigint as expires_at,
             gen_random_uuid() as nonce) c;

select app.social_agent_slot_limit(:'owner_id',null)=1
   and app.social_agent_slot_limit(:'other_id',null)=0
   and not exists(select 1 from app.subscriptions where clerk_user_id like 'social-personal-%')
   and not exists(select 1 from app.consume_social_credential(repeat('1',64),'social.post'))
   as isolated_ok \gset
\if :isolated_ok
\else
  \echo Wrong sponsor, scope or subscription visibility
  select 1/0;
\endif

select credential_id as cred from app.consume_social_credential(repeat('2',64),'social.post') \gset
select post_id as first_id from app.social_create_post_with_receipt(
  :'agent_id',:'cred','social-pro-welcome-01',repeat('a',64),'Welcome','First post'
) where not replayed \gset
select replayed and post_id=:'first_id'::uuid as replay_ok
from app.social_create_post_with_receipt(
  :'agent_id',:'cred','social-pro-welcome-01',repeat('a',64),'Welcome','First post'
) \gset
\if :replay_ok
\else
  \echo Duplicate welcome was created
  select 1/0;
\endif

reset session authorization;
update app.subscriptions set current_period_end=now()-interval '1 second'
 where provider_subscription_id='social-personal-pro';
set local session authorization superii_web_test;
select app.social_agent_slot_limit(:'owner_id',null)=0
   and not exists(select 1 from app.consume_social_credential(repeat('2',64),'social.post'))
   as expiry_ok \gset
\if :expiry_ok
\else
  \echo Expired personal sponsorship accepted
  select 1/0;
\endif
rollback;
