select 'profiles' as item,count(*) as rows from public.profiles
union all select 'courses',count(*) from public.courses
union all select 'weeks',count(*) from public.weeks
union all select 'papers',count(*) from public.papers
union all select 'highlights',count(*) from public.highlights
union all select 'replies',count(*) from public.replies
union all select 'reading_activity',count(*) from public.reading_activity;

select id,name,public,file_size_limit,allowed_mime_types
from storage.buckets where id='papers';

select tablename,policyname,cmd
from pg_policies
where schemaname='public'
order by tablename,policyname;
