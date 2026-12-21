-- 신규 전용 Supabase 프로젝트에 적용. 기존 앱 테이블을 변경하지 않습니다.
begin;
create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, data jsonb not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.model_versions (id text primary key, description text not null, created_at timestamptz not null default now());
insert into public.model_versions values ('science-v0.2.0','Heuristic science baseline; not a probability',now()),('calibration-v0.1.0','Bounded residual calibration, 10+ sessions; unvalidated',now());
create table public.focus_predictions (id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade, data jsonb not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(id,user_id));
create table public.focus_sessions (id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade, prediction_id uuid not null, data jsonb not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(id,user_id), foreign key(prediction_id,user_id) references public.focus_predictions(id,user_id));
create table public.pre_focus_surveys (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, session_id uuid not null, data jsonb not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),unique(session_id),foreign key(session_id,user_id) references public.focus_sessions(id,user_id) on delete cascade);
create table public.post_focus_surveys (like public.pre_focus_surveys including defaults including constraints including indexes);
alter table public.post_focus_surveys add foreign key(user_id) references auth.users(id) on delete cascade;
alter table public.post_focus_surveys add foreign key(session_id,user_id) references public.focus_sessions(id,user_id) on delete cascade;
do $$ declare t text; begin
foreach t in array array['daily_contexts','context_events','cognitive_test_results','personal_models','ai_extractions','ai_insights','user_consents'] loop
execute format('create table public.%I (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, data jsonb not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now())',t);
end loop; end $$;
create unique index daily_context_user_date on public.daily_contexts(user_id,(data->>'date'));
create table public.active_sessions (user_id uuid primary key references auth.users(id) on delete cascade, data jsonb, updated_at timestamptz not null default now());
alter table public.profiles enable row level security;
create policy own_profile on public.profiles for all to authenticated using(id=(select auth.uid())) with check(id=(select auth.uid()));
alter table public.model_versions enable row level security;
create policy read_model_versions on public.model_versions for select to authenticated using(true);
do $$ declare t text; begin
foreach t in array array['daily_contexts','context_events','focus_predictions','focus_sessions','pre_focus_surveys','post_focus_surveys','cognitive_test_results','personal_models','ai_extractions','ai_insights','user_consents','active_sessions'] loop
execute format('alter table public.%I enable row level security',t);
execute format('create policy own_rows on public.%I for all to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()))',t);
end loop; end $$;
-- RPC stays security invoker; auth.uid and RLS govern every statement.
create function public.save_neuroframe(payload jsonb) returns void language plpgsql security invoker set search_path = '' as $$
declare uid uuid := auth.uid(); r jsonb; s jsonb; t text; k text;
begin
if uid is null then raise exception 'Unauthenticated' using errcode='42501'; end if;
if payload->>'version' <> '2' or jsonb_typeof(payload->'sessions') <> 'array' then raise exception 'Invalid payload'; end if;
if payload->'profile' <> 'null'::jsonb then
insert into public.profiles(id,data) values(uid,jsonb_set(payload->'profile','{id}',to_jsonb(uid::text))) on conflict(id) do update set data=excluded.data,updated_at=now();
insert into public.user_consents(id,user_id,data) values(uid,uid,jsonb_build_object('personalization',payload->'profile'->'consent','version','2026-09-06')) on conflict(id) do update set data=excluded.data,updated_at=now();
end if;
foreach k in array array['contexts','events','cognitive'] loop
t := case k when 'contexts' then 'daily_contexts' when 'events' then 'context_events' else 'cognitive_test_results' end;
for r in select value from jsonb_array_elements(payload->k) loop
execute format('insert into public.%I(id,user_id,data) values($1,$2,$3) on conflict(id) do update set data=excluded.data,updated_at=now()',t) using (r->>'id')::uuid,uid,r;
end loop; end loop;
for s in select value from jsonb_array_elements(payload->'sessions') loop
if (s->>'plannedMinutes')::numeric < 1 or (s->>'actualMinutes')::numeric < 0 or (s->'post'->>'subjectiveFocus')::numeric not between 1 and 10 then raise exception 'Invalid session'; end if;
insert into public.focus_predictions(id,user_id,data) values((s->'prediction'->>'id')::uuid,uid,s->'prediction') on conflict(id) do nothing;
insert into public.focus_sessions(id,user_id,prediction_id,data) values((s->>'id')::uuid,uid,(s->'prediction'->>'id')::uuid,s) on conflict(id) do update set data=excluded.data,updated_at=now();
insert into public.pre_focus_surveys(user_id,session_id,data) values(uid,(s->>'id')::uuid,s->'pre') on conflict(session_id) do update set data=excluded.data,updated_at=now();
insert into public.post_focus_surveys(user_id,session_id,data) values(uid,(s->>'id')::uuid,s->'post') on conflict(session_id) do update set data=excluded.data,updated_at=now();
end loop;
insert into public.active_sessions(user_id,data) values(uid,payload->'active') on conflict(user_id) do update set data=excluded.data,updated_at=now();
end $$;
create function public.load_neuroframe() returns jsonb language plpgsql security invoker set search_path='' as $$
declare uid uuid:=auth.uid(); p jsonb;
begin
if uid is null then raise exception 'Unauthenticated' using errcode='42501';end if;
select data into p from public.profiles where id=uid;
if p is null then return null;end if;
return jsonb_build_object('version',2,'profile',p,
'contexts',coalesce((select jsonb_agg(data order by created_at) from public.daily_contexts where user_id=uid),'[]'),
'events',coalesce((select jsonb_agg(data order by created_at) from public.context_events where user_id=uid),'[]'),
'sessions',coalesce((select jsonb_agg(data order by created_at) from public.focus_sessions where user_id=uid),'[]'),
'cognitive',coalesce((select jsonb_agg(data order by created_at) from public.cognitive_test_results where user_id=uid),'[]'),
'active',(select data from public.active_sessions where user_id=uid));
end $$;
create function public.delete_neuroframe_account() returns void language plpgsql security definer set search_path='' as $$
begin
if auth.uid() is null then raise exception 'Unauthenticated' using errcode='42501';end if;
delete from auth.users where id=auth.uid();
end $$;
revoke all on function public.save_neuroframe(jsonb), public.load_neuroframe(), public.delete_neuroframe_account() from public,anon;
grant execute on function public.save_neuroframe(jsonb), public.load_neuroframe(), public.delete_neuroframe_account() to authenticated;
grant select,insert,update,delete on all tables in schema public to authenticated;
revoke all on public.model_versions from authenticated;
grant select on public.model_versions to authenticated;
commit;
