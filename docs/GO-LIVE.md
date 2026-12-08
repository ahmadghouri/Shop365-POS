# Go-live checklist

A checklist for the shop owner before the POS takes real sales. Tick each box
when it is done. Ask your developer for help with the technical steps.

## The PC and the server

- [ ] One PC is used only for the POS (no games, no personal browsing).
- [ ] The POS starts by itself when the PC is switched on. Options:
  - Windows Task Scheduler, a task "At log on" that starts the API.
  - A Windows service with NSSM or pm2, so it runs even before anyone signs in.
- [ ] MongoDB runs as a Windows service and as a replica set (`rs0`). The
      API refuses to start without one (see the README, MongoDB section).
- [ ] The PC and the router are on a UPS, so a power cut does not stop a sale
      half way.
- [ ] Windows updates are set to install outside shop hours.

## Security

- [ ] Every seeded password is changed (admin, manager and cashier). The
      example passwords in `backend/.env.example` must never be used in the shop.
- [ ] `JWT_ACCESS_SECRET` in `backend/.env` is a new long random value
      (the command to make one is in `backend/.env.example`).
- [ ] `NODE_ENV=production` is set in `backend/.env`. The API then refuses
      to start with unsafe settings: it needs SMTP email settings
      (`EMAIL_TRANSPORT=smtp`, `SMTP_HOST`) for password reset emails, and
      secure cookies.
- [ ] The POS is opened only on the PC itself (`localhost`), or over HTTPS
      when other PCs on the shop network use it (secure cookies do not work
      over plain HTTP on the network).
- [ ] Every staff member has their own account (Staff page). Nobody shares a
      login, so the audit log shows who did what.
- [ ] Staff who leave are deactivated the same day.
- [ ] Backups (they hold password hashes and customer data) are copied only
      to a private place: your own cloud account or a BitLocker USB drive.

## Shop setup

- [ ] **Settings:** shop name, phone, address, receipt footer, cashier
      discount limit, time zone.
- [ ] **Categories** are created.
- [ ] **Products** are added with sale units, prices and barcodes. Print
      labels for products that have no maker's barcode.
- [ ] **Opening stock** is entered for the warehouse and the shop, with expiry
      dates for items that expire.
- [ ] **Suppliers** are added with their opening balances (what you owe them).
- [ ] **Customers** who buy on credit (khata) are added with a credit limit
      (Customers page). A limit of 0 means no credit.
- [ ] The demo data (`seed:demo`) is NOT in the shop database. Start from an
      empty database.

## Hardware tests

- [ ] **Barcode scanner:** it types the code and then presses Enter (the
      "Enter suffix"). Scan a product on the Point of sale page and check that
      it lands in the cart.
- [ ] **Receipt printer (80 mm):** in the browser print dialog choose the
      receipt printer, paper size 80 mm (or the printer's roll size), margins
      None, scale 100%. Print a test receipt and check that nothing is cut off.
- [ ] **Label printer (50 mm labels):** print a barcode label and scan it back.
- [ ] **Weighing scale:** labels use prefix 27, then the 5-digit product scale
      code, then the weight in grams (5 digits). Turn it on and match the
      format in Settings → Scale barcodes, then scan a scale label at the till.
- [ ] **Cash drawer:** most drawers plug into the receipt printer and open
      when a receipt prints (a setting in the printer driver). Print a
      receipt and check that the drawer opens.

## Offline till

- [ ] The POS is served over HTTPS with a real certificate (for example
      Let's Encrypt). Without HTTPS the browser does not install the offline
      part, and the till cannot open when the internet is down.
- [ ] Each till PC uses one browser for the POS, never a private (incognito)
      window. Open Point of sale online every day, so the till has today's
      prices and a saved sign-in (it lasts 24 hours).
- [ ] Nobody clears the browser's history or site data on a till. That deletes
      bills that are still waiting to sync.
- [ ] Staff know not to sign out while offline (nobody can sign in again until
      the internet is back), and that each person must sign in online to send
      their own offline bills.
- [ ] Test it: open Point of sale online, unplug the router, reload the page,
      sell one item for cash, plug the router back in and check on the Sales
      page that the temporary slip became an INV- invoice.

## Manager permissions

- [ ] For each manager, open the Staff page and review their permissions. Turn
      off anything they do not need.

## Daily routine

- [ ] **Open Point of sale** and sell. There is no shift to open or close.
- [ ] **Before closing,** each till shows no "to sync" button. If it does, the
      cashier signs in online and presses Sync now.
- [ ] **Check the backup:** the newest folder in the backup folder has today's
      date, and the copy reached the USB drive or cloud folder. See
      [docs/BACKUP.md](BACKUP.md).

## Trial run

- [ ] For 1 to 2 weeks, run the POS next to the old system (or the paper
      register).
- [ ] Every day, compare the totals: sales, cash in the drawer, and credit
      given. Fix the cause of any difference before you stop the old system.

## Weekly

- [ ] Count the stock of a few categories and post the count (Inventory →
      Stock counts). Rotate the categories so every one is counted each month.
- [ ] Review the audit log (Admin → Audit log) for voids, returns, price
      changes and stock adjustments.
- [ ] Review margins and dead stock (Reports page), and the Expiry and Reorder
      pages.
- [ ] Copy the backups to the USB drive if you do not use a cloud folder.

## Restore drill

- [ ] Before going live, restore a backup on another PC and check that sales,
      stock and customers are there. This proves the backups work. Repeat
      every few months.

## Commands

Run from the project folder:

```bash
pnpm --filter backend backup                          # make a backup now
pnpm --filter backend restore "<backup folder>"       # show what a restore would replace
pnpm --filter backend restore "<backup folder>" --yes # replace all data with the backup
```

Daily scheduling, the USB and cloud copy, and the full restore steps are in
[docs/BACKUP.md](BACKUP.md).
