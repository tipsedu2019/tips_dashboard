# Registration and completed history: two-phase database gate

Base is 7fa05604d134f9b475b1dfc4199187cd2072ac16. The two exact
canonical local files must be applied in this order and never replayed:

1. 20261213185400_registration_integrated_counter_compatibility.sql
   SHA-256 e454ecdaffabe74380af0a66ddfb8583956cba24fb42816babbc0147245382d9.
   One atomic forward transaction installs the compatible V1/V2
   behaviors. It pins the exact validated predecessor CHECKs and the
   exact new pending CHECKs; the latter enforce every new write.
2. 20261213190014_registration_integrated_saved_facts_validation.sql
   SHA-256 f8bf96e5e6ec86ad7171a4afa8cf960bd8604536e7fffb9bd6c4eed159f46548.
   Separate mandatory low-lock validation of precisely those two CHECKs.
   No newer web deploy, opt-in, or approval before both phases are
   confirmed and their validated metadata and protected workflow pass.

The old workflow CHECK permits a subset of the new status values; the
old consultation CHECK requires a parent for any visit, a subset of
the new valid visit shapes. The forward file requires both exact old
definitions and validation flags before replacement. Phase 1 defers
scans of those two workflow/consultation CHECKs only. It still takes
ACCESS EXCLUSIVE DDL locks, and adding the two inline validated bigint
CHECKs may scan existing level-test attempts while that lock is held;
the metadata-only column default does not rule out a CHECK scan.
Phase 2 validates the two deferred checks under ShareUpdateExclusiveLock
without changing stored facts, result writers or scope. It still reads
the affected tables and consumes I/O. The isolated full regression
deliberately fails its validation
assertion during the pending phase, so the pending phase cannot meet
the release gate.

These two files replace the five unapplied historical component files
for operational execution only. Do not apply those originals or
fabricate aliases for them. Keep the historical #360 file
20261212104000 and exact old 75-assertion regression in source history.
The existing #360 provider ledger alias is 20261213180038. Do not
replay or mutate either #360 historical identifier.

## Before any release

Require exact independent review, required same-head CI, protected
same-head staff previews, and pre/post deployment checks. Include
originally open tabs with unsaved drafts, both waiting categories,
actual saves and independent reads, role scope, and web-only rollback.
Use the official provider workflow only when the two generated ledger
aliases, transaction semantics and status verification are approved.
The candidate filenames are not the provider-generated aliases.
Record each observed alias against its original SHA, order and
terminal metadata. No broad migration push or repeated apply request.

Before choosing a low-traffic execution window, read authorized
relation sizes, estimated live row counts and current lock contention
with the companion metadata-only preflight. Never extrapolate
synthetic timings to production. If attempts are larger/busier than
the reviewed envelope or staff cannot tolerate possible DDL waits,
stop and choose a reviewed quieter window or a separately tested
migration plan. Preserve the exact lock/statement timeouts; a single
timeout is not permission to bypass protections.

After any ambiguous response, inspect authorized read-only catalog and
ledger metadata. If phase 1 landed while phase 2 failed, keep the older
web operating, both compatible V1/V2 definitions and facts untouched,
and neither reapply nor guess a ledger result. Resolve the actual
provider state before any explicitly approved retry or reconciliation.
If both phases land, verify the exact schema cache and staff gates
before releasing the newer web.

## Immediate rollback

Web-only to the preceding known approved web. Keep V2 readers, guarded
writes, revision markers and all stored facts for already-open browsers.
Do not force-refresh, erase unsaved drafts, or schedule SQL removals.
An isolated browser test cannot demonstrate operating browser drain.

Separate disconnected no-tabs reader drop/reinstall scripts are local
verification assets only, never an operational down migration.
