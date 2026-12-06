# Backups

The shop's data (products, stock, sales, customers, suppliers, staff) lives in
MongoDB. Back it up every day and keep a copy away from the shop PC.

## Make a backup

Run from the project folder. The app can keep running.

```bash
pnpm --filter backend backup
# [backup] Saved 5321 documents from 18 collections to C:\GroceryPOS\backend\backups\backup-2026-12-06T17-00-00-000Z
```

- Each backup is a folder named after the time it was made (UTC), for example
  `backup-2026-12-06T17-00-00-000Z`.
- Inside: one `<collection>.json` file per collection (one MongoDB Extended
  JSON document per line) and a `manifest.json` with the time, database name,
  document counts and app version.
- All collections are read from the same moment, so sales and stock match.
- Sign-in sessions and password reset tokens are not backed up. They are
  short-lived secrets.
- After a backup, older backup folders beyond `BACKUP_KEEP` are deleted. Only
  `backup-*` folders inside `BACKUP_DIR` are ever deleted.

Settings in `backend/.env` (see `backend/.env.example`):

| Variable | Default | Meaning |
|---|---|---|
| `BACKUP_DIR` | `backups` | Backup folder. A relative path is inside `backend/`. |
| `BACKUP_KEEP` | `14` | How many backups to keep. |

## Keep backups private

A backup holds staff password hashes, customer names, phone numbers and credit
balances, and all sales. Treat it like the shop's cash book:

- On Linux and macOS the backup folder and files are readable by their owner
  only. Windows ignores these permissions, so keep the backup folder inside
  your own user folder, and do not share the PC account.
- Copy backups off the PC (see below) to a place only you can open: a cloud
  folder in your own account with two-step sign-in, or a USB drive encrypted
  with BitLocker (right-click the drive, "Turn on BitLocker").
- Never email a backup or put it in a shared folder. `backups/` is git-ignored.

## Restore a backup

A restore **deletes all current data** and replaces it with the backup.

1. Stop the API, so no sale is written during the restore.
2. Look at the plan (nothing changes without `--yes`):

   ```bash
   pnpm --filter backend restore "C:\GroceryPOS\backend\backups\backup-2026-12-06T17-00-00-000Z"
   ```

   It prints the backup's time, the target database, the current document
   counts that will be deleted and the counts that will be restored.
3. Restore:

   ```bash
   pnpm --filter backend restore "C:\GroceryPOS\backend\backups\backup-2026-12-06T17-00-00-000Z" --yes
   ```

4. Start the API again, sign in again, and check a few recent sales and stock
   levels.

What the restore does, in order:

1. Reads every file in the backup and checks the document counts against
   `manifest.json`. A damaged backup stops here, with nothing changed.
2. Saves the current data as a new backup in `BACKUP_DIR` (old backups are
   not pruned at this step), so a wrong restore can be undone. Add
   `--no-backup` to skip this.
3. Drops every collection and inserts the documents from the backup.
4. Rebuilds the indexes from the app's models.
5. Signs everyone out, so every user must sign in again.

Extra flags it may ask for:

| Flag | When |
|---|---|
| `--force-production` | `NODE_ENV=production` in `backend/.env` |
| `--force-database` | The backup came from a database with another name (see the plan's "Made at ... from database" and "Target" lines) |
| `--no-backup` | Skip the backup of the current data before restoring |

## Daily backup with Windows Task Scheduler

1. Create `C:\GroceryPOS\backup.cmd` (change the path to your project folder):

   ```bat
   @echo off
   cd /d C:\GroceryPOS\backend
   node --env-file-if-exists=.env scripts\backup.js >> C:\GroceryPOS\backup-log.txt 2>&1
   ```

2. Schedule it every day at 21:00 (Command Prompt):

   ```bat
   schtasks /Create /TN "Grocery POS backup" /TR "C:\GroceryPOS\backup.cmd" /SC DAILY /ST 21:00
   ```

3. Test it now and check the result:

   ```bat
   schtasks /Run /TN "Grocery POS backup"
   type C:\GroceryPOS\backup-log.txt
   ```

The task runs while the user is signed in. To run it when nobody is signed in,
open Task Scheduler, find "Grocery POS backup" and choose "Run whether user is
logged on or not". Pick a time when the PC is on and MongoDB is running.

## Keep a copy off the PC

A backup on the same disk does not help if the disk fails or the PC is stolen.

- **Cloud folder:** set `BACKUP_DIR` to a OneDrive or Google Drive sync
  folder, for example `BACKUP_DIR=C:\Users\Shop\OneDrive\POS-backups`. The
  sync app uploads every new backup.
- **USB drive:** copy the backups once a week (drive `E:` here):

  ```bat
  robocopy "C:\GroceryPOS\backend\backups" "E:\POS-backups" /E
  ```

  Delete old folders on the USB drive yourself when it gets full.

## Test a restore

A backup is only proven when it has been restored. Once before going live, and
then every few months, restore the newest backup on another PC (or a second
database) and check that sales, stock and customers are there. See the
[go-live checklist](GO-LIVE.md#restore-drill).
