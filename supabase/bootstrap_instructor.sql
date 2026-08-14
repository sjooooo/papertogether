-- 1. First create/sign up the account in PaperTogether.
-- 2. Replace the email below, then run this in Supabase SQL Editor.
-- 3. Sign out and sign back in.

update public.profiles
set role='instructor'
where id=(
  select id from auth.users
  where lower(email)=lower('YOUR_EMAIL@example.com')
  limit 1
);

-- Verify:
select u.email,p.display_name,p.role
from auth.users u
join public.profiles p on p.id=u.id
where lower(u.email)=lower('YOUR_EMAIL@example.com');
