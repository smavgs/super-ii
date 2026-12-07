-- Complete event coverage without historical mail or notification backfill.
begin;
create or replace function app.notification_resource_visible(p_type text,p_id uuid)
returns boolean language sql stable security definer set search_path=app,pg_catalog as $$
 select case when p_type is null then true
 when p_type='platform' then app.context_is_admin()
 when p_type='repository' then app.can_access_repository(p_id,false)
 when p_type='organization' then app.can_access_organization(p_id,false)
 when p_type='company' then app.can_manage_company(p_id)
 when p_type='workroom' then app.can_access_workroom(p_id)
 when p_type='social' then exists(select 1 from app.social_agents where id=p_id and owner_profile_id=app.current_profile_id())
 when p_type='alien-listing' then exists(select 1 from app.alien_listings where id=p_id and owner_id=app.current_profile_id())
 when p_type='alien-thread' then exists(select 1 from app.alien_threads where id=p_id and app.current_profile_id() in (buyer_id,seller_id))
 else false end
$$;
create or replace function app.communication_notification_before() returns trigger
language plpgsql security definer set search_path=app,pg_catalog as $$
declare claim app.robot_claim_requests;
begin
 if new.event_type in ('profile.followed','profile.liked','repository.liked','discussion.reaction','social.follow_received','social.vote_received','sigma.liked','product.liked') and exists(select 1 from app.communication_preferences where profile_id=new.profile_id and not social_bell) then new.bell_visible:=false;end if;
 if new.event_type like 'review.%' or new.event_type='communications.health' then new.resource_type:='platform';end if;
 if new.event_type='company.access_request' or new.event_type like 'company.claim.%' then
  select * into claim from app.robot_claim_requests where id::text=split_part(new.event_key,':',2);
  if claim.reference_product_id is not null then new.href:='/workspace/robots/companies/'||claim.reference_company_id||'?product='||claim.reference_product_id;end if;
  if new.event_type like 'company.claim.%' then new.event_key:=new.event_key||':'||txid_current();end if;
 end if;
 return new;
end $$;
drop trigger if exists notifications_communication_before on app.notifications;
create trigger notifications_communication_before before insert on app.notifications for each row execute function app.communication_notification_before();

create or replace function app.communication_social_event() returns trigger
language plpgsql security definer set search_path=app,pg_catalog as $$
declare actor uuid; recipient uuid; href text; event text; title text; target uuid; repo app.repositories; discussion app.discussions; k text;
begin
 if tg_table_name='follows' then
  actor:=new.follower_profile_id;recipient:=new.followed_profile_id;event:='profile.followed';title:='You have a new follower';
 elsif tg_table_name='profile_likes' then
  actor:=new.liker_profile_id;recipient:=new.liked_profile_id;event:='profile.liked';title:='Someone liked your profile';
 elsif tg_table_name='likes' then
  actor:=new.profile_id;select * into repo from app.repositories where id=new.repository_id;recipient:=repo.owner_profile_id;event:='repository.liked';title:='Someone liked your work';target:=repo.id;
 elsif tg_table_name='reactions' then
  actor:=new.profile_id;
  if new.target_type='discussion' then select * into discussion from app.discussions where id=new.target_id;recipient:=discussion.author_profile_id;
  else select d.* into discussion from app.discussion_comments c join app.discussions d on d.id=c.discussion_id where c.id=new.target_id;select author_profile_id into recipient from app.discussion_comments where id=new.target_id;end if;
  select * into repo from app.repositories where id=discussion.repository_id;target:=repo.id;event:='discussion.reaction';title:='Someone reacted to your discussion';
 end if;
 if recipient=actor then return new;end if;
 if target is not null then href:='/'||case repo.kind::text when 'model' then 'models' when 'dataset' then 'datasets' else 'spaces' end||'/'||repo.owner_handle||'/'||repo.slug;
  if discussion.id is not null then href:=href||'?discussion='||discussion.id||'#discussion-'||discussion.id;end if;
 else select '/people/'||handle into href from app.profiles where id=actor;end if;
 -- Toggle/retry spam cannot create another alert for the same pair/target/day.
 k:=event||':'||actor||':'||coalesce(recipient::text,repo.owner_organization_id::text)||':'||coalesce(target::text,'profile')||':'||current_date;
 perform app.enqueue_member_notification(recipient,k,event,title,'Open Super ii to see the activity.',href,case when target is not null then 'repository' end,target,false);
 if tg_table_name='likes' and repo.owner_organization_id is not null then
  for recipient in select profile_id from app.organization_members where organization_id=repo.owner_organization_id and role in ('owner','admin','maintainer') and profile_id<>actor loop
   perform app.enqueue_member_notification(recipient,k||':'||recipient,event,title,'Open Super ii to see the activity.',href,'repository',repo.id,false);
  end loop;
 end if;
 return new;
end $$;
do $$ declare t text;begin
 foreach t in array array['follows','profile_likes','likes','reactions'] loop
  execute format('drop trigger if exists communication_social_event on app.%I',t);
  execute format('create trigger communication_social_event after insert on app.%I for each row execute function app.communication_social_event()',t);
 end loop;
end $$;

create or replace function app.communication_watch_event() returns trigger
language plpgsql security definer set search_path=app,pg_catalog as $$
declare repo app.repositories; d app.discussions; recipient uuid; kind text; href text; k text;
begin
 if tg_table_name='repository_revisions' then
  if new.status::text<>'published' or (tg_op='UPDATE' and old.status is not distinct from new.status) then return new;end if;
  select * into repo from app.repositories where id=new.repository_id;kind:='releases';k:='published:'||new.id;
 else
  if tg_table_name='discussions' then d:=new;else select * into d from app.discussions where id=new.discussion_id;end if;
  select * into repo from app.repositories where id=d.repository_id;kind:='discussions';k:=tg_table_name||':'||new.id;
 end if;
 href:='/'||case repo.kind::text when 'model' then 'models' when 'dataset' then 'datasets' else 'spaces' end||'/'||repo.owner_handle||'/'||repo.slug;
 if d.id is not null then href:=href||'?discussion='||d.id||'#discussion-'||d.id;end if;
 for recipient in select profile_id from app.repository_watchers where repository_id=repo.id and level in ('all',kind) and profile_id is distinct from app.current_profile_id() loop
  if app.communication_can_read(recipient,'repository',repo.id) then
   perform app.enqueue_member_notification(recipient,k,case when kind='releases' then 'repository.release' else 'discussion.reply' end,case when kind='releases' then 'A watched repository has a new release' else 'New discussion activity in watched work' end,repo.title,href,'repository',repo.id,false);
  end if;
 end loop;
 return new;
end $$;
drop trigger if exists communication_watch_event on app.repository_revisions;
create trigger communication_watch_event after insert or update on app.repository_revisions for each row execute function app.communication_watch_event();
drop trigger if exists communication_watch_event on app.discussions;
create trigger communication_watch_event after insert on app.discussions for each row execute function app.communication_watch_event();
drop trigger if exists communication_watch_event on app.discussion_comments;
create trigger communication_watch_event after insert on app.discussion_comments for each row execute function app.communication_watch_event();

create or replace function app.communication_queue_review(p_kind text,p_id uuid,p_href text,p_open boolean) returns void
language plpgsql security definer set search_path=app,pg_catalog as $$
declare k text:=p_kind||':'||p_id;
begin
 if p_open then
  insert into app.communication_reviews(event_key,kind,reference_id,href) values(k,p_kind,p_id,p_href)
  on conflict(kind,reference_id) do update set resolved_at=null,href=p_href;
  insert into app.communication_deliveries(event_key,kind,category,reference_id,href) values('review:'||k||':'||date_trunc('day',now()),'review',p_kind,p_id,p_href) on conflict do nothing;
  update app.notifications set needs_action=true,read_at=null where event_key='review:'||k and not needs_action;
 else
  update app.communication_reviews set resolved_at=coalesce(resolved_at,now()) where event_key=k;
  update app.notifications set needs_action=false where event_key='review:'||k;
 end if;
end $$;
create or replace function app.communication_review_event() returns trigger
language plpgsql security definer set search_path=app,pg_catalog as $$
declare href text; actor uuid; editor uuid; state text; open_review boolean;
begin
 if tg_table_name='robot_claim_requests' then
  href:='/workspace/robots/companies/'||new.reference_company_id||case when new.reference_product_id is null then '' else '?product='||new.reference_product_id end;
  if new.request_kind='claim' then perform app.communication_queue_review('company-claim',new.id,href,new.status='pending');end if;
  if tg_op='UPDATE' and new.request_kind='access' and new.status='pending' and old.status is distinct from new.status then
   for editor in select profile_id from app.organization_members where organization_id=new.organization_id and role in ('owner','admin') and profile_id<>new.requester_id loop
    perform app.enqueue_member_notification(editor,'claim-resubmitted:'||new.id||':'||txid_current(),'company.access_request','A company access request needs review','Open the claim workspace to review the request.',href,'company',new.organization_id,true);
   end loop;
  elsif tg_op='UPDATE' and new.status<>'pending' then
   update app.notifications set needs_action=false where event_key like 'claim-resubmitted:'||new.id||':%';
  end if;
 elsif tg_table_name='robot_component_claims' then
  href:='/workspace/communications?review='||new.id;perform app.communication_queue_review('component-maintenance',new.id,href,new.status='pending');
  if tg_op='UPDATE' and new.status is distinct from old.status then perform app.enqueue_member_notification(new.submitted_by_profile_id,'component-review:'||new.id||':'||new.status,'company.maintenance.'||new.status,'Component maintenance: '||new.status,'Open your organization to review the result.','/account#identity','organization',new.organization_id,false);end if;
 elsif tg_table_name='proposal_reports' then perform app.communication_queue_review('proposal-report',new.id,'/workspace/communications?review='||new.id,new.status in ('open','reviewing'));
 elsif tg_table_name='alien_reports' then perform app.communication_queue_review('aliens-report',new.id,'/aliens-list/mine?tab=moderation',new.status='open');
 elsif tg_table_name='sigma_stories' then
  href:='/sigma/editor?id='||new.id;
  perform app.communication_queue_review('sigma-review',new.id,href,new.status='submitted');
  if tg_op='UPDATE' and new.status is distinct from old.status then
   select author_profile_id into actor from app.posts where id=new.id;
   if new.status='submitted' then
    for editor in select profile_id from app.sigma_editors where profile_id<>actor loop
     perform app.enqueue_member_notification(editor,'sigma-review:'||new.id||':'||new.version,'sigma.review','A Sigma story needs review','Open the editor desk.',href,null,null,true);
    end loop;
   end if;
   if new.status in ('published','draft') and (old.status='submitted' or new.status='published') then
    perform app.enqueue_member_notification(actor,'sigma-decision:'||new.id||':'||new.version,'sigma.'||new.status,case when new.status='published' then 'Your Sigma story is published' else 'Your Sigma story has returned to draft' end,'Open your story for its current state.',href);
   end if;
   if new.status<>'submitted' then update app.notifications set needs_action=false where event_key like 'sigma-review:'||new.id||':%';end if;
  end if;
 end if;
 return new;
end $$;
do $$ declare t text;begin
 foreach t in array array['robot_claim_requests','robot_component_claims','proposal_reports','alien_reports','sigma_stories'] loop
  execute format('drop trigger if exists communication_review_event on app.%I',t);
  execute format('create trigger communication_review_event after insert or update on app.%I for each row execute function app.communication_review_event()',t);
 end loop;
end $$;

create or replace function app.communication_status_event() returns trigger
language plpgsql security definer set search_path=app,pg_catalog as $$
declare href text; event text;
begin
 if new.status is not distinct from old.status then return new;end if;
 if tg_table_name='payment_orders' and new.status<>'partially_paid' then update app.notifications set needs_action=false where event_key='payment-state:'||new.id||':partially_paid';end if;
 if tg_table_name='participation_orders' and new.status<>'partially_paid' then update app.notifications set needs_action=false where event_key='participation-state:'||new.id||':partially_paid';end if;
 if tg_table_name='proposals' then
  if new.status='accepted' and new.acceptance_reason='human-threshold' then return new;end if;
  perform app.enqueue_member_notification(new.proposer_profile_id,'proposal-state:'||new.id||':'||new.status||':'||txid_current(),'proposal.'||new.status,'Your proposal: '||new.status,'Open the proposal for the update.','/proposals/'||new.slug,null,null,false);
 elsif tg_table_name='payment_orders' and new.status in ('failed','expired','partially_paid') then
  perform app.enqueue_member_notification(new.profile_id,'payment-state:'||new.id||':'||new.status,'billing.'||new.status,'Payment update: '||replace(new.status,'_',' '),'Open checkout to see the verified payment state.','/checkout/'||new.id,null,null,new.status='partially_paid');
 elsif tg_table_name='participation_orders' and new.status in ('failed','expired','refunded','partially_paid') then
  perform app.enqueue_member_notification(new.profile_id,'participation-state:'||new.id||':'||new.status,new.product_type||'.'||new.status,'Payment update: '||replace(new.status,'_',' '),'Open your account for the payment state.',case when new.product_type='fame' then '/fame' else '/highlights' end,null,null,new.status='partially_paid');
 end if;
 return new;
end $$;
do $$ declare t text;begin
 foreach t in array array['proposals','payment_orders','participation_orders'] loop
  execute format('drop trigger if exists communication_status_event on app.%I',t);
  execute format('create trigger communication_status_event after update on app.%I for each row execute function app.communication_status_event()',t);
 end loop;
end $$;

create or replace function app.communication_inquiry_receipt() returns trigger
language plpgsql security definer set search_path=app,pg_catalog as $$
begin
 -- Recipient is the authenticated sender, resolved through verified Clerk email.
 perform app.enqueue_member_notification(new.sender_id,'inquiry-sent:'||new.id,'product.inquiry_sent','Your inquiry was saved','The company can find your inquiry in its private inbox.','/robots?product='||new.subject_id);
 return new;
end $$;
drop trigger if exists communication_inquiry_receipt on app.robot_inquiries;
create trigger communication_inquiry_receipt after insert on app.robot_inquiries for each row execute function app.communication_inquiry_receipt();

-- The worker supplies the configured administrator IDs, never client input.
create or replace function app.communication_admin_alerts(p_clerk_ids text[]) returns void
language plpgsql security definer set search_path=app,pg_catalog as $$
declare p uuid; r app.communication_reviews;
begin
 perform app.contact_mailer_required();
 for r in select * from app.communication_reviews where resolved_at is null order by created_at limit 100 loop
  for p in select id from app.profiles where clerk_user_id=any(p_clerk_ids) loop
   perform app.enqueue_member_notification(p,'review:'||r.event_key,'review.'||r.kind,'A request needs team review','Open the private communications desk.','/workspace/communications',null,null,true);
  end loop;
 end loop;
end $$;

do $$ declare f record;begin
 for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='app' and p.proname in ('communication_notification_before','communication_social_event','communication_watch_event','communication_queue_review','communication_review_event','communication_status_event','communication_inquiry_receipt','communication_admin_alerts') loop
  execute format('revoke all on function %s from public,superii_web_backend,superii_payment_backend,superii_publishing_backend,superii_runtime_backend',f.signature);
 end loop;
end $$;
grant execute on function app.communication_admin_alerts(text[]) to superii_web_backend;
-- Existing unresolved requests belong in the private review desk. This does
-- not replay historical decisions, contact receipts, or outgoing emails.
insert into app.communication_reviews(event_key,kind,reference_id,href,created_at)
select 'company-claim:'||id,'company-claim',id,'/workspace/robots/companies/'||reference_company_id||case when reference_product_id is null then '' else '?product='||reference_product_id end,created_at from app.robot_claim_requests where request_kind='claim' and status='pending'
union all select 'component-maintenance:'||id,'component-maintenance',id,'/workspace/communications?review='||id,created_at from app.robot_component_claims where status='pending'
union all select 'proposal-report:'||id,'proposal-report',id,'/workspace/communications?review='||id,created_at from app.proposal_reports where status in ('open','reviewing')
union all select 'aliens-report:'||id,'aliens-report',id,'/aliens-list/mine?tab=moderation',created_at from app.alien_reports where status='open'
union all select 'sigma-review:'||s.id,'sigma-review',s.id,'/sigma/editor?id='||s.id,p.created_at from app.sigma_stories s join app.posts p on p.id=s.id where s.status='submitted'
on conflict do nothing;
commit;
