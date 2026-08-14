# PaperTogether Open Source v1.0

**Read together, mark the evidence, and discuss: A paper seminar.**

PaperTogether is a self-hosted collaborative academic reading and annotation platform for university seminars. Each installation uses the installer's own **Supabase** project and **Vercel** deployment, so course data is not shared with other PaperTogether installations.

## Included

- Multi-course management with a different enrollment code for each course
- Week-by-week reading lists and PDF upload
- Release dates and annotation deadlines
- PDF text highlighting and collaborative comments/replies
- Annotation types: Question, Critique, Support, Key Claim, General Comment
- Per-user pastel highlight colors and two-way PDF/comment navigation
- Instructor discussion-preparation view
- Student participation and reading-time summaries
- CSV/JSON backup and export
- Course/student/week/paper management with destructive-action safeguards
- Responsive desktop/tablet/mobile UI
- Supabase RLS and private Storage policies

## Repository Layout

```text
papertogether/
├─ app/
├─ components/
├─ lib/
├─ supabase/
│  ├─ schema.sql
│  ├─ bootstrap_instructor.sql
│  └─ verify_install.sql
├─ docs/
│  ├─ INSTALL_KO.md
│  ├─ ARCHITECTURE.md
│  └─ TROUBLESHOOTING_KO.md
├─ .env.example
├─ CONTRIBUTING.md
├─ CITATION.cff
├─ SECURITY.md
├─ LICENSE
└─ README.md
```

## Quick Start

1. Create a new Supabase project.
2. In **SQL Editor**, run `supabase/schema.sql`.
3. In **Authentication**, enable Email/Password sign-in.
4. Copy `.env.example` to `.env.local` and fill in the project's URL and **publishable key**.
5. Deploy this repository to Vercel and add the same environment variables there.
6. Set Supabase **Authentication → URL Configuration → Site URL** to the production Vercel URL, and add `https://YOUR_DOMAIN/**` as a Redirect URL.
7. Sign up your first account.
8. Run `supabase/bootstrap_instructor.sql` after replacing the example email.
9. Sign out/in. `수업 관리` is now available to that account.

For a detailed Korean guide, see **`docs/INSTALL_KO.md`**.

## Security

- Never put a Supabase `service_role` or secret key in `NEXT_PUBLIC_*` variables.
- Use only the Supabase **publishable key** in the browser.
- PDFs are stored in a **private** `papers` bucket.
- RLS separates courses and enforces annotation release/deadline rules.
- New accounts are students by default. Instructor promotion is an administrator action.

## Contributing

Issues and pull requests are welcome. See `CONTRIBUTING.md`.

## Citation

Academic users can cite the software using `CITATION.cff`.

## License

MIT. See `LICENSE`.

## Version

Open Source v1.0, packaged from the PaperTogether v26 application line.
