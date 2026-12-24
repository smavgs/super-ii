-- Lift the two-city restriction on events. Keep all existing listing checks,
-- including hardware photo requirements, and validate the event's local zone.
begin;
create or replace function app.alien_valid_document(d jsonb,ready boolean) returns boolean language plpgsql stable set search_path=pg_catalog as $$
declare x jsonb;
begin
 if jsonb_typeof(d) is distinct from 'object' or octet_length(d::text)>20000
 or exists(select 1 from jsonb_object_keys(d) k where k not in ('kind','title','description','category','condition','amount','currency','negotiable','delivery','city','country','area','lat','lon','specs','photos','original_photos','business','all_day','starts_at','ends_at','timezone','registration_url','organizer','source_url'))
 or coalesce(d->>'kind','') not in ('sale','wanted','event')
 or jsonb_typeof(d->'title') is distinct from 'string' or length(d->>'title')>120
 or jsonb_typeof(d->'description') is distinct from 'string' or length(d->>'description')>6000
 or jsonb_typeof(d->'photos') is distinct from 'array' or jsonb_array_length(d->'photos')>8
 or jsonb_typeof(d->'specs') is distinct from 'object' or octet_length((d->'specs')::text)>1500
 or jsonb_typeof(d->'delivery') is distinct from 'array' or jsonb_array_length(d->'delivery')>3
 or coalesce(d->>'category','') not in ('','gpu','mac','workstation','server','edge','robotics','storage','other','ai','robotics-event','hardware-event','makers','hackathon')
 or coalesce(d->>'condition','') not in ('','used','refurbished','open-box')
 or coalesce(d->>'currency','') !~ '^[A-Z]{3}$'
 or jsonb_typeof(d->'negotiable') is distinct from 'boolean' or jsonb_typeof(d->'business') is distinct from 'boolean'
 or jsonb_typeof(d->'original_photos') is distinct from 'boolean' or jsonb_typeof(d->'all_day') is distinct from 'boolean'
 or length(coalesce(d->>'city',''))>100 or length(coalesce(d->>'area',''))>100 or coalesce(d->>'country','') !~ '^([A-Z]{2})?$'
 or length(coalesce(d->>'organizer',''))>160 or length(coalesce(d->>'timezone',''))>80 then return false; end if;
 for x in select * from jsonb_array_elements(d->'photos') loop if jsonb_typeof(x) is distinct from 'string' or (x#>>'{}') !~ '^[a-f0-9]{64}$' then return false; end if; end loop;
 if (select count(distinct v) from jsonb_array_elements(d->'photos') v)<>jsonb_array_length(d->'photos') then return false; end if;
 for x in select * from jsonb_array_elements(d->'delivery') loop if (x#>>'{}') not in ('pickup','domestic','international') then return false; end if; end loop;
 if exists(select 1 from jsonb_each(d->'specs') s where s.key not in ('brand','model','ram','vram','chip','storage') or jsonb_typeof(s.value)<>'string' or length(s.value#>>'{}')>160) then return false; end if;
 if d->>'lat' is not null and ((d->>'lat')::numeric not between -90 and 90 or (d->>'lon')::numeric not between -180 and 180) then return false; end if;
 if (d->>'lat' is null)<>(d->>'lon' is null) or (d->>'amount' is not null and (d->>'amount')::numeric not between 0 and 1000000000) then return false; end if;
 if coalesce(d->>'registration_url','')<>'' and (d->>'registration_url' !~ '^https://[^/@[:space:]]+(/|$)' or length(d->>'registration_url')>2048) then return false; end if;
 if coalesce(d->>'source_url','')<>'' and (d->>'source_url' !~ '^https://[^/@[:space:]]+(/|$)' or length(d->>'source_url')>2048) then return false; end if;
 if not ready then return true; end if;
 if length(trim(d->>'title'))<6 or length(trim(d->>'description'))<20 or length(trim(coalesce(d->>'city','')))<2 or length(d->>'country')<>2 or d->>'lat' is null or d->>'category'='' then return false; end if;
 if d->>'kind'='event' then
  return d->>'category' in ('ai','robotics-event','hardware-event','makers','hackathon') and length(coalesce(d->>'organizer',''))>0
   and d->>'starts_at' is not null and d->>'ends_at' is not null and (d->>'ends_at')::timestamptz>(d->>'starts_at')::timestamptz
   and (d->>'ends_at')::timestamptz<(d->>'starts_at')::timestamptz+interval '31 days'
   and coalesce(d->>'registration_url','')<>'' and length(coalesce(d->>'timezone',''))>0
   and coalesce(d->>'country','') ~ '^[A-Z]{2}$'
   and (d->>'timezone'='UTC' or d->>'timezone' ~ '^[A-Za-z]+(/[A-Za-z0-9_+-]+)+$')
   and exists(select 1 from pg_catalog.pg_timezone_names tz where tz.name=d->>'timezone');
 end if;
 return d->>'category' in ('gpu','mac','workstation','server','edge','robotics','storage','other') and jsonb_array_length(d->'delivery')>0
  and (d->>'kind'='wanted' or (d->>'condition' in ('used','refurbished','open-box') and d->>'amount' is not null and jsonb_array_length(d->'photos')>=2 and (d->>'original_photos')::boolean));
exception when others then return false;
end $$;
commit;
