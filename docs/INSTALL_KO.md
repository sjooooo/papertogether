# PaperTogether 설치 가이드 (Self-hosted)

이 문서는 다른 교수자·연구자가 **자기 Supabase와 자기 Vercel 계정**에 독립적인 PaperTogether를 설치하는 절차입니다.

## 0. 준비물

- Supabase 계정
- Vercel 계정
- 선택: GitHub 계정(소스 저장/자동 배포에 권장)
- 이 Deployment Kit

앱 데이터는 설치한 사람의 Supabase에 저장됩니다. 원본 PaperTogether 운영 DB와 연결되지 않습니다.

## 1. Supabase 프로젝트 만들기

Supabase Dashboard에서 새 프로젝트를 만듭니다. 프로젝트가 준비되면 **SQL Editor → New query**를 엽니다.

`app/supabase/schema.sql` 전체 내용을 붙여 넣고 **Run** 합니다.

이 스크립트가 자동으로 만드는 항목:

- `profiles`, `courses`, `enrollments`, `weeks`, `papers`
- `highlights`, `replies`, `reading_activity`
- RLS 정책과 보조 함수
- 신규 가입자 프로필 생성 Trigger
- 비공개 `papers` Storage bucket
- PDF 업로드/읽기/삭제 Storage 정책
- 하이라이트 Realtime 등록

성공 후 선택적으로 `app/supabase/verify_install.sql`을 실행하여 설치 상태를 확인합니다.

## 2. Supabase API 값 복사

Supabase **Project Settings → API**에서 다음 두 값을 확인합니다.

- Project URL
- Publishable key (`sb_publishable_...`)

> `service_role`, secret key, database password는 웹앱에 넣으면 안 됩니다.

로컬 테스트를 하려면 `app/.env.example`을 `app/.env.local`로 복사하고 값을 채웁니다.

```env
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

## 3. Vercel 배포

### 방법 A — GitHub 권장

1. `app/` 내용을 새 GitHub repository에 올립니다.
2. Vercel → Add New Project에서 repository를 Import합니다.
3. Environment Variables에 아래 두 값을 추가합니다.
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
4. Deploy 합니다.

### 방법 B — Vercel Drop

`app/` 폴더를 Vercel의 Production Drop 영역에 드래그합니다. 환경변수는 해당 Vercel 프로젝트 Settings에 먼저 등록합니다.

배포 후 예:

```text
https://your-papertogether.vercel.app
```

## 4. Authentication URL 설정

Supabase → **Authentication → URL Configuration**

`Site URL`:

```text
https://your-papertogether.vercel.app
```

`Redirect URLs`:

```text
https://your-papertogether.vercel.app/**
```

독립 도메인을 나중에 연결했다면 이 두 곳도 새 도메인으로 업데이트합니다.

Email/Password provider를 활성화합니다. 이메일 확인을 사용하는 경우 이 URL 설정이 틀리면 confirmation link가 잘못된 주소로 이동합니다.

## 5. 첫 교수자 계정 만들기

PaperTogether 화면에서 일반 회원가입을 합니다. 신규 계정은 보안상 항상 `student`로 생성됩니다.

그 다음 `app/supabase/bootstrap_instructor.sql`의

```sql
'YOUR_EMAIL@example.com'
```

을 실제 교수자 이메일로 바꾼 뒤 Supabase SQL Editor에서 실행합니다.

로그아웃 → 다시 로그인하면 상단에 `수업 관리`가 나타납니다.

추가 교수자를 만들 때도 같은 방식으로 해당 계정의 `profiles.role`을 `instructor`로 변경합니다.

## 6. 첫 수업 만들기

교수자 로그인 → **수업 관리**

1. 수업명과 학기 입력
2. `새 수업 개설`
3. 자동으로 생성된 8자리 참여코드 확인
4. Week 생성
5. 공개일/마감일 필요 시 설정
6. PDF 업로드

PDF Storage 경로는 앱이 자동으로 `<week_uuid>/<filename.pdf>` 형식으로 만듭니다.

## 7. 학생 참여

학생은 자기 계정으로 로그인한 뒤 교수자에게 받은 수업 참여코드를 입력합니다.

각 수업에는 서로 다른 코드가 있으므로, 학생은 코드가 없는 다른 수업에 자동 등록되지 않습니다.

## 8. 공개일과 마감일

- 공개 전: 학생은 Week/논문 정보를 볼 수 있지만 PDF는 열 수 없습니다.
- 공개 후: PDF 읽기 및 공동주석 가능
- 마감 후: 학생은 PDF와 기존 주석을 읽을 수 있지만 새 주석/답글 작성, 수정, 삭제는 제한됩니다.
- 교수자: 마감 후에도 관리 가능

## 9. 백업

교수자 `토론 준비`에서 수업 단위로:

- 전체 JSON 백업
- 수강생 CSV
- 주석 CSV
- 답글 CSV
- 읽기 기록 CSV

를 받을 수 있습니다.

학기 종료 시 JSON과 CSV를 모두 백업하는 것을 권장합니다.

## 10. 업데이트

직접 수정한 버전은 GitHub에서 버전 관리하는 것을 권장합니다. DB schema를 변경할 때는 기존 데이터를 삭제하지 말고 migration SQL을 별도로 관리하세요.

## 개인정보·기관 정책

학생 이름, 이메일 기반 계정, 읽기 활동, 주석이 저장될 수 있습니다. 실제 수업에 사용하기 전에 소속 대학의 개인정보 보호·교육정보시스템·IRB/연구윤리 규정을 확인하세요. 연구데이터로 이용하려면 수업 운영 목적의 이용과 연구 목적의 이용을 구분하고 필요한 동의 및 승인 절차를 따르세요.
