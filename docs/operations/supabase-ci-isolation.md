# Supabase CI isolation

`supabase-db-push.yml` validates migrations on an ephemeral local database after
main updates. It no longer links to the hosted project, runs hosted pgTAP, pushes
production migrations, or reads production credentials. `workflow_dispatch`
uses the same isolated validation. Production schema changes require a separate
reviewed release procedure.

## 운영 DB 반영 확인

마이그레이션을 포함한 변경은 운영 웹 배포가 성공하더라도 운영 DB 반영이
확인되기 전에는 배포 완료로 기록하지 않는다. `main`의 격리 CI나 Preview가
통과해도 운영 스키마가 바뀌었다는 뜻이 아니다.

1. 병합 전 PR에 적용할 SQL 파일·순서, 운영 적용 담당자, 승인 범위와
   웹/DB 배포 순서를 기록한다. 어느 쪽이 먼저 배포돼도 되는지 확인하고,
   호환되지 않으면 운영자가 순서를 조율한다.
2. 운영 적용은 승인받은 파일만 기존 배포 절차로 실행한다. 적용 전 병합본과
   파일 해시 및 운영 선행 조건을 대조한다. 별도 트랜잭션 중 하나라도 실패하면
   어느 파일까지 반영됐는지 확인하고, 완료 처리나 일괄 재실행은 하지 않는다.
3. 적용 뒤 운영 DB의 마이그레이션 이력과 실제 변경 대상(예: RPC 연결,
   제약 검증 여부)을 모두 읽기 전용으로 확인한다. 이력 값이 파일명과
   다른 방식으로 부여되면 두 식별자의 대응을 남긴다.
4. 정확한 웹 배포 커밋과 DB 확인 결과를 연결한 뒤, 지정 운영자가 원래
   업무 여정을 확인한다. `격리 CI 통과` / `웹 배포` / `운영 DB 반영` /
   `운영 여정 확인`을 별개로 기록하고 미확인은 그대로 둔다.

The main static job runs before database validation. PRs retain the required
`free-tier-guardrails`, `supabase-sql-review`, and `supabase-schema-contract`
checks. The main and PR database jobs use the same pinned Supabase CLI and run
the original 77 SQL suites and 12 DTO/concurrency probes, plus four regression
suites from the already-deployed past-state and timetable corrections.

Offline runner and transactional-builder cases remain in the static preflight.
The ten PostgreSQL fixture cases run as a mandatory, unskipped check after the
full schema validation in that same job. They reuse the pinned CLI's cached
`public.ecr.aws/supabase/postgres:17.6.1.159` image with `--pull=never`, rather
than making a second registry request on another runner. The fixture harness
requires all ten exact test names and ten actual passing TAP results, with no
skips, omissions or duplicate results. Each fixture uses `network none`, an
owned container label and checked cleanup; no repository SQL or assertion is
removed by the offline/runtime split.

The runner retains baseline catalog parity, smoke tests, local migration lint,
ACL/permission/domain assertions and the existing read-only postdeploy contract.
It additionally builds the registration and agent-calendar transactional
preflights from the actual local migration ledger and the verified forward SQL.
Both execute before forward application; the native ledger and transactional
schema fingerprint must match their preflight values after rollback. The same
forward bytes are then applied normally and the full selected suites execute.

Migration counts describe different evidence:

- The reviewed reduced dashboard baseline represents 215 historical versions.
- Seven shared English/worksheet history files remain exact-hash checked
  historical mirrors; this baseline does not replay their schemas.
- All 140 final forward migrations are hash checked and replayed locally.
- The local native ledger contains seven real test fixture migrations and 140
  forwards, totaling 147. It is never populated with a fabricated 362-row
  production ledger.

The database starts without repository SQL on a uniquely owned Docker internal
bridge. Ownership, exclusive attachment, disabled IPv6, localhost access and
absence of a default route are checked before staging the baseline. Internal
networks may expose an empty publication array or a concrete empty publication
object. Only these verified forms can use an owned localhost relay, after fresh
network/route checks and localhost database readiness. Missing or invalid maps
do not authorize a relay. Startup probes share the existing deadline and abort
signal; final boundary checks run again before repository SQL. The relay can
reach only the owned container's localhost through Docker exec. The DB
receives no Docker socket mount. Child processes inherit only PATH, locale and
disabled telemetry; probes receive only the checked local URL and a test nonce.
Cleanup stops the exact project without backups, closes owned relay sessions,
removes the owned network and removes its temporary directory. Cleanup failures
fail successful runs.

CI checks reject production secret references, linked commands, DB push, missing
or changed test inventories, mutable actions, missing verification flags and
error-ignoring paths. SQL immutability, quarantine and postdeploy predicates
remain independently enforced.

Git integration still triggers Vercel preview builds for branches and production
builds for main. This workflow change does not alter Vercel settings, application
permissions or deployed class data. A passing local/CI contract is separate
from production deployment and browser evidence.
