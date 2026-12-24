# Phase-2 Design: Automated Google Drive Backup

> **Important Security Rule:** Never embed Google OAuth client secrets or long-lived refresh tokens inside frontend React/Vite code or `VITE_` environment variables.

## Recommended Safe Architecture

1. **Manual Download (Available Today)**
   - Administrators export a validated `ASWJ_MAKTAB_BACKUP_V2` JSON bundle (including embedded student photos, record counts, and checksum) from **Settings → Backup & Restore**.
   - Upload the file manually to a private, restricted Google Drive folder owned by the Maktab administration account.

2. **Automated Phase-2 Google Drive Upload (Optional Future Upgrade)**
   - Create a Google Cloud project and enable **Google Drive API**.
   - Configure an **OAuth 2.0 Web Application** with the least-privilege scope: `https://www.googleapis.com/auth/drive.file` (limits access strictly to files created by the app).
   - Store the OAuth `client_secret` and encrypted `refresh_token` **exclusively inside Supabase Edge Function Secrets** (`supabase secrets set`).
   - Implement a **Supabase Edge Function** (`backup-to-drive`) restricted to authenticated `super_admin` callers:
     1. Reads relational records and private `student-photos` objects server-side.
     2. Generates a checksummed backup archive.
     3. Uploads to the configured Drive folder ID using the server-held token.
     4. Writes an entry to `audit_logs` and updates `application_settings.last_backup_at`.

3. **Retention & Quarterly Restore Drill**
   - Retain **daily** backups for 14 days, **weekly** backups for 8 weeks, and **monthly** backups for 12 months.
   - Once per term, download the latest backup and run a **test restore** into a separate staging project or clean browser profile to verify student counts, photo links, fee balances, and merit list order match 100%.
