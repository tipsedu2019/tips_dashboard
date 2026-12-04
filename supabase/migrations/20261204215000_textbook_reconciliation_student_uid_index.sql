-- Exact UID lookups for the manually initiated textbook reconciliation.
-- Non-unique on purpose: ambiguous historical numbers must not auto-match.
set local lock_timeout = '2s';
set local statement_timeout = '10s';
create index students_textbook_reconciliation_uid_idx on public.students (uid);
