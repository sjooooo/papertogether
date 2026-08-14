# Contributing to PaperTogether

Contributions are welcome through GitHub Issues and Pull Requests.

## Before contributing

1. Do not include student data, course data, PDF files, credentials, or private URLs in issues, commits, screenshots, or test fixtures.
2. Never commit `.env`, `.env.local`, Supabase secret/service-role keys, database passwords, or JWT secrets.
3. Use placeholder accounts and synthetic data in examples.
4. For security vulnerabilities, follow `SECURITY.md` rather than opening a public exploit report.

## Development workflow

1. Fork the repository.
2. Create a feature branch.
3. Copy `.env.example` to `.env.local` and point it to your own Supabase test project.
4. Run `supabase/schema.sql` in that test project.
5. Install dependencies with `npm install`.
6. Run locally with `npm run dev`.
7. Test both instructor and student flows before opening a pull request.

## Pull requests

Describe what changed, why it changed, and how you tested it. Database changes should be documented clearly and should avoid destructive migrations unless absolutely necessary.
