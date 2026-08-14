# Architecture

```text
Browser
  │
  ├── Next.js / React (Vercel)
  │     ├── PDF viewer + text selection
  │     ├── course/week/paper management
  │     ├── annotation UI
  │     └── statistics / exports
  │
  └── Supabase
        ├── Auth
        ├── PostgreSQL
        │     profiles
        │     courses → weeks → papers
        │     enrollments
        │     highlights → replies
        │     reading_activity
        ├── Row Level Security
        └── private Storage bucket: papers
```

## Tenancy model

A single installation may contain multiple courses. `enrollments.course_id` separates membership. Each course has its own random participation code. Access helper functions are `SECURITY DEFINER` functions under the `private` schema to avoid recursive RLS checks.

## PDF access

Storage objects live at:

```text
<week_uuid>/<filename.pdf>
```

The Storage SELECT policy derives the week from the first path segment. Instructors can always read their course PDFs. Students can read only after `weeks.opens_at`.

## Annotation deadline

`private.can_edit_paper_annotation()` allows instructors, or enrolled users during the week window:

```text
opens_at <= now() <= due_at
```

Null boundaries mean no limit on that side.

## Client credentials

The browser receives only:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`

RLS is therefore the enforcement boundary. Do not expose a service-role/secret key.
