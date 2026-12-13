# Registration and completed history: two-phase database gate

Registration was prepared from 7fa05604d134f9b475b1dfc4199187cd2072ac16
and integrated with main 3d5e493fdae47daf74dd91a8310776bf64b81a8b.
The canonical replay manifest keeps every historical Desk migration and
its byte pin unchanged. Its sorted order places the two registration
files before the later passive Desk retention prerequisite. That ordering
is for isolated replay, not authorization to apply any Desk SQL. The
two exact registration files must be applied in this order and never
replayed:

1. 20261213185400_registration_integrated_counter_compatibility.sql
   SHA-256 433442c3f07d952415c3f7fb013c6dacae02b58889e8904d4c04cd643146d82e.
   One atomic forward transaction installs the compatible V1/V2
   behaviors. It pins the exact validated predecessor CHECKs and the
   exact new pending CHECKs; the latter enforce every new write.
2. 20261213190014_registration_integrated_saved_facts_validation.sql
   SHA-256 014f55f56e06d399fca1c9e4c12bd2c4d61bc3bdf6919b387c0554f096a3b4b8.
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
