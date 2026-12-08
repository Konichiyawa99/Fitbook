# Supabase setup

## 1. Create the database

In Supabase, open **SQL Editor**, create a query, paste in `supabase-schema.sql`, and run it.

**This script is destructive:** its cleanup section drops the listed existing tables and related data before recreating them. It also removes some earlier schema tables. Back up anything you need before running it.

Then run `supabase-member-dashboard.sql`. This second script is repeatable and preserves existing records. If you already ran the base schema, run only the dashboard migration—do not rerun the destructive base script.

Run `supabase-equipment-migration.sql` to add category, price and photo fields to `tbl_equipment` and create the `equipment-images` storage bucket. It is repeatable and preserves existing equipment.

Run `supabase-trainer-migration.sql` to add trainer photo, specialties and personal-detail fields, let trainers edit their own employee row, and update `vw_trainer_public`. It is repeatable and preserves existing trainers. Re-run it whenever it is updated (it now also adds the bio, rating, working days and shift fields).

Run `supabase-feedback-migration.sql` as well to add rating, target, and review-status fields to `tbl_feedback`. It is repeatable and preserves existing feedback.

## 2. Configure the website

In **Project Settings → API**, copy the Project URL and the public publishable key (or legacy `anon` key) into `supabase-config.js`:

```js
window.GTG_SUPABASE_CONFIG = {
  url: 'https://YOUR_PROJECT_ID.supabase.co',
  anonKey: 'YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY'
};
```

Only use the public key in this browser file. Never put a `service_role` or secret key here.

Serve the site over HTTP (for example, with VS Code Live Server); Supabase Auth will not work reliably from a `file://` URL. In **Authentication → URL Configuration**, set the site URL and add your local/deployed URLs to the redirect allow list.

## 3. Create an owner or admin account

Sign up using the site. New signups are assigned the `Member` role by the database trigger. In Supabase SQL Editor, promote your account using its email:

```sql
update public.tbl_user
set usertypeid = (
  select usertypeid from public.tbl_usertype where typename = 'Owner'
)
where lower(email) = lower('you@example.com');
```

Use `Admin` instead of `Owner` if appropriate. The class editor requires one of these roles; its database policies remain the authority for writes.

## Current integration scope

The member profile editor saves personal details to the signed-in member row. The repeatable member-dashboard migration adds the birthdate field and configures the public `profile-images` storage bucket with upload access limited to each member's own folder. Run this migration before using profile photo uploads.

Supabase Auth is used for sign-up, sign-in, role checks, and sign-out. Registration first and last names populate the member profile and dashboard; the repeatable dashboard migration also fills missing names on existing member rows. The member dashboard reads the signed-in member profile, schedules, attendance, payments, and announcements from Supabase. Member feedback is saved to `tbl_feedback` and shown on the owner and admin feedback summaries. Admin announcements are saved in Supabase; the class editor and member-facing class list use `tbl_ClassCategory` and its added catalog fields. The Equipment pages (owner management and the member Equipment list) read and write `tbl_equipment`. The member Trainers page reads `vw_trainer_public`, and the trainer Edit Profile page reads and writes the signed-in trainer's `tbl_employee` row (trainers cannot change their own specialties). The owner and admin Trainer Management pages create, edit and delete trainers (`tbl_employee` + `tbl_trainer`), upload trainer photos to the `profile-images` bucket, and link a trainer's login by email (giving it the Trainer role). Trainer absence requests are still read from browser storage until the trainer Availability page is connected. Other site workflows have not been migrated from their existing browser storage yet. Empty database records now display empty states rather than demo data.
