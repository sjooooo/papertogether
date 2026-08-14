# Security Notes

- Treat Supabase RLS policies as the authorization boundary.
- Never expose `service_role`, secret keys, database passwords, or JWT signing secrets to the browser.
- The included browser client intentionally fails if the two public environment variables are absent; it contains no fallback project credentials.
- New users are students. Instructor promotion requires an administrator SQL action.
- PDFs use a private Storage bucket.
- Before institutional deployment, review retention, privacy, accessibility, and local educational-data requirements.
- If you discover a security issue in a public fork, report it privately to that fork's maintainer before publishing exploit details.
