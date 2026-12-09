# Examples

Every value in these files is copied from `data/referral-credit-export-2026-08-to-10.csv`. `test/docs-audit.test.ts` fails if any referral ID, Stripe ID, card fingerprint, device ID, IP or email quoted here is missing from the CSV.

| File | Records | Rule | Decision |
|---|---|---|---|
| [REF-00004-and-REF-00024-card-fingerprint.md](REF-00004-and-REF-00024-card-fingerprint.md) | REF-00004, REF-00024 (control REF-00034) | 01 | DENY |
| [REF-00008-and-REF-00028-stripe-customer.md](REF-00008-and-REF-00028-stripe-customer.md) | REF-00008, REF-00028 (control REF-00018) | 02 | HOLD until verified, then DENY |
| [REF-00020-every-signal.md](REF-00020-every-signal.md) | REF-00020 | 01–06 | DENY |
| [REF-00012-and-REF-00032-billing-email.md](REF-00012-and-REF-00032-billing-email.md) | REF-00012, REF-00032 | 03 | HOLD |
| [REF-00016-and-REF-00036-device.md](REF-00016-and-REF-00036-device.md) | REF-00016, REF-00036 (control REF-00026) | 04 | HOLD |
| [classification-report.md](classification-report.md) | All 40 (generated) | all | — |
