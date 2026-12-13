# Registration and completed history: release gate

Base: 7fa05604d134f9b475b1dfc4199187cd2072ac16. Review one canonical
forward file, 20261213185400_registration_integrated_counter_compatibility.sql,
SHA-256 b8bb657985d3000e1e266396ddb4a3e0997c9dd86637edee06e82afa3122337c.
The exact tested SQL is one transaction; there are no intermediate
commits or separate steps for the component source versions.

This file supersedes the five unapplied integrated source files only for
this release. Keep their hashes in the review inventory, do not apply
or register them separately. Keep the historical #360 migration
20261212104000 and the exact old 75-assertion regression in the source
history. The existing operational #360 provider ledger alias is
20261213180038. Do not run the #360 migration again.

## Before a release
- Require the exact independent review, pinned CI and protected exact
  staff preview, including preexisting drafts, actual save/readback,
  both waiting buckets, roles and rollback while a newer tab remains.
- Verify catalog signatures, staff role/scope and the approved ledger
  using read-only metadata. Confirm the official provider method applies
  this exact file once, atomically, and records one generated ledger
  alias. Bind that observed alias back to this source filename,
  content hash and release head. The provider alias is not assigned by
  the local filename and is not yet verified.
- Proceed only with the exact approval and a confirmed provider receipt.
  After an ambiguous request do not rerun. Compare the live read-only
  catalog and ledger, and reconcile one missing alias only under the
  approved official procedure. Do not create aliases for component
  versions and do not run a broad migration push.
- Only after the compatible SQL and fresh schema cache are confirmed,
  bring up the exact staff web candidate. Do not force refresh.

## Rollback expectation
Revert the web to the preceding known release and retain both V2 readers
and guarded writes for already-open tabs. The stored result, attempt
counter and legacy waiting facts must remain. No forced refresh,
draft deletion or destructive SQL drops.

Separate local rollback/no-tabs rehearsal, schema reinstallation and
read-only ledger evidence are pinned in standalone review commit
912bf841e60bf9dc6bb94a26b07bc0c421892cd2. Those no-tabs fixtures are not
an operational down migration, are not called by CI, and must never be
used to infer that operating browsers have drained. No release approval
is implied by this note.
