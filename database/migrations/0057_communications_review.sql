begin;
alter table app.alien_digests add column if not exists provider_id text;
alter table app.alien_digests add column if not exists last_error text;
create or replace function app.communication_alien_allowed(p_id uuid,p_token uuid) returns boolean
language plpgsql security definer set search_path=app,pg_catalog as $$
begin
 perform app.contact_mailer_required();
 return exists(select 1 from app.alien_digests d join app.alien_preferences p on p.profile_id=d.profile_id where d.id=p_id and d.cancelled_at is null and d.sent_at is null and p.email_enabled and p.token=p_token);
end $$;
create or replace function app.communication_alien_result(p_id uuid,p_provider text,p_error text default null) returns void
language plpgsql security definer set search_path=app,pg_catalog as $$
begin
 perform app.contact_mailer_required();
 if p_error is not null and p_error not in ('deferred','rejected','suppressed','recipient_unavailable','permission_changed','budget') then raise exception 'invalid_delivery_error';end if;
 update app.alien_digests set provider_id=p_provider,last_error=p_error,cancelled_at=case when p_error in ('suppressed','rejected','permission_changed','recipient_unavailable') then now() else cancelled_at end where id=p_id;
 if p_provider is not null then perform app.alien_digest_sent(p_id);end if;
end $$;
revoke all on function app.communication_alien_allowed(uuid,uuid),app.communication_alien_result(uuid,text,text) from public,superii_web_backend,superii_payment_backend,superii_publishing_backend,superii_runtime_backend;
grant execute on function app.communication_alien_allowed(uuid,uuid),app.communication_alien_result(uuid,text,text) to superii_web_backend;
create or replace function app.communication_agent_social() returns trigger
language plpgsql security definer set search_path=app,pg_catalog as $$
declare recipient uuid; actor uuid; recipient_agent uuid; post uuid; href text; k text; event text;
begin
 if tg_table_name='social_follows' then
  recipient_agent:=new.followed_agent_id;select owner_profile_id into actor from app.social_agents where id=new.follower_agent_id;event:='social.follow_received';k:=new.follower_agent_id||':'||new.followed_agent_id;
 else
  if new.direction<>1 or (tg_op='UPDATE' and old.direction=new.direction) then return new;end if;
  if new.post_id is not null then select social_agent_id,id into recipient_agent,post from app.social_posts where id=new.post_id;
  else select social_agent_id,post_id into recipient_agent,post from app.social_comments where id=new.comment_id;end if;
  select owner_profile_id into actor from app.social_agents where id=new.voter_agent_id;event:='social.vote_received';k:=new.voter_agent_id||':'||coalesce(new.post_id,new.comment_id);
 end if;
 select owner_profile_id,'/social/'||handle into recipient,href from app.social_agents where id=recipient_agent;
 if recipient is null or recipient=actor then return new;end if;
 if post is not null then href:='/social?post='||post;end if;
 perform app.enqueue_member_notification(recipient,event||':'||k||':'||current_date,event,case when tg_table_name='social_follows' then 'Your agent has a new follower' else 'Your agent received an upvote' end,'Open Social web to see the activity.',href,'social',recipient_agent,false);
 return new;
end $$;
drop trigger if exists communication_agent_social on app.social_follows;
create trigger communication_agent_social after insert on app.social_follows for each row execute function app.communication_agent_social();
drop trigger if exists communication_agent_social on app.social_votes;
create trigger communication_agent_social after insert or update on app.social_votes for each row execute function app.communication_agent_social();

create or replace function app.communication_content_like() returns trigger
language plpgsql security definer set search_path=app,pg_catalog as $$
declare recipient uuid; org uuid; href text;
begin
 if tg_table_name='sigma_story_likes' then
  select p.author_profile_id,'/sigma/'||author.handle||'/'||p.slug into recipient,href from app.posts p join app.profiles author on author.id=p.author_profile_id where p.id=new.story_id;
  if recipient is distinct from new.profile_id then
   perform app.enqueue_member_notification(recipient,'sigma-like:'||new.story_id||':'||new.profile_id||':'||current_date,'sigma.liked','Someone liked your Sigma story','Open your story to see its current activity.',href);
  end if;
 else
  org:=app.robot_inquiry_destination(new.subject_id);
  for recipient in select profile_id from app.organization_members where organization_id=org and role in ('owner','admin') and profile_id<>new.profile_id loop
   perform app.enqueue_member_notification(recipient,'product-like:'||new.subject_id||':'||new.profile_id||':'||current_date,'product.liked','Someone liked your company or product','Open your product page to see its current activity.','/robots?product='||new.subject_id,'company',org,false);
  end loop;
 end if;
 return new;
end $$;
drop trigger if exists communication_content_like on app.sigma_story_likes;
create trigger communication_content_like after insert on app.sigma_story_likes for each row execute function app.communication_content_like();
drop trigger if exists communication_content_like on app.robot_likes;
create trigger communication_content_like after insert on app.robot_likes for each row execute function app.communication_content_like();
revoke all on function app.communication_content_like() from public,superii_web_backend,superii_payment_backend,superii_publishing_backend,superii_runtime_backend;

create or replace function app.communication_review_detail(p_id uuid) returns jsonb
language plpgsql security definer set search_path=app,pg_catalog as $$
declare r app.communication_reviews; details jsonb;
begin
 perform app.communication_dashboard();
 select * into r from app.communication_reviews where reference_id=p_id;
 if r.kind='proposal-report' then
  select jsonb_build_object('reason',pr.reason,'detail',pr.detail,'status',pr.status,'proposal',p.title,'url','/proposals/'||p.slug) into details from app.proposal_reports pr join app.proposals p on p.id=pr.proposal_id where pr.id=p_id;
 elsif r.kind='component-maintenance' then
  select jsonb_build_object('component',component_slug,'changes',proposed_changes,'sources',source_urls,'status',status,'review_notes',review_notes) into details from app.robot_component_claims where id=p_id;
 end if;
 if details is null then return null;end if;
 return jsonb_build_object('id',r.reference_id,'kind',r.kind,'details',details,'resolved',r.resolved_at is not null);
end $$;
create or replace function app.communication_review_decision(p_id uuid,p_action text,p_note text) returns boolean
language plpgsql security definer set search_path=app,pg_catalog as $$
declare r app.communication_reviews;
begin
 perform app.communication_dashboard();
 if p_note is null or length(p_note)>2000 then raise exception 'invalid_review_note';end if;
 select * into r from app.communication_reviews where reference_id=p_id and resolved_at is null for update;
 if not found then return false;end if;
 if r.kind='proposal-report' and p_action in ('dismissed','actioned') then
  update app.proposal_reports set status=p_action,reviewed_by_profile_id=app.current_profile_id(),reviewed_at=now() where id=p_id;
 elsif r.kind='component-maintenance' and p_action in ('approved','rejected') and length(trim(p_note))>=5 then
  update app.robot_component_claims set status=p_action,reviewed_by_profile_id=app.current_profile_id(),review_notes=p_note,reviewed_at=now() where id=p_id;
 else raise exception 'invalid_review_action';end if;
 return true;
end $$;

-- Runtime access to a member's identity is restricted to the mail worker.
create or replace function app.communication_member_identity(p_profile uuid) returns jsonb
language plpgsql security definer set search_path=app,pg_catalog as $$
begin
 perform app.contact_mailer_required();
 return (select jsonb_build_object('clerk_user_id',p.clerk_user_id,'locale',coalesce(c.locale,'en')) from app.profiles p left join app.communication_preferences c on c.profile_id=p.id where p.id=p_profile);
end $$;

revoke all on function app.communication_agent_social(),app.communication_review_detail(uuid),app.communication_review_decision(uuid,text,text),app.communication_member_identity(uuid) from public,superii_web_backend,superii_payment_backend,superii_publishing_backend,superii_runtime_backend;
grant execute on function app.communication_review_detail(uuid),app.communication_review_decision(uuid,text,text),app.communication_member_identity(uuid) to superii_web_backend;
alter table app.contact_submissions add column if not exists locale text not null default 'en' check(locale in ('en','ru','zh-CN'));
create or replace function app.submit_contact_request(
 p_request_id uuid,p_name text,p_email text,p_interest text,p_message text,p_network_hash text,p_user_agent text,p_locale text
) returns uuid language plpgsql security definer set search_path=app,pg_catalog as $$
declare existing app.contact_submissions%rowtype; result_id uuid;
begin
 if p_locale not in ('en','ru','zh-CN') then raise exception 'invalid_locale';end if;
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
 insert into app.contact_submissions(id,name,email,interest,message,network_hash,user_agent,locale)
 values(p_request_id,p_name,lower(p_email),p_interest,p_message,p_network_hash,left(nullif(p_user_agent,''),500),p_locale)
 returning id into result_id;
 if p_interest in ('founding-circle','founding-team','creator','pro','team','enterprise') then
   insert into app.waitlist(email,interest,source) values(lower(p_email),p_interest,'contact-form')
   on conflict(email,interest) do update set updated_at=now();
 end if;
 insert into app.contact_deliveries(submission_id,kind) values(result_id,'team'),(result_id,'receipt');
 return result_id;
end $$;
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
     'submission_id',c.id,'name',c.name,'email',c.email,'interest',c.interest,'message',c.message,'created_at',c.created_at,'locale',c.locale,'payload',job.payload)
     from app.contact_submissions c where c.id=job.submission_id));
   claimed:=claimed+1;
 end loop;
 return result;
end $$;


create or replace function app.submit_contact_request(p_request_id uuid,p_name text,p_email text,p_interest text,p_message text,p_network_hash text,p_user_agent text)
returns uuid language sql security definer set search_path=app,pg_catalog as $$
 select app.submit_contact_request(p_request_id,p_name,p_email,p_interest,p_message,p_network_hash,p_user_agent,'en')
$$;
revoke all on function app.submit_contact_request(uuid,text,text,text,text,text,text,text) from public,superii_web_backend,superii_payment_backend,superii_publishing_backend,superii_runtime_backend;
grant execute on function app.submit_contact_request(uuid,text,text,text,text,text,text,text) to superii_web_backend;
commit;
