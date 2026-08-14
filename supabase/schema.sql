-- PaperTogether Open Source v1.0
-- Fresh Supabase project bootstrap.
-- Run this file once in Supabase Dashboard > SQL Editor.
-- It creates tables, RLS policies, helper functions, Auth trigger, and the private PDF bucket.

begin;

create extension if not exists pgcrypto;
create schema if not exists private;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Core tables
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '학생',
  role text not null default 'student' check (role in ('student','instructor')),
  created_at timestamptz not null default now()
);

create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  code text unique,
  semester text,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create unique index if not exists courses_code_unique_ci
on public.courses (lower(code))
where code is not null;

create table if not exists public.enrollments (
  course_id uuid not null references public.courses(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'student' check (role in ('student','instructor')),
  joined_at timestamptz not null default now(),
  primary key (course_id,user_id)
);

create table if not exists public.weeks (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  week_no integer not null,
  title text,
  opens_at timestamptz,
  due_at timestamptz,
  created_at timestamptz not null default now(),
  unique (course_id,week_no)
);

create table if not exists public.papers (
  id uuid primary key default gen_random_uuid(),
  week_id uuid not null references public.weeks(id) on delete cascade,
  title text not null,
  authors text,
  citation text,
  storage_path text not null,
  sort_order integer not null default 0,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create table if not exists public.highlights (
  id uuid primary key default gen_random_uuid(),
  paper_id uuid not null references public.papers(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  quote text not null default '',
  comment text not null,
  annotation_type text not null default 'comment'
    check (annotation_type in ('comment','question','critique','support','key_claim')),
  position jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.replies (
  id uuid primary key default gen_random_uuid(),
  highlight_id uuid not null references public.highlights(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.reading_activity (
  id uuid primary key default gen_random_uuid(),
  paper_id uuid not null references public.papers(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  event_type text not null
    check (event_type in ('open','page_view','heartbeat','active_minute','complete')),
  page_no integer,
  seconds_spent integer not null default 0 check (seconds_spent >= 0),
  created_at timestamptz not null default now()
);

create index if not exists highlights_paper_idx on public.highlights(paper_id);
create index if not exists highlights_user_idx on public.highlights(user_id);
create index if not exists replies_highlight_idx on public.replies(highlight_id);
create index if not exists reading_activity_paper_idx on public.reading_activity(paper_id);
create index if not exists reading_activity_user_idx on public.reading_activity(user_id);
create index if not exists papers_week_idx on public.papers(week_id);
create index if not exists weeks_course_idx on public.weeks(course_id);

-- ---------------------------------------------------------------------------
-- New Auth user -> student profile.
-- Instructors are deliberately NOT self-promoted; bootstrap the first
-- instructor with supabase/bootstrap_instructor.sql.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id,display_name,role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email,'@',1), '학생'),
    'student'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Security-definer access helpers. These avoid recursive RLS checks.
-- ---------------------------------------------------------------------------
create or replace function private.is_course_instructor(_course_id uuid)
returns boolean language sql stable security definer set search_path=public
as $$
  select
    exists (
      select 1 from public.courses c
      where c.id=_course_id and c.created_by=auth.uid()
    )
    or exists (
      select 1 from public.enrollments e
      where e.course_id=_course_id and e.user_id=auth.uid() and e.role='instructor'
    );
$$;

create or replace function private.is_course_member(_course_id uuid)
returns boolean language sql stable security definer set search_path=public
as $$
  select
    exists (
      select 1 from public.courses c
      where c.id=_course_id and c.created_by=auth.uid()
    )
    or exists (
      select 1 from public.enrollments e
      where e.course_id=_course_id and e.user_id=auth.uid()
    );
$$;

create or replace function private.is_week_instructor(_week_id uuid)
returns boolean language sql stable security definer set search_path=public
as $$
  select exists (
    select 1 from public.weeks w
    where w.id=_week_id and private.is_course_instructor(w.course_id)
  );
$$;

create or replace function private.can_access_week(_week_id uuid)
returns boolean language sql stable security definer set search_path=public
as $$
  select exists (
    select 1 from public.weeks w
    where w.id=_week_id and private.is_course_member(w.course_id)
  );
$$;

create or replace function private.can_access_paper(_paper_id uuid)
returns boolean language sql stable security definer set search_path=public
as $$
  select exists (
    select 1 from public.papers p
    where p.id=_paper_id and private.can_access_week(p.week_id)
  );
$$;

create or replace function private.can_access_highlight(_highlight_id uuid)
returns boolean language sql stable security definer set search_path=public
as $$
  select exists (
    select 1 from public.highlights h
    where h.id=_highlight_id and private.can_access_paper(h.paper_id)
  );
$$;

create or replace function private.can_edit_paper_annotation(_paper_id uuid)
returns boolean language sql stable security definer set search_path=public
as $$
  select exists (
    select 1
    from public.papers p
    join public.weeks w on w.id=p.week_id
    where p.id=_paper_id
      and (
        private.is_course_instructor(w.course_id)
        or (
          private.is_course_member(w.course_id)
          and (w.opens_at is null or w.opens_at <= now())
          and (w.due_at is null or now() <= w.due_at)
        )
      )
  );
$$;

create or replace function private.can_edit_highlight_annotation(_highlight_id uuid)
returns boolean language sql stable security definer set search_path=public
as $$
  select exists (
    select 1 from public.highlights h
    where h.id=_highlight_id and private.can_edit_paper_annotation(h.paper_id)
  );
$$;

create or replace function private.is_storage_week_instructor(_object_name text)
returns boolean language plpgsql stable security definer set search_path=public
as $$
declare
  _folder text;
  _week_id uuid;
begin
  _folder := split_part(_object_name,'/',1);
  begin
    _week_id := _folder::uuid;
  exception when others then
    return false;
  end;
  return private.is_week_instructor(_week_id);
end;
$$;

create or replace function private.can_read_storage_paper(_object_name text)
returns boolean language plpgsql stable security definer set search_path=public
as $$
declare
  _folder text;
  _week_id uuid;
  _course_id uuid;
  _opens_at timestamptz;
begin
  if auth.uid() is null then return false; end if;
  _folder := split_part(_object_name,'/',1);
  begin
    _week_id := _folder::uuid;
  exception when others then
    return false;
  end;

  select w.course_id,w.opens_at into _course_id,_opens_at
  from public.weeks w where w.id=_week_id;

  if _course_id is null then return false; end if;
  if private.is_course_instructor(_course_id) then return true; end if;

  return private.is_course_member(_course_id)
    and (_opens_at is null or _opens_at <= now());
end;
$$;

grant execute on function private.is_course_instructor(uuid) to authenticated;
grant execute on function private.is_course_member(uuid) to authenticated;
grant execute on function private.is_week_instructor(uuid) to authenticated;
grant execute on function private.can_access_week(uuid) to authenticated;
grant execute on function private.can_access_paper(uuid) to authenticated;
grant execute on function private.can_access_highlight(uuid) to authenticated;
grant execute on function private.can_edit_paper_annotation(uuid) to authenticated;
grant execute on function private.can_edit_highlight_annotation(uuid) to authenticated;
grant execute on function private.is_storage_week_instructor(text) to authenticated;
grant execute on function private.can_read_storage_paper(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Course RPCs
-- ---------------------------------------------------------------------------
create or replace function public.join_course_by_code(_code text)
returns table(course_id uuid,course_title text,semester text)
language plpgsql security definer set search_path=public
as $$
declare _course public.courses%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select c.* into _course
  from public.courses c
  where lower(c.code)=lower(trim(_code))
  limit 1;
  if _course.id is null then raise exception 'Invalid course code'; end if;

  insert into public.enrollments(course_id,user_id,role)
  values (_course.id,auth.uid(),'student')
  on conflict on constraint enrollments_pkey do nothing;

  return query select _course.id,_course.title,_course.semester;
end;
$$;

create or replace function public.create_course_for_instructor(_title text,_semester text default null)
returns table(course_id uuid,course_title text,semester text,code text)
language plpgsql security definer set search_path=public
as $$
declare
  _uid uuid := auth.uid();
  _id uuid;
  _code text;
  _attempt int := 0;
begin
  if _uid is null then raise exception 'Authentication required'; end if;
  if not exists (
    select 1 from public.profiles p where p.id=_uid and p.role='instructor'
  ) then raise exception 'Instructor access required'; end if;
  if nullif(trim(_title),'') is null then raise exception 'Course title is required'; end if;

  loop
    _attempt := _attempt+1;
    _code := upper(substr(md5(random()::text || clock_timestamp()::text || _uid::text),1,8));
    exit when not exists (
      select 1 from public.courses c where lower(c.code)=lower(_code)
    );
    if _attempt>20 then raise exception 'Could not generate a unique course code'; end if;
  end loop;

  insert into public.courses(title,semester,code,created_by)
  values (trim(_title),nullif(trim(_semester),''),_code,_uid)
  returning id into _id;

  insert into public.enrollments as e(course_id,user_id,role)
  values (_id,_uid,'instructor')
  on conflict on constraint enrollments_pkey
  do update set role=excluded.role;

  return query select _id,trim(_title),nullif(trim(_semester),''),_code;
end;
$$;

grant execute on function public.join_course_by_code(text) to authenticated;
grant execute on function public.create_course_for_instructor(text,text) to authenticated;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.courses enable row level security;
alter table public.enrollments enable row level security;
alter table public.weeks enable row level security;
alter table public.papers enable row level security;
alter table public.highlights enable row level security;
alter table public.replies enable row level security;
alter table public.reading_activity enable row level security;

-- Prevent students from promoting themselves through the browser API.
revoke update on public.profiles from authenticated;
grant update(display_name) on public.profiles to authenticated;

drop policy if exists "profiles_insert_self" on public.profiles;
create policy "profiles_insert_self" on public.profiles
for insert to authenticated
with check (auth.uid()=id and role='student');

drop policy if exists "profiles_read_authenticated" on public.profiles;
create policy "profiles_read_authenticated" on public.profiles
for select to authenticated using (true);

drop policy if exists "profiles_update_self" on public.profiles;
create policy "profiles_update_self" on public.profiles
for update to authenticated using (auth.uid()=id) with check (auth.uid()=id);

drop policy if exists "courses_insert_instructor" on public.courses;
create policy "courses_insert_instructor" on public.courses
for insert to authenticated
with check (
  created_by=auth.uid()
  and exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='instructor')
);

drop policy if exists "courses_read_enrolled" on public.courses;
create policy "courses_read_enrolled" on public.courses
for select to authenticated using (private.is_course_member(id));

drop policy if exists "courses_update_instructor" on public.courses;
create policy "courses_update_instructor" on public.courses
for update to authenticated using (created_by=auth.uid()) with check (created_by=auth.uid());

drop policy if exists "courses_delete_instructor" on public.courses;
create policy "courses_delete_instructor" on public.courses
for delete to authenticated using (created_by=auth.uid());

drop policy if exists "enrollments_insert_instructor" on public.enrollments;
create policy "enrollments_insert_instructor" on public.enrollments
for insert to authenticated with check (private.is_course_instructor(course_id));

drop policy if exists "enrollments_read_course_members" on public.enrollments;
create policy "enrollments_read_course_members" on public.enrollments
for select to authenticated
using (user_id=auth.uid() or private.is_course_instructor(course_id));

drop policy if exists "enrollments_delete_instructor_or_self" on public.enrollments;
create policy "enrollments_delete_instructor_or_self" on public.enrollments
for delete to authenticated
using (user_id=auth.uid() or private.is_course_instructor(course_id));

drop policy if exists "weeks_manage_instructor" on public.weeks;
create policy "weeks_manage_instructor" on public.weeks
for all to authenticated
using (private.is_course_instructor(course_id))
with check (private.is_course_instructor(course_id));

drop policy if exists "weeks_read_enrolled" on public.weeks;
create policy "weeks_read_enrolled" on public.weeks
for select to authenticated using (private.is_course_member(course_id));

drop policy if exists "papers_manage_instructor" on public.papers;
create policy "papers_manage_instructor" on public.papers
for all to authenticated
using (private.is_week_instructor(week_id))
with check (private.is_week_instructor(week_id));

drop policy if exists "papers_read_enrolled" on public.papers;
create policy "papers_read_enrolled" on public.papers
for select to authenticated using (private.can_access_week(week_id));

drop policy if exists "highlights_read_course" on public.highlights;
create policy "highlights_read_course" on public.highlights
for select to authenticated using (private.can_access_paper(paper_id));

drop policy if exists "highlights_insert_self" on public.highlights;
create policy "highlights_insert_self" on public.highlights
for insert to authenticated
with check (user_id=auth.uid() and private.can_edit_paper_annotation(paper_id));

drop policy if exists "highlights_update_self" on public.highlights;
create policy "highlights_update_self" on public.highlights
for update to authenticated
using (user_id=auth.uid() and private.can_edit_paper_annotation(paper_id))
with check (user_id=auth.uid() and private.can_edit_paper_annotation(paper_id));

drop policy if exists "highlights_delete_self" on public.highlights;
create policy "highlights_delete_self" on public.highlights
for delete to authenticated
using (user_id=auth.uid() and private.can_edit_paper_annotation(paper_id));

drop policy if exists "replies_read_course" on public.replies;
create policy "replies_read_course" on public.replies
for select to authenticated using (private.can_access_highlight(highlight_id));

drop policy if exists "replies_insert_self" on public.replies;
create policy "replies_insert_self" on public.replies
for insert to authenticated
with check (user_id=auth.uid() and private.can_edit_highlight_annotation(highlight_id));

drop policy if exists "replies_update_self" on public.replies;
create policy "replies_update_self" on public.replies
for update to authenticated
using (user_id=auth.uid() and private.can_edit_highlight_annotation(highlight_id))
with check (user_id=auth.uid() and private.can_edit_highlight_annotation(highlight_id));

drop policy if exists "replies_delete_self" on public.replies;
create policy "replies_delete_self" on public.replies
for delete to authenticated
using (user_id=auth.uid() and private.can_edit_highlight_annotation(highlight_id));

drop policy if exists "activity_insert_self" on public.reading_activity;
create policy "activity_insert_self" on public.reading_activity
for insert to authenticated with check (user_id=auth.uid());

drop policy if exists "activity_read_self_or_instructor" on public.reading_activity;
create policy "activity_read_self_or_instructor" on public.reading_activity
for select to authenticated
using (
  user_id=auth.uid()
  or exists (
    select 1
    from public.papers p
    join public.weeks w on w.id=p.week_id
    where p.id=reading_activity.paper_id
      and private.is_course_instructor(w.course_id)
  )
);

-- ---------------------------------------------------------------------------
-- Private PDF Storage bucket.
-- Object path convention: <week_uuid>/<filename.pdf>
-- ---------------------------------------------------------------------------
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('papers','papers',false,52428800,array['application/pdf'])
on conflict (id) do update
set public=false,
    file_size_limit=excluded.file_size_limit,
    allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists "Course members can read opened papers" on storage.objects;
create policy "Course members can read opened papers"
on storage.objects for select to authenticated
using (bucket_id='papers' and private.can_read_storage_paper(name));

drop policy if exists "Instructors can upload course papers" on storage.objects;
create policy "Instructors can upload course papers"
on storage.objects for insert to authenticated
with check (bucket_id='papers' and private.is_storage_week_instructor(name));

drop policy if exists "Instructors can delete course papers" on storage.objects;
create policy "Instructors can delete course papers"
on storage.objects for delete to authenticated
using (bucket_id='papers' and private.is_storage_week_instructor(name));

-- Realtime for collaborative highlights.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname='supabase_realtime' and schemaname='public' and tablename='highlights'
  ) then
    alter publication supabase_realtime add table public.highlights;
  end if;
end $$;

commit;
