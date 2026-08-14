# 문제해결 가이드

## `Missing Supabase environment variables`

Vercel Project Settings → Environment Variables에 다음이 모두 있는지 확인합니다.

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`

추가/수정 후 재배포합니다.

## 회원가입 확인 링크에서 “사이트에 연결할 수 없음”

Supabase Authentication → URL Configuration의 `Site URL`과 `Redirect URLs`가 현재 Vercel Production URL과 일치하는지 확인합니다.

## `Object not found`

대부분 `papers.storage_path`와 Storage 객체의 실제 경로가 다를 때 발생합니다. 앱의 `수업 관리` 화면에서 PDF를 업로드하면 경로가 자동 일치하므로 수동 DB/Storage 편집을 피하는 것이 좋습니다.

## `infinite recursion detected in policy`

Deployment Kit의 `schema.sql`은 보조 `SECURITY DEFINER` 함수를 이용해 enrollments RLS 재귀를 피합니다. 임의로 RLS 정책을 enrollments 자기참조 방식으로 바꾸지 마세요.

## `new row violates check constraint highlights_annotation_type_check`

허용 주석 유형은:

- `comment`
- `question`
- `critique`
- `support`
- `key_claim`

입니다. `schema.sql`을 최신 상태로 적용했는지 확인하세요.

## 교수자로 로그인했는데 `수업 관리`가 없음

첫 계정은 자동으로 학생입니다. `bootstrap_instructor.sql`에서 이메일을 바꿔 실행한 뒤 로그아웃/로그인합니다.

## PDF 공개 전인데 학생이 접근 가능

Storage bucket이 반드시 private인지 확인합니다.

```sql
select id,public from storage.buckets where id='papers';
```

`public=false`여야 합니다.

## 학생이 마감 후 주석을 쓸 수 있음

`weeks.due_at`에 timezone이 포함된 실제 마감시각이 저장되어 있는지 확인하고, 최신 `schema.sql`의 highlights/replies 정책이 적용되어 있는지 확인합니다.

## Realtime 주석 반영이 느림

`highlights`가 `supabase_realtime` publication에 있는지 확인합니다.

```sql
select * from pg_publication_tables
where pubname='supabase_realtime'
  and schemaname='public'
  and tablename='highlights';
```
