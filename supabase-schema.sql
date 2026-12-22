-- GangCheck fresh Supabase project. Run once in SQL Editor.
create table if not exists public.members (
  uid uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  code text not null check (char_length(code) between 1 and 30),
  role text not null check(role in ('admin','moderator','member'))
);
create table if not exists public.gang_settings (
  id integer primary key check(id=1),
  active_date date
);
insert into public.gang_settings(id) values (1) on conflict do nothing;
create table if not exists public.gang_brand(
  id integer primary key check(id=1),
  logo_url text not null default '' check (char_length(logo_url)<=1000 and (logo_url='' or logo_url ~ '^https://[^[:space:]]+$'))
);
insert into public.gang_brand(id) values(1) on conflict do nothing;
create table if not exists public.attendance (
  date date not null,
  uid uuid not null references auth.users(id),
  status text not null check(status in ('pending','review','present','late','absent','leave')),
  note text not null default '' check(char_length(note)<=200),
  proof_path text,
  proof_hash text check(proof_hash is null or proof_hash ~ '^[0-9a-f]{64}$'),
  capture_time text not null default '' check(char_length(capture_time)<=19),
  capture_offset text not null default '' check(char_length(capture_offset)<=6),
  file_modified bigint not null default 0,
  width int not null default 0,
  height int not null default 0,
  submitted_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key(date,uid)
);
alter table public.members enable row level security;
alter table public.gang_settings enable row level security;
alter table public.gang_brand enable row level security;
alter table public.attendance enable row level security;
create or replace function public.gang_role() returns text language sql stable security definer set search_path='' as $$ select role from public.members where uid=(select auth.uid()) $$;
revoke all on function public.gang_role() from public;
grant execute on function public.gang_role() to authenticated;
grant select on public.members,public.gang_settings,public.attendance to authenticated;
grant insert,update,delete on public.members to authenticated;
grant update on public.gang_settings,public.gang_brand to authenticated;
grant select on public.gang_brand to anon,authenticated;
revoke insert,update,delete on public.attendance from anon,authenticated;
create policy "Roster read" on public.members for select to authenticated using(uid=(select auth.uid()) or (select public.gang_role()) in ('admin','moderator'));
create policy "Owner add member" on public.members for insert to authenticated with check((select public.gang_role())='admin' and role in ('member','moderator'));
create policy "Owner edit member" on public.members for update to authenticated using((select public.gang_role())='admin' and role<>'admin') with check((select public.gang_role())='admin' and role in ('member','moderator'));
create policy "Owner remove member" on public.members for delete to authenticated using((select public.gang_role())='admin' and role<>'admin');
create policy "Approved read session" on public.gang_settings for select to authenticated using((select public.gang_role()) in ('member','moderator','admin'));
create policy "Manager set session" on public.gang_settings for update to authenticated using((select public.gang_role()) in ('admin','moderator')) with check((select public.gang_role()) in ('admin','moderator'));
create policy "Public read logo" on public.gang_brand for select to anon,authenticated using(true);
create policy "Owner update logo" on public.gang_brand for update to authenticated using((select public.gang_role())='admin') with check((select public.gang_role())='admin');
create policy "Own or manager attendance" on public.attendance for select to authenticated using((select public.gang_role()) in ('admin','moderator') or ((select public.gang_role())='member' and uid=(select auth.uid())));
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('gang-proofs','gang-proofs',false,500000,array['image/jpeg']) on conflict(id) do nothing;
create policy "Approved member upload proof" on storage.objects for insert to authenticated with check(
 bucket_id='gang-proofs' and (select public.gang_role())='member'
 and (storage.foldername(name))[1]=(select auth.uid())::text
 and (storage.foldername(name))[2]=(select active_date::text from public.gang_settings where id=1)
 and array_length(storage.foldername(name),1)=2
 and storage.extension(name)='jpg'
 and not exists(select 1 from public.attendance a where a.uid=(select auth.uid()) and a.date=(select active_date from public.gang_settings where id=1) and a.status<>'pending')
);
create policy "Read proof" on storage.objects for select to authenticated using(bucket_id='gang-proofs' and ((select public.gang_role()) in ('admin','moderator') or ((select public.gang_role())='member' and (storage.foldername(name))[1]=(select auth.uid())::text)));
create policy "Remove unsubmitted upload" on storage.objects for delete to authenticated using(bucket_id='gang-proofs' and (select public.gang_role())='member' and (storage.foldername(name))[1]=(select auth.uid())::text and not exists(select 1 from public.attendance a where a.proof_path=name));

create or replace function public.submit_gang_attendance(
 p_date date,p_status text,p_note text,p_path text default null,p_hash text default null,
 p_capture_time text default '',p_capture_offset text default '',p_file_modified bigint default 0,p_width int default 0,p_height int default 0
) returns void language plpgsql security definer set search_path='' as $$
declare v_uid uuid := auth.uid(); v_count int;
begin
 if v_uid is null or public.gang_role() is distinct from 'member' then raise exception 'Member only'; end if;
 if p_date is distinct from (select active_date from public.gang_settings where id=1) then raise exception 'Round closed'; end if;
 if p_status not in ('review','leave') then raise exception 'Invalid status'; end if;
 if p_status='review' then
  if p_path is null or split_part(p_path,'/',1)<>v_uid::text or split_part(p_path,'/',2)<>p_date::text
   or p_hash is null or p_hash !~ '^[0-9a-f]{64}$'
   or not exists(select 1 from storage.objects o where o.bucket_id='gang-proofs' and o.name=p_path and o.owner_id=v_uid::text)
   or p_width not between 1 and 1920 or p_height not between 1 and 1920 then raise exception 'Image required'; end if;
 else
  p_path:=null;p_hash:=null;p_capture_time:='';p_capture_offset:='';p_file_modified:=0;p_width:=0;p_height:=0;
 end if;
 insert into public.attendance(date,uid,status,note,proof_path,proof_hash,capture_time,capture_offset,file_modified,width,height,submitted_at,updated_at)
 values(p_date,v_uid,p_status,p_note,p_path,p_hash,p_capture_time,p_capture_offset,p_file_modified,p_width,p_height,now(),now())
 on conflict(date,uid) do update set status=excluded.status,note=excluded.note,proof_path=excluded.proof_path,proof_hash=excluded.proof_hash,capture_time=excluded.capture_time,capture_offset=excluded.capture_offset,file_modified=excluded.file_modified,width=excluded.width,height=excluded.height,submitted_at=now(),updated_at=now()
 where public.attendance.status='pending';
 get diagnostics v_count=row_count;
 if v_count<>1 then raise exception 'Already submitted'; end if;
end; $$;
revoke all on function public.submit_gang_attendance(date,text,text,text,text,text,text,bigint,int,int) from public;
grant execute on function public.submit_gang_attendance(date,text,text,text,text,text,text,bigint,int,int) to authenticated;

create or replace function public.manage_gang_attendance(p_date date,p_uid uuid,p_status text,p_note text default null)
returns void language plpgsql security definer set search_path='' as $$
begin
 if coalesce(public.gang_role(),'') not in ('admin','moderator') then raise exception 'Manager only';end if;
 if p_status not in ('pending','review','present','late','absent','leave') then raise exception 'Invalid status';end if;
 if p_status='review' and not exists(select 1 from public.attendance a where a.date=p_date and a.uid=p_uid and a.proof_path is not null) then raise exception 'Image required';end if;
 insert into public.attendance(date,uid,status,note,updated_at) values(p_date,p_uid,p_status,coalesce(p_note,''),now())
 on conflict(date,uid) do update set status=excluded.status,note=coalesce(p_note,public.attendance.note),updated_at=now();
end; $$;
revoke all on function public.manage_gang_attendance(date,uuid,text,text) from public;
grant execute on function public.manage_gang_attendance(date,uuid,text,text) to authenticated;
-- Realtime changes; RLS remains enforced.
do $$ begin
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='attendance') then alter publication supabase_realtime add table public.attendance;end if;
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='members') then alter publication supabase_realtime add table public.members;end if;
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='gang_settings') then alter publication supabase_realtime add table public.gang_settings;end if;
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='gang_brand') then alter publication supabase_realtime add table public.gang_brand;end if;
end $$;
