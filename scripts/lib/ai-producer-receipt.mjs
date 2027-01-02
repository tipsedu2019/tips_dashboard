// Source-owned attestation; raw producer DTOs remain byte-identical and private.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, lstat} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';
const ROOT=resolve(fileURLToPath(new URL('../..',import.meta.url)));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export const AI_PRODUCERS=Object.freeze({
 http:{path:'tests/probe-ai-agent-http-producer.mjs',prefix:'AI_HTTP_CAPTURE:',file:'http.json'},
 chat:{path:'tests/probe-ai-agent-chat-runtime-concurrency.mjs',prefix:'AI_CHAT_RUNTIME_CAPTURE:',file:'chat.json'},
});
export const AI_CONSUMERS=Object.freeze(['tests/ai-agent-http-producer-parity.test.mjs','tests/ai-agent-chat-runtime-parity.test.mjs']);
export const AI_CREDENTIAL_PREFIX=Object.freeze({migration:'20261003084048_ai_agent_scoped_credentials.sql',test:'supabase/tests/ai_agent_credentials_committed_prefix_test.sql'});
// Explicit import closure, including type-only imports and the VM-loaded issuer.
// No app/dependency/environment copy; packages resolve in the source checkout.
export const AI_SOURCE_CLOSURE=Object.freeze([
 'scripts/lib/ai-producer-receipt.mjs',
 'scripts/run-isolated-supabase-db-tests.mjs',
 'scripts/build-supabase-transactional-preflight.mjs',
 'scripts/isolated-db-loopback-relay.mjs',
 'scripts/generate-ai-agent-probe-runtime.mjs',
 'scripts/lib/ai-agent-probe-runtime.mjs',
 'scripts/fixtures/timetable-close-gateway-phases.sql',
 'tests/probe-timetable-close-proof-phases.mjs',
 AI_CREDENTIAL_PREFIX.test,
 'src/features/academic/timetable-conflicts.ts',
 'src/features/academic/timetable-placement-adapter.ts',
 'src/features/academic/timetable-plan-contract.ts',
 'src/features/academic/timetable-plan-interaction.ts',
 'src/features/academic/timetable-plan-model.ts',
 'src/features/academic/timetable-plan-placements.ts',
 'src/features/academic/timetable-plan-recovery.ts',
 'src/features/academic/timetable-plan-service.ts',
 'src/features/academic/timetable-subjects.ts',
 'tests/helpers/rpc-query-fixture.mjs',
 'tests/helpers/timetable-preset-lock-scope.mjs',
 'tests/helpers/timetable-preset-owned-consumer.mjs',
 'tests/probe-timetable-preset-owned-concurrency.mjs',
 'tests/probe-timetable-preset-owned-dto.mjs',
 'package.json','package-lock.json',
 'supabase/test-baselines/dashboard-free-tier-v1.manifest.json',
 'supabase/migrations/20261007135140_textbook_latest_count_read_aggregation.sql',
 'supabase/migrations/20261006080000_withdrawal_chat_last_lesson_wording.sql',
 'supabase/migrations/20261006090000_withdrawal_last_lesson_release.sql',
 'supabase/migrations/20261006091000_withdrawal_future_roster_boundary.sql',
 'supabase/migrations/20261007141548_withdrawal_completion_without_settlement.sql',
 'supabase/migrations/20261008113322_withdrawal_completion_optional_request_snapshot.sql',
 'supabase/migrations/20261012102015_withdrawal_immediate_completion.sql',
 'supabase/migrations/20261012155755_timetable_validation_date_reuse.sql',
 'supabase/migrations/20261013043948_class_close_gateway_noop_validation_reuse.sql',
 'supabase/migrations/20261013070534_timetable_reader_explicit_native_resolution.sql',
 'supabase/migrations/20261013193200_timetable_shared_validation_workset.sql',
 'supabase/migrations/20261014180000_timetable_validation_unchanged_inputs.sql',
 'supabase/migrations/20261014193500_legacy_context_binding_preparation.sql',
 'supabase/migrations/20261019100046_academic_calendar_move_atomic.sql',
 'supabase/migrations/20261020001626_word_retest_completed_failed_retry.sql',
 'supabase/migrations/20261020134458_timetable_optional_classroom_occupancy.sql',
 'supabase/migrations/20261021155723_class_lesson_input_policy.sql',
 'supabase/migrations/20261022015000_class_basic_info_input_policy.sql',
 'supabase/migrations/20261022041000_timetable_preset_owned_placements.sql',
 'supabase/migrations/20261022081000_class_public_memo.sql',
 'supabase/migrations/20261022133155_management_class_schedule_ownership.sql',
 'supabase/migrations/20261023091500_dashboard_operational_role_scope.sql',
 'supabase/migrations/20261026124608_makeup_legacy_canonical_render_bridge.sql',
 'supabase/migrations/20261027005334_teacher_own_request_workflow.sql',
 'supabase/migrations/20261027124217_makeup_subject_director_authority.sql',
 'supabase/migrations/20261027152314_class_schedule_month_summary.sql',
 'supabase/migrations/20261031120000_class_close_occupancy_release.sql',
 'supabase/migrations/20261103135120_makeup_seoul_time_projection.sql',
 'supabase/migrations/20261103170744_timetable_validation_per_date_inputs.sql',
 'supabase/migrations/20261105073151_dashboard_audit_predecessor_index_lookup.sql',
 'supabase/migrations/20261106015549_timetable_dated_diff_projection_reuse.sql',
 'supabase/migrations/20261106062342_makeup_legacy_pair_adoption.sql',
 'supabase/migrations/20261109015335_timetable_date_override_native_reader.sql',
 'supabase/rollbacks/20261109015335_timetable_date_override_native_reader.sql',
 'supabase/tests/timetable_date_override_native_reader_test.sql',
 'supabase/migrations/20261109122711_legacy_context_adoption_reuse.sql',
 'supabase/rollbacks/20261109122711_legacy_context_adoption_reuse.sql',
 'supabase/tests/legacy_context_adoption_reuse_test.sql',
 'supabase/migrations/20261110022947_legacy_adoption_pair_reuse.sql',
 'supabase/migrations/20261110095800_makeup_legacy_snapshot_ownership.sql',
 'supabase/rollbacks/20261110095800_makeup_legacy_snapshot_ownership.sql',
 'supabase/rollbacks/20261110022947_legacy_adoption_pair_reuse.sql',
 'supabase/tests/legacy_adoption_pair_reuse_test.sql',
 'supabase/migrations/20261110071000_timetable_close_validation_proof.sql',
 'supabase/rollbacks/20261110071000_timetable_close_validation_proof.sql',
 'supabase/tests/timetable_close_validation_proof_test.sql',
 'supabase/migrations/20261110140429_timetable_reader_weekly_arrays.sql',
 'supabase/rollbacks/20261110140429_timetable_reader_weekly_arrays.sql',
 'supabase/migrations/20261130123000_current_dated_conflict_reads.sql',
 'supabase/rollbacks/20261130123000_current_dated_conflict_reads.sql',
 'supabase/migrations/20261130140000_makeup_approval_manual_conflict_resolution.sql',
 'supabase/rollbacks/20261130140000_makeup_approval_manual_conflict_resolution.sql',
 'supabase/migrations/20261130140001_validate_makeup_approval_actor_binding.sql',
 'supabase/migrations/20261130131900_current_schedule_warnings.sql',
 'supabase/rollbacks/20261130131900_current_schedule_warnings.sql',
 'supabase/tests/timetable_reader_weekly_arrays_test.sql',
 'supabase/migrations/20261129001200_textbook_purchase_summary_single_source.sql',
 'supabase/tests/textbook_purchase_summary_return_ledger_test.sql',
 'supabase/migrations/20261202130000_class_close_remove_only_validation.sql',
 'supabase/migrations/20261203180200_agent_business_non_expiring.sql',
 'supabase/migrations/20261203190010_agent_class_students_read.sql',
 'supabase/migrations/20261203190020_agent_compact_class_directory.sql',
 'supabase/migrations/20261203190021_agent_narrow_legacy_class_directory.sql',
 'supabase/migrations/20261203214500_agent_textbook_dynamic_roster.sql',
 'supabase/migrations/20261204190000_skip_empty_legacy_makeup_context.sql',
 'supabase/migrations/20261204213000_agent_textbook_class_classification.sql',
 'supabase/migrations/20261204215000_textbook_reconciliation_student_uid_index.sql',
 'supabase/migrations/20261205010000_public_classes_summary_scalar.sql',
 'supabase/migrations/20261207020000_independent_app_session_bridge.sql',
 'supabase/migrations/20261207132000_retest_central_cohort.sql',
 'supabase/migrations/20261207160000_ops_transfer_withdrawal_stats_reuse.sql',
 'supabase/migrations/20261209163000_registration_consultation_progress.sql',
 'supabase/migrations/20261209163001_validate_registration_consultation_progress.sql',
 'supabase/migrations/20261210014500_registration_split_list_views.sql',
 'supabase/migrations/20261212104000_registration_consultation_decline_progress.sql',
 'supabase/migrations/20261213131200_desk_devices.sql',
 'supabase/migrations/20261213131300_desk_handoffs.sql',
 'supabase/migrations/20261213131400_desk_student_classroom_lookup.sql',
 'supabase/migrations/20261213131500_desk_management_inbox_server_clock.sql',
 'supabase/migrations/20261213185400_registration_integrated_counter_compatibility.sql',
 'supabase/migrations/20261213190014_registration_integrated_saved_facts_validation.sql',
 'supabase/migrations/20261214041800_desk_handoff_retention_schedule.sql',
 'supabase/rollbacks/20261214041800_desk_handoff_retention_schedule.sql',
 'supabase/migrations/20261214054000_desk_legacy_cancellation_scope.sql',
 'supabase/rollbacks/20261214054000_desk_legacy_cancellation_scope.sql',
 'supabase/migrations/20261215012838_desk_nameless_handoffs.sql',
 'supabase/migrations/20261215013245_desk_nameless_handoffs_validate.sql',
 'supabase/rollbacks/20261215013245_desk_nameless_handoffs_validate.sql',
 'supabase/migrations/20261215020759_registration_list_owner_scope.sql',
 'supabase/rollbacks/20261215020759_registration_list_owner_scope.sql',
 'supabase/migrations/20261215024900_registration_visit_booking_required.sql',
 'supabase/rollbacks/20261215024900_registration_visit_booking_required.sql',
 'supabase/tests/registration_visit_booking_required_test.sql',
 'supabase/migrations/20261215110200_registration_start_lesson_key.sql',
 'supabase/rollbacks/20261215110200_registration_start_lesson_key.sql',
 'supabase/migrations/20261215110201_registration_start_lesson_key_validate.sql',
 'supabase/rollbacks/20261215110201_registration_start_lesson_key_validate.sql',
 'supabase/tests/registration_enrollment_guarded_save_test.sql',
 'supabase/migrations/20261217120000_registration_list_scope_facets.sql',
 'supabase/rollbacks/20261217120000_registration_list_scope_facets.sql',
 'supabase/tests/registration_list_scope_facets_test.sql',
 'supabase/migrations/20261219102546_generation_manual_conflict_atomic.sql',
 'supabase/migrations/20261219140000_normalized_lesson_schedule_domain_parity.sql',
 'supabase/rollbacks/20261219140000_normalized_lesson_schedule_domain_parity.sql',
 'supabase/tests/normalized_lesson_schedule_domain_parity_test.sql',
 'supabase/migrations/20261219213000_manual_session_occupancy_and_makeup_candidate_guard.sql',
 'supabase/rollbacks/20261219213000_manual_session_occupancy_and_makeup_candidate_guard.sql',
 'supabase/migrations/20261222120000_allow_schedule_overlap_writes.sql',
 'supabase/rollbacks/20261222120000_allow_schedule_overlap_writes.sql',
 'supabase/tests/allow_schedule_overlap_writes_test.sql',
 'supabase/migrations/20261222150000_allow_same_day_makeup_approval.sql',
 'supabase/rollbacks/20261222150000_allow_same_day_makeup_approval.sql',
 'supabase/migrations/20261223010000_retest_admin_director_cohort.sql',
 'supabase/rollbacks/20261223010000_retest_admin_director_cohort.sql',
 'supabase/migrations/20261231050000_allow_unrestricted_registration_workflow_status.sql',
 'supabase/rollbacks/20261231050000_allow_unrestricted_registration_workflow_status.sql',
 'supabase/migrations/20270102030000_wave2_waitlist_textbook_perf_history_subjects.sql',
 'supabase/rollbacks/20270102030000_wave2_waitlist_textbook_perf_history_subjects.sql',
 'supabase/migrations/20270102090000_class_close_auto_release_planned_enrollments.sql',
 'supabase/rollbacks/20270102090000_class_close_auto_release_planned_enrollments.sql',
 'supabase/migrations/20270102120000_structural_lifecycle_hygiene.sql',
 'supabase/rollbacks/20270102120000_structural_lifecycle_hygiene.sql',
 'supabase/ops/desk-handoff-retention-activate.sql',
 'supabase/tests/registration_consultation_progress_test.sql',
 'supabase/tests/registration_consultation_saved_facts_counter_test.sql',
 'supabase/tests/registration_integrated_level_counter_test.sql',
 'supabase/tests/registration_integrated_level_role_contract_test.sql',
 'supabase/tests/registration_integrated_level_read_contract_test.sql',
 'supabase/tests/registration_integrated_waiting_count_test.sql',
 'supabase/tests/registration_integrated_constraints_validated_test.sql',
 'supabase/rollbacks/20261207160000_ops_transfer_withdrawal_stats_reuse.sql',
 'supabase/tests/agent_api_class_students_test.sql',
 'supabase/rollbacks/20261202130000_class_close_remove_only_validation.sql',
 'supabase/tests/class_close_atomic_roster_transition_test.sql',
 'supabase/tests/dashboard_audit_predecessor_lookup_test.sql',
 'supabase/tests/makeup_legacy_pair_adoption_test.sql',
 'tests/probe-makeup-legacy-adoption-concurrency.mjs',
 'supabase/tests/class_public_memo_test.sql',
 'supabase/tests/public_classes_summary_scalar_test.sql',
 'tests/probe-public-class-memo-dto.mjs',
 'src/features/management/management-service.js',
 'src/server/public-classes-payload.js',
 'src/features/academic/timetable-operational-conflict-details.ts',
 'src/features/academic/timetable-operational-service.ts',
 'src/features/management/class-close-confirmation.ts',
 'src/features/management/class-close-write-deadline.ts',
 'src/features/management/class-textbook-usage.ts',
 'src/features/tasks/registration-runtime-probe.ts',
 'src/lib/academic-subject-registry.ts',
 'src/lib/class-status.js',
 'src/lib/materialized-lesson-ordinals.js',
 'src/lib/promise-timeout.ts',
 'src/lib/public-class-schedule.js',
 'src/lib/public-classes-cache-invalidation.js',
 'src/lib/read-deadline.ts',
 'src/lib/student-status.js',
 'src/lib/supabase.ts',
 'src/server/public-classes-diagnostics.js',
 'supabase/tests/timetable_preset_owned_placements_test.sql',
 'supabase/tests/timetable_nullable_classroom_test.sql',
 'supabase/tests/class_lesson_input_policy_test.sql',
 'supabase/tests/class_basic_info_input_policy_test.sql',
 'supabase/tests/class_lesson_input_save_performance_test.sql',
 'tests/probe-timetable-nullable-room-concurrency.mjs',
 'tests/helpers/ai-personal-probe-runtime.mjs',
 'supabase/tests/timetable_reader_explicit_native_resolution_test.sql',
 'supabase/tests/timetable_shared_validation_workset_test.sql',
 'supabase/tests/timetable_close_gateway_validation_reuse_test.sql',
 'supabase/tests/legacy_context_binding_preparation_test.sql',
 'supabase/migrations/20261013084134_registration_enrollment_guarded_save.sql',
 'supabase/migrations/20261013051620_timetable_plan_atomic_batch_save.sql',
 'supabase/migrations/20261008140556_ai_agent_thread_replies.sql',
 'supabase/tests/ai_agent_thread_replies_test.sql',
 'supabase/tests/ai_agent_nonexpiring_chat_test.sql',
 'supabase/migrations/20261009065500_ai_agent_nonexpiring_chat_credentials.sql',
 'supabase/migrations/20261009065550_transfer_completion_preexcluded_rosters.sql',
 'supabase/migrations/20261009082000_ops_legacy_dispatch_actor_null_guard.sql',
 'tests/probe-ai-agent-nonexpiring-concurrency.mjs',
 'tests/probe-ai-agent-http-producer.mjs',
 'tests/probe-ai-agent-chat-runtime-concurrency.mjs',
 'tests/probe-ai-agent-thread-replies-concurrency.mjs',
 'src/features/chat/server/chat-outbox.ts',
 ...AI_CONSUMERS,
 'tests/ai-agent-http-producer-assertions.mjs',
 'tests/ai-agent-chat-runtime-assertions.mjs',
 'tests/helpers/notification-component-loader.mjs',
 'src/features/ai-agent/ai-agent-credential-service.ts',
 'src/features/ai-agent/ai-agent-request-access.ts',
 'src/features/ai-agent/ai-agent-request-contract.ts',
 'src/features/ai-agent/server/ai-agent-auth.ts',
 'src/features/ai-agent/server/ai-agent-routes.ts',
 'src/features/ai-agent/server/ai-agent-repository.ts',
 'src/features/ai-agent/server/ai-agent-space-policy-route.ts',
 'src/features/chat/server/chat-contract.ts',
 'src/features/chat/server/chat-send-route.ts',
 'src/features/chat/server/chat-runtime-configuration.ts',
 'src/features/chat/server/chat-space-catalog.ts',
 'src/features/chat/server/google-chat-transport.ts',
 'supabase/tests/ai_agent_personal_owner_test.sql',
 'supabase/tests/agent_personal_dashboard_read_test.sql',
 'src/features/ai-agent/ai-agent-personal-credential-service.ts',
 'src/features/agent-api/server/personal-dashboard-read.ts',
 'src/features/agent-api/server/http.ts',
 'src/features/agent-api/server/response-contract.ts',
 'src/features/agent-api/server/openapi.ts',
 'src/features/agent-api/server/openapi-contract.ts',
 'src/features/agent-api/server/calendar-compiler.mjs',
 'src/features/agent-api/server/calendar-contract.ts',
 'src/features/agent-api/server/class-edit-compiler.mjs',
 'src/features/operations/legacy-effective-schedule.js',
 'src/features/agent-api/server/class-edit-contract.ts',
 'src/lib/auth-utils.ts',
 'src/lib/class-schedule-planner.js',
 'src/features/operations/academic-event-utils.js',
 'src/app/admin/calendar/utils/calendar-grid.js',
].sort());
export const ACCEPTED_AI_MIGRATIONS=Object.freeze([
 {"fileName": "20261003084028_ai_agent_requests.sql", "sha256": "5f4657b2e9835617caec86d7ff17bdd2bf94f664d8001e564031385cf85ea249", "status": "final"},
 {"fileName": "20261003084048_ai_agent_scoped_credentials.sql", "sha256": "809b8ec2ef1e72184dd8a0fc9933b99ece2698585cab2a9509761feb6f1482d9", "status": "final"},
 {"fileName": "20261003091944_ai_agent_request_lifecycle.sql", "sha256": "84b57276ead7a30c7a4a51e7cdfa6952dbf7ebc27542f935b634ad7c1921aa87", "status": "final"},
 {"fileName": "20261003092019_ai_agent_chat_outbox.sql", "sha256": "85a96399907447cf73b2e955dfbe39157fa116be3a49700177c58848ee34f614", "status": "final"},
 {"fileName": "20261003105447_ai_agent_space_policy.sql", "sha256": "794a67d1daaaf8aecaca81aad3d8d7363b9c9de1bcbecdcec9f219dd34e00692", "status": "final"},
 {"fileName": "20261003133222_ai_agent_chat_delivery_runtime.sql", "sha256": "a6f0400ec89c95c391d089226deb10e4d74acd847b4b8612ab349bc7b04efffb", "status": "final"},
]);
// Current reviewed source pins. The authorized pre-install Squawk correction
// and intermediate-issuance ACL correction supersede uninstalled SQL snapshots;
// prior receipts remain historical.
export const THREAD_REPLY_MIGRATION=Object.freeze({"fileName":"20261008140556_ai_agent_thread_replies.sql","sha256":"2b618a4944c4e5bdf573b1335cd146a4eb989fff451ca585f4e55a8c348682c1","status":"final"});
export const NONEXPIRING_CHAT_MIGRATION=Object.freeze({"fileName":"20261009065500_ai_agent_nonexpiring_chat_credentials.sql","sha256":"e404d9eb1fff35514dd8822e8b745ef8f59444fc4e614736ca6d59b4210be912","status":"final"});
export const CURRENT_AI_MIGRATIONS=Object.freeze([...ACCEPTED_AI_MIGRATIONS,
 {"fileName": "20261004030228_ai_agent_request_notification_optin.sql", "sha256": "02fcfb01e37cea1d5ddf2030f66b13512217e4441b2ed9cfe64f6b5e1f821b01", "status": "final"},
 {"fileName": "20261007062153_ai_agent_personal_owner.sql", "sha256": "3ba31674ad33d258e70e39a2048ad1d28508cde3473bc7e61d5f9cc6213a1fad", "status": "final"},
 {"fileName": "20261007062159_agent_personal_dashboard_read.sql", "sha256": "28a40477e01001d664d716ab4ab8be550db295ea2300822bb3ff009531341954", "status": "final"},
 THREAD_REPLY_MIGRATION,
 NONEXPIRING_CHAT_MIGRATION,
]);
// Preserve the reviewed ac84 inventory and exact main addition.
// Only explicitly pinned withdrawal, Chat, PR126, timetable, registration, calendar and word-retest migrations extend it.
// A future migration requires an explicit review of these source-owned pins.
const REVIEWED_MANIFEST_PREFIX_SHA256='80a6a4d06fe190ef65e9c926392cf187995c07ce1a25c275ac07dc9d72df79c2';
const MAIN_MIGRATION=Object.freeze({fileName:'20261007135140_textbook_latest_count_read_aggregation.sql',status:'final',sha256:'1491b4b824c343e23dc24b83e1be41214f5fda197813dca012c252a9b541cb23'});
export const TIMETABLE_VALIDATION_MIGRATION=Object.freeze({fileName:'20261012155755_timetable_validation_date_reuse.sql',status:'final',sha256:'83ec63aad313c61b6c2205ce4748a0707b1f478a424e5e6c67d92fb4b27c9e82'});
export const TIMETABLE_CLOSE_MIGRATIONS=Object.freeze([
 Object.freeze({"fileName":"20261013043948_class_close_gateway_noop_validation_reuse.sql","status":"final","sha256":"8c6c0897694d935bbcb276d19ffdf8376146d42fe7da767d9508c6d626ef8886"}),
 Object.freeze({"fileName":"20261013070534_timetable_reader_explicit_native_resolution.sql","status":"final","sha256":"cf8bec62963545e209ea4d18c5b7276ff75a62e93fac1e5bddbb55ab7c5922c0"}),
 Object.freeze({"fileName":"20261013193200_timetable_shared_validation_workset.sql","status":"final","sha256":"f5df6c1d0494ff8f0d5ad75251e1b3592ee5a14b7a532eb43534413976886559"}),
 Object.freeze({"fileName":"20261014180000_timetable_validation_unchanged_inputs.sql","status":"final","sha256":"cc7ada2b9a4670b38d431cc69c16b4e63d0008b40914f4d17594cfb0c1aafc7f"}),
 Object.freeze({"fileName":"20261014193500_legacy_context_binding_preparation.sql","status":"final","sha256":"70ef7db3791f04a8b9e42986d21e2afa6396f8967084b293c3f1f3c77889b5af"}),
]);
// Finalize the reviewed registration SQL without changing its exact bytes.
// Runtime producer parity still requires the full final-source run and receipt.
export const REGISTRATION_ENROLLMENT_MIGRATION=Object.freeze({fileName:'20261013084134_registration_enrollment_guarded_save.sql',status:'final',sha256:'befb880ae63b997aa71912b1775cf779933758b89c00fcb9440b3698fb9338c3'});
export const TIMETABLE_BATCH_SAVE_MIGRATION=Object.freeze({fileName:'20261013051620_timetable_plan_atomic_batch_save.sql',status:'final',sha256:'d84407072b358e36d071d38d7c0818568716a8566683d1059121637e85e2b4a7'});
export const ACADEMIC_CALENDAR_MOVE_MIGRATION=Object.freeze({fileName:'20261019100046_academic_calendar_move_atomic.sql',status:'final',sha256:'4fd992887e81cfb23e9e3585ee4a63eda82de8bb6bdbb21b5392501bcb5e83de'});
export const WORD_RETEST_COMPLETED_FAILED_MIGRATION=Object.freeze({fileName:'20261020001626_word_retest_completed_failed_retry.sql',status:'final',sha256:'7b964368c629ac92e1655513783147a985b9dc659f818c1148e765eb11dfa35b'});
export const OPTIONAL_CLASSROOM_MIGRATION=Object.freeze({fileName:'20261020134458_timetable_optional_classroom_occupancy.sql',status:'final',sha256:'31cd689964a52b5f084a8a167cb41a0b61b12403a88d4dff7b20d9106e29a8b6'});
export const CLASS_LESSON_INPUT_MIGRATION=Object.freeze({fileName:'20261021155723_class_lesson_input_policy.sql',status:'final',sha256:'ffd1a50c7c08afbf1e71c65449d29565f93275b3465ec894c3b56ab1e4a65e06'});
export const CLASS_BASIC_INFO_INPUT_MIGRATION=Object.freeze({fileName:'20261022015000_class_basic_info_input_policy.sql',status:'final',sha256:'ffaca553cb8905e58f21d83960150646b6eb9cfc58cc58dc01fb4c48d18e0e9b'});
export const TIMETABLE_PRESET_OWNED_MIGRATION=Object.freeze({fileName:'20261022041000_timetable_preset_owned_placements.sql',status:'final',sha256:'11ab457c63c06a1055e4d152af4b6b607864cb9c00c7a7c6744b44b33ef19c77'});
export const CLASS_PUBLIC_MEMO_MIGRATION=Object.freeze({fileName:'20261022081000_class_public_memo.sql',status:'final',sha256:'11c539cce9fcd2838eaf8cf7cf01c61161de7746888e3ed04e8dc05a4b45216b'});
export const DASHBOARD_ROLE_SCOPE_MIGRATION=Object.freeze({fileName:'20261023091500_dashboard_operational_role_scope.sql',status:'final',sha256:'dfa81cdeedcd307d8337235d7b2d2e0bf41eff059e63b66a43295c538ff3bdf5'});
export const MAKEUP_RENDER_BRIDGE_MIGRATION=Object.freeze({fileName:'20261026124608_makeup_legacy_canonical_render_bridge.sql',status:'final',sha256:'3b11e40988854ed2e64a4a1e4dd5513820f075d183f639f5c49e9aadcf908329'});
export const CLASS_MONTH_SUMMARY_MIGRATION=Object.freeze({fileName:'20261027152314_class_schedule_month_summary.sql',status:'final',sha256:'ef8167164cbe81c2a577e045e632bcdc5474cd1e5033e5973c6fa0140787fb01'});
export const CLASS_CLOSE_OCCUPANCY_MIGRATION=Object.freeze({fileName:'20261031120000_class_close_occupancy_release.sql',status:'final',sha256:'1872ae421e86e383e1c06ee9cc9df7a86c4c462ea6f9f2433cc254735f55fe63'});
export const MAKEUP_SEOUL_TIME_MIGRATION=Object.freeze({fileName:'20261103135120_makeup_seoul_time_projection.sql',status:'final',sha256:'f6375de323d3d7bfd1e2e52bec28d1a13437399bf214949c3ecdd5b957c325c4'});
export const TIMETABLE_PER_DATE_INPUTS_MIGRATION=Object.freeze({fileName:'20261103170744_timetable_validation_per_date_inputs.sql',status:'final',sha256:'e45ca46ee41fafd1cedce8c6bef74c1c14133f2f2534deb9a49e99ab2970d4e4'});
export const TIMETABLE_DATED_DIFF_PROJECTION_MIGRATION=Object.freeze({fileName:'20261106015549_timetable_dated_diff_projection_reuse.sql',status:'final',sha256:'133044663cec2aa4b3f1bc4ae2dab7bcafb4a57c45d7b7d574baf834639f7ea6'});
export const MAKEUP_LEGACY_PAIR_ADOPTION_MIGRATION=Object.freeze({"fileName":"20261106062342_makeup_legacy_pair_adoption.sql","status":"final","sha256":"44227227307e59de2429f7efa5e0a402c1ee9cf676d6ba520ec78fb7c6581909"});
export const TIMETABLE_DATE_OVERRIDE_NATIVE_READER_MIGRATION=Object.freeze({fileName:'20261109015335_timetable_date_override_native_reader.sql',status:'final',sha256:'1344006e60eac96354b9547c11fec52d6b484ac808450b43124834799678fd44'});
export const LEGACY_CONTEXT_ADOPTION_REUSE_MIGRATION=Object.freeze({fileName:'20261109122711_legacy_context_adoption_reuse.sql',status:'final',sha256:'8608efe5e2f2220021933beb68f9459960ae5313ca0c2b2490e1a7c5a833fbe4'});
export const LEGACY_ADOPTION_PAIR_REUSE_MIGRATION=Object.freeze({fileName:'20261110022947_legacy_adoption_pair_reuse.sql',status:'final',sha256:'cc7864eb84265b3c6d57fbdfba627ddc82dc06252331ac8c1ba601010c21101f'});
export const TIMETABLE_CLOSE_VALIDATION_PROOF_MIGRATION=Object.freeze({"fileName":"20261110071000_timetable_close_validation_proof.sql","status":"final","sha256":"124aae9782ae3434724f354209ab520d8990e756a3496298cc90cdfbb8d3fc1e"});
export const MAKEUP_SNAPSHOT_OWNERSHIP_MIGRATION=Object.freeze({"fileName":"20261110095800_makeup_legacy_snapshot_ownership.sql","status":"final","sha256":"faa9dbdc9f0e707b2b3bd9ce88156b70d664353f1f2233c35ddcc9d5d8fc13d3"});
export const TIMETABLE_READER_WEEKLY_ARRAYS_MIGRATION=Object.freeze({"fileName":"20261110140429_timetable_reader_weekly_arrays.sql","status":"final","sha256":"615db840b31c7653182893d159374b4d91a550940472a1fe1c152fd3c6c1ecac"});
export const TEXTBOOK_PURCHASE_SUMMARY_SINGLE_SOURCE_MIGRATION=Object.freeze({"fileName":"20261129001200_textbook_purchase_summary_single_source.sql","status":"final","sha256":"48c4ef565ce4f6eca625f595ac6975fbc2dbfafb5e13e6b16bfd7a2b7dc59aed"});
export const CLASS_CLOSE_REMOVE_ONLY_MIGRATION=Object.freeze({"fileName":"20261202130000_class_close_remove_only_validation.sql","status":"final","sha256":"a99c6e09e9346f3cd0b1b4c355763f11459d1301d29963f8b477e0fc29b0d027"});
export const TEXTBOOK_DYNAMIC_ROSTER_MIGRATION=Object.freeze({"fileName":"20261203214500_agent_textbook_dynamic_roster.sql","status":"final","sha256":"299502ce6e524bdaa6c410a1153cfbaedcf0fda0b360f32baa1143b717941100"});
export const SKIP_EMPTY_LEGACY_MAKEUP_CONTEXT_MIGRATION=Object.freeze({"fileName":"20261204190000_skip_empty_legacy_makeup_context.sql","status":"final","sha256":"23211ac64c5918eb04ffe1375f74e009b768d993241a86765807ac99e71a3c72"});
export const TEXTBOOK_CLASS_CLASSIFICATION_MIGRATION=Object.freeze({"fileName":"20261204213000_agent_textbook_class_classification.sql","status":"final","sha256":"e85a8b172a7d4b86e333ced453a3d4f063f4624399d231d6427d05881b737b27"});
export const TEXTBOOK_RECONCILIATION_STUDENT_UID_MIGRATION=Object.freeze({"fileName":"20261204215000_textbook_reconciliation_student_uid_index.sql","status":"final","sha256":"21f90f340371ec0d671edea87547e527406ab1a7f63c356257ebe8d8e32d8fe1"});
export const PUBLIC_CLASSES_SUMMARY_SCALAR_MIGRATION=Object.freeze({"fileName":"20261205010000_public_classes_summary_scalar.sql","status":"final","sha256":"09ccd52b221f382eb2b2981c5fa527ad46ed49bf2d82e1d059eda3f7d361c200"});
export const INDEPENDENT_APP_SESSION_BRIDGE_MIGRATION=Object.freeze({"fileName":"20261207020000_independent_app_session_bridge.sql","status":"final","sha256":"e554421ed5cb9f757b9653e157f6319dc1fe6bb0c64d335041b4c52e939fd698"});
export const RETEST_CENTRAL_COHORT_MIGRATION=Object.freeze({fileName:'20261207132000_retest_central_cohort.sql',status:'final',sha256:'799fae7e5a0c6d16f08d4c56d67b5ef6874b5ab3fa63131a697aa9c4686e21ce'});
export const REGISTRATION_CONSULTATION_DECLINE_MIGRATION=Object.freeze({fileName:'20261212104000_registration_consultation_decline_progress.sql',status:'final',sha256:'eee58712117fa32a1905505da27b93e03cf95c0fc7d9277b7c3f89b4ad03b156'});
export const REGISTRATION_INTEGRATED_COUNTER_MIGRATION=Object.freeze({fileName:'20261213185400_registration_integrated_counter_compatibility.sql',status:'final',sha256:'433442c3f07d952415c3f7fb013c6dacae02b58889e8904d4c04cd643146d82e'});
export const REGISTRATION_INTEGRATED_VALIDATION_MIGRATION=Object.freeze({fileName:'20261213190014_registration_integrated_saved_facts_validation.sql',status:'final',sha256:'014f55f56e06d399fca1c9e4c12bd2c4d61bc3bdf6919b387c0554f096a3b4b8'});
export const REGISTRATION_CONSULTATION_PROGRESS_MIGRATIONS=Object.freeze([
 Object.freeze({fileName:'20261209163000_registration_consultation_progress.sql',status:'final',sha256:'126f100960e54065c7e61a5fbe43277ef54e209969820d4fa49de547c2d2cb5f'}),
 Object.freeze({fileName:'20261209163001_validate_registration_consultation_progress.sql',status:'final',sha256:'412ec4531c2df84e1c5becf8591908cefa160c8412b5acee5530ff9e9fa38d27'}),
]);
export const REGISTRATION_SPLIT_LIST_VIEWS_MIGRATION=Object.freeze({fileName:'20261210014500_registration_split_list_views.sql',status:'final',sha256:'aafde0a2c219f417058cfb25a3722bd0207922675940558fb9f8f088cbd23599'});
export const DESK_V2_MIGRATIONS=Object.freeze([
 Object.freeze({fileName:'20261213131200_desk_devices.sql',status:'final',sha256:'2055407bbfab11152b05e9d46e0fb7d4009467172ddfbf3cbab9f82f706cd1fb'}),
 Object.freeze({fileName:'20261213131300_desk_handoffs.sql',status:'final',sha256:'85b2720a74df0e8887d5853d64f1f963bd7b0a0d748180dcb13f9e826a110cf7'}),
 Object.freeze({fileName:'20261213131400_desk_student_classroom_lookup.sql',status:'final',sha256:'1fc85f9c11de69aa72c30cbf08a7987cf3ad8385aecf11809125c73b0a66cd52'}),
 Object.freeze({fileName:'20261213131500_desk_management_inbox_server_clock.sql',status:'final',sha256:'94ae3cad21a41b5b5d5f7b914976116c5f1453c82886170ea803cd1b96f4cb7c'}),
]);
export const DESK_HANDOFF_RETENTION_MIGRATION=Object.freeze({fileName:'20261214041800_desk_handoff_retention_schedule.sql',status:'final',sha256:'9003cadcc3077075cf5763e2b32743208cf9d66bac5fb8f091d8897dcaefb91f'});
export const DESK_HANDOFF_RETENTION_ACTIVATION_SHA256='2b8bf4ff9166c1ee7490d293817d27f66c49bb5e994530057e620580fc10dac5';
export const DESK_HANDOFF_RETENTION_ROLLBACK_SHA256='badc29be1eb7f6f4b700b8347da654632aec7a2d6244a86c95194ee5e242d60c';
export const DESK_LEGACY_CANCELLATION_MIGRATION=Object.freeze({fileName:'20261214054000_desk_legacy_cancellation_scope.sql',status:'final',sha256:'cb4484a3b4ea1519f57fc725e8c31e5ef646e0241fb88be98a83535b5ee9d8ff'});
export const DESK_LEGACY_CANCELLATION_ROLLBACK_SHA256='1196ce62379a46a0fe8e2c135ed1160849cb110c9dc0f77b3cb86ea088644769';
export const DESK_NAMELESS_MIGRATIONS=Object.freeze([
 Object.freeze({fileName:'20261215012838_desk_nameless_handoffs.sql',status:'final',sha256:'c330d364fbb10c11c87f500c47699b834ef545868dcaba21123d3afab210655b'}),
 Object.freeze({fileName:'20261215013245_desk_nameless_handoffs_validate.sql',status:'final',sha256:'055caea9adab1e32765c9f8ce5d2ebf32cb58b751f2a02e01aac004f95ea7626'}),
]);
export const DESK_NAMELESS_ROLLBACK_SHA256='8207b15b123afb444e43532118036c16e951fd32a9ed18d0c722f92c65b496b5';
export const REGISTRATION_OWNER_SCOPE_MIGRATION=Object.freeze({fileName:'20261215020759_registration_list_owner_scope.sql',status:'final',sha256:'cf79555c00cdcf0a9d4c123b85d53ac7f09360fec691c43f2d3cb1c1f1a04aed'});
export const REGISTRATION_OWNER_SCOPE_ROLLBACK_SHA256='715439888c5d97dc5b610d0239d36c58a507d038e86aed19f880caa4dc59f229';
export const REGISTRATION_VISIT_BOOKING_MIGRATION=Object.freeze({fileName:'20261215024900_registration_visit_booking_required.sql',status:'final',sha256:'1002349e6d1be733e02d2b6b8293ae82aff013c0d7f6807313a32c801b74830c'});
export const REGISTRATION_VISIT_BOOKING_ROLLBACK_SHA256='9a94b8d87fb623f15443f2e03782544aacf195e8ffb0bd35ffe83a7781c0860e';
export const REGISTRATION_START_LESSON_MIGRATIONS=Object.freeze([
 Object.freeze({"fileName":"20261215110200_registration_start_lesson_key.sql","status":"final","sha256":"ae96ed069f836b3692de83fb52a1b5690f505c6a2eaae40f3634a1acd3159cff"}),
 Object.freeze({"fileName":"20261215110201_registration_start_lesson_key_validate.sql","status":"final","sha256":"7dd637991babd4f79b09d0cc1926e6664d59c9393e4c3beae1c1684b678016ef"}),
]);
export const REGISTRATION_START_LESSON_ROLLBACK_SHA256=Object.freeze([
 '70c57f79b5dc4a690c3c0e5ddbfe7f2e6f5ca50601a08065cd5f4de4f0c59367',
 '9aa0b3e80c7b12078302363d86c066adc8ba67a9a3db13e55b80b60afa2f84bb',
]);
export const REGISTRATION_LIST_FACETS_MIGRATION=Object.freeze({fileName:'20261217120000_registration_list_scope_facets.sql',status:'final',sha256:'ab31c9f00d1aeff83df63891aaec289d4a94dc43aa2855937de67157eb570f17'});
export const REGISTRATION_LIST_FACETS_ROLLBACK_SHA256='564629460cb0b44859479b45ea0f8ea2673c28af45220577f0f2e71c87002595';
export const GENERATION_MANUAL_CONFLICT_MIGRATION=Object.freeze({fileName:'20261219102546_generation_manual_conflict_atomic.sql',status:'final',sha256:'bf69c30dc321e9d5bd9421347c0a1931cce976ec7ee0aa3a56158e5bf4012612'});
export const NORMALIZED_LESSON_PARITY_MIGRATION=Object.freeze({fileName:'20261219140000_normalized_lesson_schedule_domain_parity.sql',status:'final',sha256:'547eee175541e6873e5719126ba4458c97b678b09e8d88dc30330f56f6f15ccb'});
export const NORMALIZED_LESSON_PARITY_ROLLBACK_SHA256='d4aed9c029f5683aa7b644a7219bf715aa3752c82df366099d69c03ba65fc1e1';
export const MANUAL_SESSION_OCCUPANCY_GUARD_MIGRATION=Object.freeze({fileName:'20261219213000_manual_session_occupancy_and_makeup_candidate_guard.sql',status:'final',sha256:'7dc52fb9e6922f621573afd1c6aa653b2e5b2bc4205bed8a901611f665057622'});
export const MANUAL_SESSION_OCCUPANCY_GUARD_ROLLBACK_SHA256='3a03197a610b3baa1642fe103f1417a527da18b0861432009903f38be3e56c4e';
export const ALLOW_SCHEDULE_OVERLAP_MIGRATION=Object.freeze({fileName:'20261222120000_allow_schedule_overlap_writes.sql',status:'final',sha256:'58e21f48cda46d29198f3a26fada2f57439ebf6233a00cec82460b4da94eae14'});
export const ALLOW_SCHEDULE_OVERLAP_ROLLBACK_SHA256='116b620acf0fb480412f7c579ee6e98062998259a2f2ccb7b6fe42fd2d437e4f';
export const ALLOW_SAME_DAY_MAKEUP_APPROVAL_MIGRATION=Object.freeze({fileName:'20261222150000_allow_same_day_makeup_approval.sql',status:'final',sha256:'5c963268ce28df2f2e0374a951ac4643b5340500722bf879a709d06aa3eb1a27'});
export const ALLOW_SAME_DAY_MAKEUP_APPROVAL_ROLLBACK_SHA256='45b7afd32ed5fc3f11a31769589aae21222bdcfd6dca2efda914a4b416ca3cda';
export const RETEST_ADMIN_DIRECTOR_COHORT_MIGRATION=Object.freeze({fileName:'20261223010000_retest_admin_director_cohort.sql',status:'final',sha256:'fdafe952914e1d47ee3dd9ab3ee46b98542a634e917beb042d888622bfe955bb'});
export const RETEST_ADMIN_DIRECTOR_COHORT_ROLLBACK_SHA256='310dd526cae991671aa5957610ad0396b24f6881b15438c5e5e76da1fd7b2857';
export const ALLOW_UNRESTRICTED_REGISTRATION_WORKFLOW_STATUS_MIGRATION=Object.freeze({fileName:'20261231050000_allow_unrestricted_registration_workflow_status.sql',status:'final',sha256:'311bbe6512635305d17003c04f77c429b4b15a6aba322924dbc316f74211b32c'});
export const ALLOW_UNRESTRICTED_REGISTRATION_WORKFLOW_STATUS_ROLLBACK_SHA256='deec4d53e887ac09a3254447b3495c535b0caba13f18286f00d8254fbcc79937';
export const WAVE2_WAITLIST_TEXTBOOK_PERF_HISTORY_SUBJECTS_MIGRATION=Object.freeze({fileName:'20270102030000_wave2_waitlist_textbook_perf_history_subjects.sql',status:'final',sha256:'20419d437624d8e3ab28ef28b462b7a01423728938108bbbb2cef7989a1442b0'});
export const WAVE2_WAITLIST_TEXTBOOK_PERF_HISTORY_SUBJECTS_ROLLBACK_SHA256='7438ead06075d6a9a19fcfb53a5a6aaf0bd5dcb2b58274c2516b686a62171c75';
export const CLASS_CLOSE_AUTO_RELEASE_PLANNED_ENROLLMENTS_MIGRATION=Object.freeze({fileName:'20270102090000_class_close_auto_release_planned_enrollments.sql',status:'final',sha256:'c3b5595d24f6278f9bd8eb79f65679af2a78199230268efb248b613364cc2b92'});
export const CLASS_CLOSE_AUTO_RELEASE_PLANNED_ENROLLMENTS_ROLLBACK_SHA256='d8fb8c969ce593b4e7f41d79183f30ead089a70efdc6d8d9d30cff505f43e271';
export const STRUCTURAL_LIFECYCLE_HYGIENE_MIGRATION=Object.freeze({fileName:'20270102120000_structural_lifecycle_hygiene.sql',status:'final',sha256:'57d8344845e7846b662429c7c4443cfd1fe934d1ee253db89b4f5de12e7d7b53'});
export const STRUCTURAL_LIFECYCLE_HYGIENE_ROLLBACK_SHA256='52013fea78d01185a270243f601043e39780da644456a956d194b69044cea32e';
export const OPS_STATS_REUSE_MIGRATION=Object.freeze({"fileName":"20261207160000_ops_transfer_withdrawal_stats_reuse.sql","status":"final","sha256":"9669ad1dd382e257e381232c0afcd4e42effda1a3ef40693eecc085a49a4f369"});
export const TEXTBOOK_API_RELEASE_MIGRATIONS=Object.freeze([
 Object.freeze({"fileName":"20261203180200_agent_business_non_expiring.sql","status":"final","sha256":"00df813ede24676db0f26e62ab4b88c4d4818758f05b2416a996371b8383876b"}),
 Object.freeze({"fileName":"20261203190010_agent_class_students_read.sql","status":"final","sha256":"1fb98fbb4bc12e0aa1e74a20cd26929e0b4726df5bd7a1f1dd01702a33e3f702"}),
 Object.freeze({"fileName":"20261203190020_agent_compact_class_directory.sql","status":"final","sha256":"6ec89b681f036b9b73afab379ef1a81d9ffcd7ec66d119f6f56a937d20c495e9"}),
 Object.freeze({"fileName":"20261203190021_agent_narrow_legacy_class_directory.sql","status":"final","sha256":"f9b137eabd65b8972f4a62e29702fb5c6951ec6b4b12991964b1063c52fd31a2"}),
]);
export const CURRENT_WARNING_RELEASE_MIGRATIONS=Object.freeze([
 Object.freeze({"fileName":"20261130123000_current_dated_conflict_reads.sql","status":"final","sha256":"2656a64440ddbd8123604874c3ac2892d2624b265ac082fc007cc3eb6eae6fd1"}),
 Object.freeze({"fileName":"20261130131900_current_schedule_warnings.sql","status":"final","sha256":"585ed7f8a88a23236857484ddd5f53a3def21a4e7e0f6c68db143218eee78501"}),
]);
export const MAKEUP_APPROVAL_RELEASE_MIGRATIONS=Object.freeze([
 Object.freeze({"fileName":"20261130140000_makeup_approval_manual_conflict_resolution.sql","status":"final","sha256":"acb666eb2562d02979aa28256ce91c8e1c5c53414b652ae14886357b6bcc0189"}),
 Object.freeze({"fileName":"20261130140001_validate_makeup_approval_actor_binding.sql","status":"final","sha256":"f0e918883c4962429b29afc418271a4505e319550c3d2ad34a73febaf745cffc"}),
]);

export const AUDIT_PREDECESSOR_LOOKUP_MIGRATION=Object.freeze({fileName:'20261105073151_dashboard_audit_predecessor_index_lookup.sql',status:'final',sha256:'a1122689f58791337fbc5319d1e5b192bfd640dd96af9367f46924d517ebf069'});
export const MAKEUP_SUBJECT_DIRECTOR_MIGRATION=Object.freeze({fileName:'20261027124217_makeup_subject_director_authority.sql',status:'final',sha256:'e83169f3cf477d661237bf218c06377fb378f9d39f20ab2ae5f73beb4a9aeca7'});
export const TEACHER_OWN_REQUEST_MIGRATION=Object.freeze({fileName:'20261027005334_teacher_own_request_workflow.sql',status:'final',sha256:'3d37f0bdf749f2d3412cf49862844a525bc3967878e28a2341f9df0171337910'});
export const MANAGEMENT_CLASS_OWNERSHIP_MIGRATION=Object.freeze({fileName:'20261022133155_management_class_schedule_ownership.sql',status:'final',sha256:'3f0e7b641157f46ebadfacd9b097c7bfd14f91521635afd476681ed7d45f4cd3'});
export const CURRENT_PR126_MIGRATIONS=Object.freeze([
 Object.freeze({fileName:'20261009065550_transfer_completion_preexcluded_rosters.sql',status:'final',sha256:'59ca0b65f1d0873b29040afb34551e1d58071291e222e9cc51cd4fbd6ce38099'}),
 Object.freeze({fileName:'20261009082000_ops_legacy_dispatch_actor_null_guard.sql',status:'final',sha256:'191aaeb47a383122b52d85b6c0c21bb8ffe235c9bc9c456d3518dd4cb3ae05b3'}),
]);
export const CURRENT_WITHDRAWAL_MIGRATIONS=Object.freeze([
 Object.freeze({"fileName":"20261006080000_withdrawal_chat_last_lesson_wording.sql","status":"final","sha256":"b33601339abe5ef2f96d553ce0dc1423981225f308be45394a2b81206ce6a30d"}),
 Object.freeze({"fileName":"20261006090000_withdrawal_last_lesson_release.sql","status":"final","sha256":"4f73f75bbf0aa8f457eb3b1c070281ae3f94dcbf79e20b119f8fb79f0de3e921"}),
 Object.freeze({"fileName":"20261006091000_withdrawal_future_roster_boundary.sql","status":"final","sha256":"59b76d0271adacbddb49896adc272a889314766caa58f61534f7dc45ab71c009"}),
 Object.freeze({"fileName":"20261007141548_withdrawal_completion_without_settlement.sql","status":"final","sha256":"221a7f214457ea6f02e86b5e2775b749cbfe2dce64708fce3c3e262b202e74fe"}),
 Object.freeze({"fileName":"20261008113322_withdrawal_completion_optional_request_snapshot.sql","status":"final","sha256":"649a119837bfb55428e835fca4b32de9f066408dd50c37e238782c16877d5b45"}),
 Object.freeze({"fileName":"20261012102015_withdrawal_immediate_completion.sql","status":"final","sha256":"4283c5a46522d473a710913ffe564bb2796ebc80a200210055165cc88abc8eac"}),
]);
export function extractAiCapture(stdout,identity){
 const producer=AI_PRODUCERS[identity];assert.ok(producer,'unknown capture producer');
 const lines=stdout.split(/\r?\n/u).filter(line=>/AI_[A-Z_]*CAPTURE:/u.test(line));
 assert.equal(lines.length,1,'exactly one capture required');
 assert.ok(lines[0].startsWith(producer.prefix),'unexpected capture');
 const raw=Buffer.from(lines[0].slice(producer.prefix.length));
 assert.ok(raw.length>0 && raw.length<4_000_000,'capture size invalid');
 assert.ok(JSON.parse(raw.toString()) && !raw.includes(Buffer.from('\ufffd')),'capture JSON invalid');
 return raw;
}
export function suppressAiCaptures(value){return value.replace(/[^\r\n]*AI_[A-Z_]*CAPTURE:[^\r\n]*/gu,'[private AI capture omitted]');}
const decodedImportLiterals=new Map();
export function decodeAiImportLiteral(literal){
 // Accept exactly one quoted literal, including its closing quote. This also
 // keeps the exported helper from evaluating expressions supplied by a caller.
 assert.ok(typeof literal==='string' && /^(['"])(?:\\(?:\r\n|[\s\S])|(?!\1)[^\\\r\n])*\1(?![\s\S])/u.test(literal),'invalid import literal');
 if(!literal.includes('\\'))return literal.slice(1,-1);
 if(decodedImportLiterals.has(literal))return decodedImportLiterals.get(literal);
 // Keep V8's existing escape semantics, timeout, and exception propagation.
 // Only successful literal values are reusable, never an import authorization.
 const value=runInNewContext(literal,Object.create(null),{timeout:50});
 if(decodedImportLiterals.size<64 && literal.length<=4096)decodedImportLiterals.set(literal,value);
 return value;
}
export async function snapshotAiSource(root=ROOT){
 const closure=[];
 for(const path of AI_SOURCE_CLOSURE){
  const contents=await readFile(join(root,path));
  // Fail closed if a local import is added outside the audited allowlist.
  if(/\.[mt]?[js]+x?$/u.test(path))for(const match of contents.toString().matchAll(/(?:\bfrom|\bimport|\brequire)(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\r\n\u2028\u2029]*(?:[\r\n\u2028\u2029]|$))*(?:\((?:\s|\/\*[\s\S]*?\*\/|\/\/[^\r\n\u2028\u2029]*(?:[\r\n\u2028\u2029]|$))*)?((['"])(?:\\[\s\S]|(?!\2)[^\\\r\n])*\2)/gu)){
   // Recheck each occurrence against this file's location even on a value hit.
   // JS Unicode/hex escapes are decoded before classifying local imports.
   const spec=decodeAiImportLiteral(match[1]);
   if(!spec.startsWith('.')&&!spec.startsWith('@/'))continue;
   const stem=spec.startsWith('@/')?'src/'+spec.slice(2):join(dirname(path),spec);
   assert.ok([stem,stem+'.ts',stem+'.tsx',stem+'.js',stem+'.mjs'].some(target=>AI_SOURCE_CLOSURE.includes(target)),'import outside audited AI closure');
  }
  closure.push({path,sha256:hash(contents),bytes:contents.length});
 }
 const manifest=JSON.parse(await readFile(join(root,'supabase/test-baselines/dashboard-free-tier-v1.manifest.json')));
 const withdrawalNames=CURRENT_WITHDRAWAL_MIGRATIONS.map(m=>m.fileName);
 const integratedNames=[...CURRENT_PR126_MIGRATIONS,...TIMETABLE_CLOSE_MIGRATIONS].map(m=>m.fileName);
 const reviewedLegacy=manifest.orderedNewMigrations.filter(m=>!withdrawalNames.includes(m.fileName) && !integratedNames.includes(m.fileName) && m.fileName!==THREAD_REPLY_MIGRATION.fileName && m.fileName!==NONEXPIRING_CHAT_MIGRATION.fileName && m.fileName!==TIMETABLE_VALIDATION_MIGRATION.fileName && m.fileName!==REGISTRATION_ENROLLMENT_MIGRATION.fileName && m.fileName!==TIMETABLE_BATCH_SAVE_MIGRATION.fileName && m.fileName!==ACADEMIC_CALENDAR_MOVE_MIGRATION.fileName && m.fileName!==WORD_RETEST_COMPLETED_FAILED_MIGRATION.fileName && m.fileName!==OPTIONAL_CLASSROOM_MIGRATION.fileName && m.fileName!==CLASS_LESSON_INPUT_MIGRATION.fileName && m.fileName!==CLASS_BASIC_INFO_INPUT_MIGRATION.fileName && m.fileName!==TIMETABLE_PRESET_OWNED_MIGRATION.fileName && m.fileName!==CLASS_PUBLIC_MEMO_MIGRATION.fileName && m.fileName!==MANAGEMENT_CLASS_OWNERSHIP_MIGRATION.fileName && m.fileName!==DASHBOARD_ROLE_SCOPE_MIGRATION.fileName && m.fileName!==MAKEUP_RENDER_BRIDGE_MIGRATION.fileName && m.fileName!==TEACHER_OWN_REQUEST_MIGRATION.fileName && m.fileName!==MAKEUP_SUBJECT_DIRECTOR_MIGRATION.fileName && m.fileName!==CLASS_MONTH_SUMMARY_MIGRATION.fileName && m.fileName!==CLASS_CLOSE_OCCUPANCY_MIGRATION.fileName && m.fileName!==MAKEUP_SEOUL_TIME_MIGRATION.fileName && m.fileName!==TIMETABLE_PER_DATE_INPUTS_MIGRATION.fileName && m.fileName!==AUDIT_PREDECESSOR_LOOKUP_MIGRATION.fileName && m.fileName!==TIMETABLE_DATED_DIFF_PROJECTION_MIGRATION.fileName && m.fileName!==MAKEUP_LEGACY_PAIR_ADOPTION_MIGRATION.fileName && m.fileName!==TIMETABLE_DATE_OVERRIDE_NATIVE_READER_MIGRATION.fileName && m.fileName!==LEGACY_CONTEXT_ADOPTION_REUSE_MIGRATION.fileName && m.fileName!==LEGACY_ADOPTION_PAIR_REUSE_MIGRATION.fileName && m.fileName!==TIMETABLE_CLOSE_VALIDATION_PROOF_MIGRATION.fileName && m.fileName!==MAKEUP_SNAPSHOT_OWNERSHIP_MIGRATION.fileName && m.fileName!==TIMETABLE_READER_WEEKLY_ARRAYS_MIGRATION.fileName && ![TEXTBOOK_PURCHASE_SUMMARY_SINGLE_SOURCE_MIGRATION,...CURRENT_WARNING_RELEASE_MIGRATIONS,...MAKEUP_APPROVAL_RELEASE_MIGRATIONS,CLASS_CLOSE_REMOVE_ONLY_MIGRATION,...TEXTBOOK_API_RELEASE_MIGRATIONS,TEXTBOOK_DYNAMIC_ROSTER_MIGRATION,SKIP_EMPTY_LEGACY_MAKEUP_CONTEXT_MIGRATION,TEXTBOOK_CLASS_CLASSIFICATION_MIGRATION,TEXTBOOK_RECONCILIATION_STUDENT_UID_MIGRATION,PUBLIC_CLASSES_SUMMARY_SCALAR_MIGRATION,INDEPENDENT_APP_SESSION_BRIDGE_MIGRATION,RETEST_CENTRAL_COHORT_MIGRATION,OPS_STATS_REUSE_MIGRATION,...REGISTRATION_CONSULTATION_PROGRESS_MIGRATIONS,REGISTRATION_SPLIT_LIST_VIEWS_MIGRATION,REGISTRATION_CONSULTATION_DECLINE_MIGRATION,...DESK_V2_MIGRATIONS,DESK_HANDOFF_RETENTION_MIGRATION,REGISTRATION_INTEGRATED_COUNTER_MIGRATION,REGISTRATION_INTEGRATED_VALIDATION_MIGRATION,DESK_LEGACY_CANCELLATION_MIGRATION,...DESK_NAMELESS_MIGRATIONS,REGISTRATION_OWNER_SCOPE_MIGRATION,REGISTRATION_VISIT_BOOKING_MIGRATION,...REGISTRATION_START_LESSON_MIGRATIONS,REGISTRATION_LIST_FACETS_MIGRATION,GENERATION_MANUAL_CONFLICT_MIGRATION,NORMALIZED_LESSON_PARITY_MIGRATION,MANUAL_SESSION_OCCUPANCY_GUARD_MIGRATION,ALLOW_SCHEDULE_OVERLAP_MIGRATION,ALLOW_SAME_DAY_MAKEUP_APPROVAL_MIGRATION,RETEST_ADMIN_DIRECTOR_COHORT_MIGRATION,ALLOW_UNRESTRICTED_REGISTRATION_WORKFLOW_STATUS_MIGRATION,WAVE2_WAITLIST_TEXTBOOK_PERF_HISTORY_SUBJECTS_MIGRATION,CLASS_CLOSE_AUTO_RELEASE_PLANNED_ENROLLMENTS_MIGRATION,STRUCTURAL_LIFECYCLE_HYGIENE_MIGRATION].some(pin=>pin.fileName===m.fileName));
 assert.equal(reviewedLegacy.length,156,'AI canonical manifest inventory');
 assert.deepEqual(reviewedLegacy.at(-1),MAIN_MIGRATION,'current migration manifest drift');
 assert.equal(hash(JSON.stringify(reviewedLegacy.slice(0,-1))),REVIEWED_MANIFEST_PREFIX_SHA256,'current migration manifest drift');
 assert.equal(manifest.orderedNewMigrations.length,246,'AI canonical manifest inventory');
 const expected=[...reviewedLegacy,...CURRENT_WITHDRAWAL_MIGRATIONS,THREAD_REPLY_MIGRATION,NONEXPIRING_CHAT_MIGRATION,...CURRENT_PR126_MIGRATIONS,TIMETABLE_VALIDATION_MIGRATION,...TIMETABLE_CLOSE_MIGRATIONS,REGISTRATION_ENROLLMENT_MIGRATION,TIMETABLE_BATCH_SAVE_MIGRATION,ACADEMIC_CALENDAR_MOVE_MIGRATION,WORD_RETEST_COMPLETED_FAILED_MIGRATION,OPTIONAL_CLASSROOM_MIGRATION,CLASS_LESSON_INPUT_MIGRATION,CLASS_BASIC_INFO_INPUT_MIGRATION,TIMETABLE_PRESET_OWNED_MIGRATION,CLASS_PUBLIC_MEMO_MIGRATION,MANAGEMENT_CLASS_OWNERSHIP_MIGRATION,DASHBOARD_ROLE_SCOPE_MIGRATION,MAKEUP_RENDER_BRIDGE_MIGRATION,TEACHER_OWN_REQUEST_MIGRATION,MAKEUP_SUBJECT_DIRECTOR_MIGRATION,CLASS_MONTH_SUMMARY_MIGRATION,CLASS_CLOSE_OCCUPANCY_MIGRATION,MAKEUP_SEOUL_TIME_MIGRATION,TIMETABLE_PER_DATE_INPUTS_MIGRATION,AUDIT_PREDECESSOR_LOOKUP_MIGRATION,TIMETABLE_DATED_DIFF_PROJECTION_MIGRATION,MAKEUP_LEGACY_PAIR_ADOPTION_MIGRATION,TIMETABLE_DATE_OVERRIDE_NATIVE_READER_MIGRATION,LEGACY_CONTEXT_ADOPTION_REUSE_MIGRATION,LEGACY_ADOPTION_PAIR_REUSE_MIGRATION,TIMETABLE_CLOSE_VALIDATION_PROOF_MIGRATION,MAKEUP_SNAPSHOT_OWNERSHIP_MIGRATION,TIMETABLE_READER_WEEKLY_ARRAYS_MIGRATION,TEXTBOOK_PURCHASE_SUMMARY_SINGLE_SOURCE_MIGRATION,...CURRENT_WARNING_RELEASE_MIGRATIONS,...MAKEUP_APPROVAL_RELEASE_MIGRATIONS,CLASS_CLOSE_REMOVE_ONLY_MIGRATION,...TEXTBOOK_API_RELEASE_MIGRATIONS,TEXTBOOK_DYNAMIC_ROSTER_MIGRATION,SKIP_EMPTY_LEGACY_MAKEUP_CONTEXT_MIGRATION,TEXTBOOK_CLASS_CLASSIFICATION_MIGRATION,TEXTBOOK_RECONCILIATION_STUDENT_UID_MIGRATION,PUBLIC_CLASSES_SUMMARY_SCALAR_MIGRATION,INDEPENDENT_APP_SESSION_BRIDGE_MIGRATION,RETEST_CENTRAL_COHORT_MIGRATION,OPS_STATS_REUSE_MIGRATION,...REGISTRATION_CONSULTATION_PROGRESS_MIGRATIONS,REGISTRATION_SPLIT_LIST_VIEWS_MIGRATION,REGISTRATION_CONSULTATION_DECLINE_MIGRATION,...DESK_V2_MIGRATIONS,DESK_HANDOFF_RETENTION_MIGRATION,REGISTRATION_INTEGRATED_COUNTER_MIGRATION,REGISTRATION_INTEGRATED_VALIDATION_MIGRATION,DESK_LEGACY_CANCELLATION_MIGRATION,...DESK_NAMELESS_MIGRATIONS,REGISTRATION_OWNER_SCOPE_MIGRATION,REGISTRATION_VISIT_BOOKING_MIGRATION,...REGISTRATION_START_LESSON_MIGRATIONS,REGISTRATION_LIST_FACETS_MIGRATION,GENERATION_MANUAL_CONFLICT_MIGRATION,NORMALIZED_LESSON_PARITY_MIGRATION,MANUAL_SESSION_OCCUPANCY_GUARD_MIGRATION,ALLOW_SCHEDULE_OVERLAP_MIGRATION,ALLOW_SAME_DAY_MAKEUP_APPROVAL_MIGRATION,RETEST_ADMIN_DIRECTOR_COHORT_MIGRATION,ALLOW_UNRESTRICTED_REGISTRATION_WORKFLOW_STATUS_MIGRATION,WAVE2_WAITLIST_TEXTBOOK_PERF_HISTORY_SUBJECTS_MIGRATION,CLASS_CLOSE_AUTO_RELEASE_PLANNED_ENROLLMENTS_MIGRATION,STRUCTURAL_LIFECYCLE_HYGIENE_MIGRATION].sort((left,right)=>left.fileName<right.fileName?-1:left.fileName>right.fileName?1:0);
 assert.deepEqual(manifest.orderedNewMigrations,expected,'current migration manifest drift');
 // The two independently pinned registration files sort before the already reviewed
 // passive retention prerequisite. Keep the original Desk predecessor view exact.
 const deskReleaseManifest=manifest.orderedNewMigrations.filter(m=>m.fileName!==REGISTRATION_INTEGRATED_COUNTER_MIGRATION.fileName && m.fileName!==REGISTRATION_INTEGRATED_VALIDATION_MIGRATION.fileName);
 assert.equal(hash(JSON.stringify(deskReleaseManifest.slice(0,225))),'0a47d2db1bf48032e2b9c0e7e2c6a5707bf7b28d1c31cf137811c0cf265ee9d5','desk retention must preserve all 225 predecessor pins');
 assert.equal(hash(JSON.stringify(deskReleaseManifest.slice(0,226))),'9b8d38915970d57e008d99eaf764f21f83d1e0e0f1f19a96d8775ce1c38aa7ba','desk occurrence hotfix must preserve all 226 Desk predecessor pins');
 assert.equal(hash(JSON.stringify(manifest.orderedNewMigrations.slice(0,229))),'338b4502c52f164b2202cf28ab261cc1f8b1e94dcfcb2006f5f3de7bed554048','nameless handoffs must preserve all 229 predecessor pins');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',MAIN_MIGRATION.fileName))),MAIN_MIGRATION.sha256,'reviewed main migration source drift');
 for(const m of CURRENT_WITHDRAWAL_MIGRATIONS)assert.equal(hash(await readFile(join(root,'supabase/migrations',m.fileName))),m.sha256,'reviewed withdrawal migration source drift');
 for(const m of CURRENT_PR126_MIGRATIONS)assert.equal(hash(await readFile(join(root,'supabase/migrations',m.fileName))),m.sha256,'reviewed PR126 migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',TIMETABLE_VALIDATION_MIGRATION.fileName))),TIMETABLE_VALIDATION_MIGRATION.sha256,'timetable validation migration source drift');
 for(const m of TIMETABLE_CLOSE_MIGRATIONS)assert.equal(hash(await readFile(join(root,'supabase/migrations',m.fileName))),m.sha256,'timetable close migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',REGISTRATION_ENROLLMENT_MIGRATION.fileName))),REGISTRATION_ENROLLMENT_MIGRATION.sha256,'registration enrollment migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',TIMETABLE_BATCH_SAVE_MIGRATION.fileName))),TIMETABLE_BATCH_SAVE_MIGRATION.sha256,'timetable batch migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',ACADEMIC_CALENDAR_MOVE_MIGRATION.fileName))),ACADEMIC_CALENDAR_MOVE_MIGRATION.sha256,'academic calendar move migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',WORD_RETEST_COMPLETED_FAILED_MIGRATION.fileName))),WORD_RETEST_COMPLETED_FAILED_MIGRATION.sha256,'completed failed word-retest migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',OPTIONAL_CLASSROOM_MIGRATION.fileName))),OPTIONAL_CLASSROOM_MIGRATION.sha256,'optional classroom migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',CLASS_LESSON_INPUT_MIGRATION.fileName))),CLASS_LESSON_INPUT_MIGRATION.sha256,'class lesson input migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',CLASS_BASIC_INFO_INPUT_MIGRATION.fileName))),CLASS_BASIC_INFO_INPUT_MIGRATION.sha256,'class basic info input migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',TIMETABLE_PRESET_OWNED_MIGRATION.fileName))),TIMETABLE_PRESET_OWNED_MIGRATION.sha256,'timetable preset owned migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',CLASS_PUBLIC_MEMO_MIGRATION.fileName))),CLASS_PUBLIC_MEMO_MIGRATION.sha256,'class public memo migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',MANAGEMENT_CLASS_OWNERSHIP_MIGRATION.fileName))),MANAGEMENT_CLASS_OWNERSHIP_MIGRATION.sha256,'management class ownership migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',DASHBOARD_ROLE_SCOPE_MIGRATION.fileName))),DASHBOARD_ROLE_SCOPE_MIGRATION.sha256,'dashboard role scope migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',MAKEUP_RENDER_BRIDGE_MIGRATION.fileName))),MAKEUP_RENDER_BRIDGE_MIGRATION.sha256,'makeup render bridge migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',MAKEUP_SUBJECT_DIRECTOR_MIGRATION.fileName))),MAKEUP_SUBJECT_DIRECTOR_MIGRATION.sha256,'makeup subject director migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',TEACHER_OWN_REQUEST_MIGRATION.fileName))),TEACHER_OWN_REQUEST_MIGRATION.sha256,'teacher own request migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',CLASS_MONTH_SUMMARY_MIGRATION.fileName))),CLASS_MONTH_SUMMARY_MIGRATION.sha256,'class month summary migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',CLASS_CLOSE_OCCUPANCY_MIGRATION.fileName))),CLASS_CLOSE_OCCUPANCY_MIGRATION.sha256,'class close occupancy migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',MAKEUP_SEOUL_TIME_MIGRATION.fileName))),MAKEUP_SEOUL_TIME_MIGRATION.sha256,'makeup Seoul time migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',TIMETABLE_PER_DATE_INPUTS_MIGRATION.fileName))),TIMETABLE_PER_DATE_INPUTS_MIGRATION.sha256,'timetable per-date inputs migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',AUDIT_PREDECESSOR_LOOKUP_MIGRATION.fileName))),AUDIT_PREDECESSOR_LOOKUP_MIGRATION.sha256,'audit predecessor lookup migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',TIMETABLE_DATED_DIFF_PROJECTION_MIGRATION.fileName))),TIMETABLE_DATED_DIFF_PROJECTION_MIGRATION.sha256,'timetable dated diff projection migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',MAKEUP_LEGACY_PAIR_ADOPTION_MIGRATION.fileName))),MAKEUP_LEGACY_PAIR_ADOPTION_MIGRATION.sha256,'makeup legacy pair adoption migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',TIMETABLE_DATE_OVERRIDE_NATIVE_READER_MIGRATION.fileName))),TIMETABLE_DATE_OVERRIDE_NATIVE_READER_MIGRATION.sha256,'timetable date override native reader migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',LEGACY_CONTEXT_ADOPTION_REUSE_MIGRATION.fileName))),LEGACY_CONTEXT_ADOPTION_REUSE_MIGRATION.sha256,'legacy context adoption reuse migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',LEGACY_ADOPTION_PAIR_REUSE_MIGRATION.fileName))),LEGACY_ADOPTION_PAIR_REUSE_MIGRATION.sha256,'legacy adoption pair reuse migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',TIMETABLE_CLOSE_VALIDATION_PROOF_MIGRATION.fileName))),TIMETABLE_CLOSE_VALIDATION_PROOF_MIGRATION.sha256,'timetable close validation proof migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',MAKEUP_SNAPSHOT_OWNERSHIP_MIGRATION.fileName))),MAKEUP_SNAPSHOT_OWNERSHIP_MIGRATION.sha256,'makeup snapshot ownership migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',TIMETABLE_READER_WEEKLY_ARRAYS_MIGRATION.fileName))),TIMETABLE_READER_WEEKLY_ARRAYS_MIGRATION.sha256,'timetable weekly arrays migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',TEXTBOOK_PURCHASE_SUMMARY_SINGLE_SOURCE_MIGRATION.fileName))),TEXTBOOK_PURCHASE_SUMMARY_SINGLE_SOURCE_MIGRATION.sha256,'textbook purchase summary migration source drift');
 for(const m of TEXTBOOK_API_RELEASE_MIGRATIONS)assert.equal(hash(await readFile(join(root,'supabase/migrations',m.fileName))),m.sha256,'textbook API migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',TEXTBOOK_DYNAMIC_ROSTER_MIGRATION.fileName))),TEXTBOOK_DYNAMIC_ROSTER_MIGRATION.sha256,'textbook roster migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',SKIP_EMPTY_LEGACY_MAKEUP_CONTEXT_MIGRATION.fileName))),SKIP_EMPTY_LEGACY_MAKEUP_CONTEXT_MIGRATION.sha256,'bounded makeup occupancy migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',PUBLIC_CLASSES_SUMMARY_SCALAR_MIGRATION.fileName))),PUBLIC_CLASSES_SUMMARY_SCALAR_MIGRATION.sha256,'public classes summary scalar source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',INDEPENDENT_APP_SESSION_BRIDGE_MIGRATION.fileName))),INDEPENDENT_APP_SESSION_BRIDGE_MIGRATION.sha256,'independent app session bridge source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',RETEST_CENTRAL_COHORT_MIGRATION.fileName))),RETEST_CENTRAL_COHORT_MIGRATION.sha256,'retest central cohort source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',REGISTRATION_CONSULTATION_DECLINE_MIGRATION.fileName))),REGISTRATION_CONSULTATION_DECLINE_MIGRATION.sha256,'consultation decline migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/tests/registration_consultation_progress_test.sql'))),'54ff7b5ae42958414d455e612b2104c17d3bcae1a1917c9fd167fd98384be344','historical #360 regression source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',REGISTRATION_INTEGRATED_COUNTER_MIGRATION.fileName))),REGISTRATION_INTEGRATED_COUNTER_MIGRATION.sha256,'registration integrated counter migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',REGISTRATION_INTEGRATED_VALIDATION_MIGRATION.fileName))),REGISTRATION_INTEGRATED_VALIDATION_MIGRATION.sha256,'registration integrated validation migration source drift');
 for(const m of REGISTRATION_CONSULTATION_PROGRESS_MIGRATIONS)assert.equal(hash(await readFile(join(root,'supabase/migrations',m.fileName))),m.sha256,'registration consultation migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',REGISTRATION_SPLIT_LIST_VIEWS_MIGRATION.fileName))),REGISTRATION_SPLIT_LIST_VIEWS_MIGRATION.sha256,'registration split list views migration source drift');
 for(const m of DESK_V2_MIGRATIONS)assert.equal(hash(await readFile(join(root,'supabase/migrations',m.fileName))),m.sha256,'desk v2 migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',DESK_HANDOFF_RETENTION_MIGRATION.fileName))),DESK_HANDOFF_RETENTION_MIGRATION.sha256,'desk retention migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/rollbacks',DESK_HANDOFF_RETENTION_MIGRATION.fileName))),DESK_HANDOFF_RETENTION_ROLLBACK_SHA256,'desk retention rollback source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',DESK_LEGACY_CANCELLATION_MIGRATION.fileName))),DESK_LEGACY_CANCELLATION_MIGRATION.sha256,'desk occurrence migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/rollbacks',DESK_LEGACY_CANCELLATION_MIGRATION.fileName))),DESK_LEGACY_CANCELLATION_ROLLBACK_SHA256,'desk occurrence rollback source drift');
 for(const m of DESK_NAMELESS_MIGRATIONS)assert.equal(hash(await readFile(join(root,'supabase/migrations',m.fileName))),m.sha256,'nameless handoffs migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/rollbacks',DESK_NAMELESS_MIGRATIONS[1].fileName))),DESK_NAMELESS_ROLLBACK_SHA256,'nameless handoffs rollback source drift');
 assert.equal(hash(JSON.stringify(manifest.orderedNewMigrations.slice(0,231))),'5178e9b2da9a05ee24d9c0d78667b13ff89b2e1361594ab2ac6b6daa279e50a0','registration owner scope must preserve all 231 predecessor pins');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',REGISTRATION_OWNER_SCOPE_MIGRATION.fileName))),REGISTRATION_OWNER_SCOPE_MIGRATION.sha256,'registration owner scope migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/rollbacks',REGISTRATION_OWNER_SCOPE_MIGRATION.fileName))),REGISTRATION_OWNER_SCOPE_ROLLBACK_SHA256,'registration owner scope rollback source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',REGISTRATION_VISIT_BOOKING_MIGRATION.fileName))),REGISTRATION_VISIT_BOOKING_MIGRATION.sha256,'registration visit booking migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/rollbacks',REGISTRATION_VISIT_BOOKING_MIGRATION.fileName))),REGISTRATION_VISIT_BOOKING_ROLLBACK_SHA256,'registration visit booking rollback source drift');
 for(const [i,pin] of REGISTRATION_START_LESSON_MIGRATIONS.entries()){
  assert.equal(hash(await readFile(join(root,'supabase/migrations',pin.fileName))),pin.sha256,'registration start lesson migration drift');
  assert.equal(hash(await readFile(join(root,'supabase/rollbacks',pin.fileName))),REGISTRATION_START_LESSON_ROLLBACK_SHA256[i],'registration start lesson rollback drift');
 }
 assert.equal(hash(await readFile(join(root,'supabase/migrations',REGISTRATION_LIST_FACETS_MIGRATION.fileName))),REGISTRATION_LIST_FACETS_MIGRATION.sha256,'registration list facets migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/rollbacks',REGISTRATION_LIST_FACETS_MIGRATION.fileName))),REGISTRATION_LIST_FACETS_ROLLBACK_SHA256,'registration list facets rollback source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',GENERATION_MANUAL_CONFLICT_MIGRATION.fileName))),GENERATION_MANUAL_CONFLICT_MIGRATION.sha256,'generation manual conflict migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',NORMALIZED_LESSON_PARITY_MIGRATION.fileName))),NORMALIZED_LESSON_PARITY_MIGRATION.sha256,'normalized lesson parity migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/rollbacks',NORMALIZED_LESSON_PARITY_MIGRATION.fileName))),NORMALIZED_LESSON_PARITY_ROLLBACK_SHA256,'normalized lesson parity rollback source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',MANUAL_SESSION_OCCUPANCY_GUARD_MIGRATION.fileName))),MANUAL_SESSION_OCCUPANCY_GUARD_MIGRATION.sha256,'manual session occupancy guard migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/rollbacks',MANUAL_SESSION_OCCUPANCY_GUARD_MIGRATION.fileName))),MANUAL_SESSION_OCCUPANCY_GUARD_ROLLBACK_SHA256,'manual session occupancy guard rollback source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',ALLOW_SCHEDULE_OVERLAP_MIGRATION.fileName))),ALLOW_SCHEDULE_OVERLAP_MIGRATION.sha256,'allow schedule overlap migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/rollbacks',ALLOW_SCHEDULE_OVERLAP_MIGRATION.fileName))),ALLOW_SCHEDULE_OVERLAP_ROLLBACK_SHA256,'allow schedule overlap rollback source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',ALLOW_SAME_DAY_MAKEUP_APPROVAL_MIGRATION.fileName))),ALLOW_SAME_DAY_MAKEUP_APPROVAL_MIGRATION.sha256,'allow same-day makeup approval migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/rollbacks',ALLOW_SAME_DAY_MAKEUP_APPROVAL_MIGRATION.fileName))),ALLOW_SAME_DAY_MAKEUP_APPROVAL_ROLLBACK_SHA256,'allow same-day makeup approval rollback source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',RETEST_ADMIN_DIRECTOR_COHORT_MIGRATION.fileName))),RETEST_ADMIN_DIRECTOR_COHORT_MIGRATION.sha256,'retest admin director cohort migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/rollbacks',RETEST_ADMIN_DIRECTOR_COHORT_MIGRATION.fileName))),RETEST_ADMIN_DIRECTOR_COHORT_ROLLBACK_SHA256,'retest admin director cohort rollback source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',ALLOW_UNRESTRICTED_REGISTRATION_WORKFLOW_STATUS_MIGRATION.fileName))),ALLOW_UNRESTRICTED_REGISTRATION_WORKFLOW_STATUS_MIGRATION.sha256,'allow unrestricted registration workflow status migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/rollbacks',ALLOW_UNRESTRICTED_REGISTRATION_WORKFLOW_STATUS_MIGRATION.fileName))),ALLOW_UNRESTRICTED_REGISTRATION_WORKFLOW_STATUS_ROLLBACK_SHA256,'allow unrestricted registration workflow status rollback source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',WAVE2_WAITLIST_TEXTBOOK_PERF_HISTORY_SUBJECTS_MIGRATION.fileName))),WAVE2_WAITLIST_TEXTBOOK_PERF_HISTORY_SUBJECTS_MIGRATION.sha256,'wave2 waitlist textbook perf history subjects migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/rollbacks',WAVE2_WAITLIST_TEXTBOOK_PERF_HISTORY_SUBJECTS_MIGRATION.fileName))),WAVE2_WAITLIST_TEXTBOOK_PERF_HISTORY_SUBJECTS_ROLLBACK_SHA256,'wave2 waitlist textbook perf history subjects rollback source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',CLASS_CLOSE_AUTO_RELEASE_PLANNED_ENROLLMENTS_MIGRATION.fileName))),CLASS_CLOSE_AUTO_RELEASE_PLANNED_ENROLLMENTS_MIGRATION.sha256,'class close auto release planned enrollments migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/rollbacks',CLASS_CLOSE_AUTO_RELEASE_PLANNED_ENROLLMENTS_MIGRATION.fileName))),CLASS_CLOSE_AUTO_RELEASE_PLANNED_ENROLLMENTS_ROLLBACK_SHA256,'class close auto release planned enrollments rollback source drift');
 assert.equal(hash(await readFile(join(root,'supabase/ops/desk-handoff-retention-activate.sql'))),DESK_HANDOFF_RETENTION_ACTIVATION_SHA256,'desk retention activation source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',OPS_STATS_REUSE_MIGRATION.fileName))),OPS_STATS_REUSE_MIGRATION.sha256,'ops stats reuse migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/rollbacks',OPS_STATS_REUSE_MIGRATION.fileName))),'828b45b903ba83a30fcbbd7bdab2fb9bdb8141282784b5a1e90ea8c8afd4daa8','ops stats reuse rollback source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',TEXTBOOK_RECONCILIATION_STUDENT_UID_MIGRATION.fileName))),TEXTBOOK_RECONCILIATION_STUDENT_UID_MIGRATION.sha256,'textbook reconciliation UID index source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',TEXTBOOK_CLASS_CLASSIFICATION_MIGRATION.fileName))),TEXTBOOK_CLASS_CLASSIFICATION_MIGRATION.sha256,'textbook class classification migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/migrations',CLASS_CLOSE_REMOVE_ONLY_MIGRATION.fileName))),CLASS_CLOSE_REMOVE_ONLY_MIGRATION.sha256,'remove-only close migration source drift');
 assert.equal(hash(await readFile(join(root,'supabase/rollbacks',CLASS_CLOSE_REMOVE_ONLY_MIGRATION.fileName))),'93caca58e13ea2690c601376561c7a3662b62b72477c8bfad2f8f103d1d5aceb','remove-only close rollback source drift');
 for(const m of [...CURRENT_WARNING_RELEASE_MIGRATIONS,...MAKEUP_APPROVAL_RELEASE_MIGRATIONS])assert.equal(hash(await readFile(join(root,'supabase/migrations',m.fileName))),m.sha256,'current warning migration source drift');
 assert.deepEqual(manifest.orderedNewMigrations.filter(m=>m.fileName.includes('_ai_agent_') || m.fileName.includes('_agent_personal_dashboard_read') || m.fileName.includes('_agent_personal_dashboard_read') || m.fileName.includes('_agent_personal_dashboard_read')),CURRENT_AI_MIGRATIONS,'current migration manifest drift');
 for(const m of CURRENT_AI_MIGRATIONS)assert.equal(hash(await readFile(join(root,'supabase/migrations',m.fileName))),m.sha256,'accepted migration source drift');
 const sourceHead=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',env:{PATH:process.env.PATH,LANG:'C'}}).trim();
 assert.match(sourceHead,/^[a-f0-9]{40}$/u);
 return {sourceHead,closure,migrations:CURRENT_AI_MIGRATIONS};
}
// Database setup and unrelated probes do not create captured DTOs. Keep the
// original run identity and start the unchanged freshness window exactly once,
// immediately before the first producer is allowed to execute.
export async function beginAiCapturePhase(phase,readSource,now=Date.now) {
 if(phase.captureStartedAt!==null){
  assert.ok(Number.isSafeInteger(phase.captureStartedAt)&&phase.captureStartedAt>=phase.startedAt,'capture phase timestamp invalid');
  return phase.captureStartedAt;
 }
 assert.deepEqual(await readSource(),phase.before,'capture phase source drift');
 const started=now();
 assert.ok(Number.isSafeInteger(started)&&Number.isSafeInteger(phase.startedAt)&&phase.startedAt>0&&started>=phase.startedAt,'capture phase timestamp invalid');
 phase.captureStartedAt=started;
 return started;
}
export function validateAiReceipt(receipt,{expected,source,raw,identity,now=Date.now()}){
 assert.equal(receipt?.version,1,'receipt version');
 assert.match(expected?.runId??'',/^[a-f0-9]{32}$/u);assert.match(expected?.nonce??'',/^[a-f0-9]{64}$/u);
 assert.equal(receipt.runId,expected.runId,'receipt stale run');assert.equal(receipt.nonce,expected.nonce,'receipt stale nonce');
 assert.equal(receipt.startedAt,expected.startedAt,'receipt stale start');
 assert.equal(receipt.captureStartedAt,expected.captureStartedAt,'receipt stale capture start');
 assert.ok([receipt.startedAt,receipt.captureStartedAt,receipt.finishedAt,now].every(value=>Number.isSafeInteger(value)&&value>0),'receipt timestamp invalid');
 assert.ok(receipt.startedAt<=receipt.captureStartedAt && receipt.captureStartedAt<=receipt.finishedAt && receipt.finishedAt<=now && now-receipt.captureStartedAt<900_000,'receipt time window');
 assert.deepEqual(receipt.before,source,'receipt stale source');assert.deepEqual(receipt.after,source,'receipt closure drift');
 const expectedSqlTests=expected.sqlTests===undefined?AI_SQL_TESTS:expected.sqlTests;
 assert.ok(isApprovedAiSqlInventory(expectedSqlTests),'receipt expected SQL inventory');
 assert.deepEqual(receipt.sqlTests,expectedSqlTests,'receipt SQL inventory');
 assert.deepEqual(receipt.probes,approvedAiProbesForSqlInventory(expectedSqlTests),'receipt probe inventory');
 assert.deepEqual(receipt.migrations,CURRENT_AI_MIGRATIONS,'receipt migration drift');
 assert.deepEqual(receipt.credentialPrefix,{...AI_CREDENTIAL_PREFIX,committed:true},'committed credential-prefix evidence required');
 assert.deepEqual(Object.keys(receipt.captures).sort(),['chat','http']);
 for(const [name,producer]of Object.entries(AI_PRODUCERS)){
  const c=receipt.captures[name];assert.equal(c.producer,producer.path);assert.equal(c.sourceSha256,source.closure.find(row=>row.path===producer.path).sha256);
  assert.equal(c.file,producer.file);assert.match(c.sha256,/^[a-f0-9]{64}$/u);assert.ok(c.bytes>0);
 }
 const capture=receipt.captures[identity];assert.ok(capture);
 assert.equal(capture.sha256,hash(raw),'raw capture drift');assert.equal(capture.bytes,raw.length,'raw capture length');
 return true;
}
export async function readCurrentAiCapture(identity,env=process.env,root=ROOT){
 assert.ok(env.TASK_AI_RECEIPT && env.TASK_AI_CAPTURE_DIRECTORY,'current-run capture receipt required');
 const directory=env.TASK_AI_CAPTURE_DIRECTORY;
 const directoryStat=await lstat(directory);assert.ok(directoryStat.isDirectory());assert.equal(directoryStat.mode&0o777,0o700);
 const receiptPath=join(directory,'receipt.json');assert.equal(env.TASK_AI_RECEIPT,receiptPath);
 const receiptStat=await lstat(receiptPath);assert.ok(receiptStat.isFile());assert.equal(receiptStat.mode&0o777,0o600);
 const receipt=JSON.parse(await readFile(receiptPath));
 const source=await snapshotAiSource(root),payloads={};
 for(const name of Object.keys(AI_PRODUCERS)){
  const rawPath=join(directory,AI_PRODUCERS[name].file),rawStat=await lstat(rawPath);assert.ok(rawStat.isFile());assert.equal(rawStat.mode&0o777,0o600);
  const raw=await readFile(rawPath);
  validateAiReceipt(receipt,{expected:{runId:env.TASK_AI_RUN_ID,nonce:env.TASK_AI_RUN_NONCE,startedAt:Number(env.TASK_AI_STARTED_AT),captureStartedAt:Number(env.TASK_AI_CAPTURE_STARTED_AT),sqlTests:env.TASK_AI_SQL_TESTS===undefined?undefined:JSON.parse(env.TASK_AI_SQL_TESTS)},source,raw,identity:name});
  payloads[name]=raw;
 }
 return JSON.parse(payloads[identity].toString());
}

export const AI_SQL_TESTS = Object.freeze([
  "supabase/tests/agent_api_scoped_schedule_test.sql",
  "supabase/tests/agent_api_class_changes_test.sql",
  "supabase/tests/agent_management_calendar_test.sql",
  "supabase/tests/desk_handoffs_test.sql",
  "supabase/tests/desk_student_classroom_lookup_test.sql",
  "supabase/tests/student_enrollment_status_test.sql",
  "supabase/tests/management_numbered_pages_test.sql",
  "supabase/tests/management_page_reads_test.sql",
  "supabase/tests/class_detail_roster_counts_test.sql",
  "supabase/tests/class_public_memo_test.sql",
  "supabase/tests/class_period_membership_optional_test.sql",
  "supabase/tests/curriculum_scheduling_textbook_usage_test.sql",
  "supabase/tests/academic_curriculum_unscoped_period_test.sql",
  "supabase/tests/academic_scoped_reads_test.sql",
  "supabase/tests/operations_annual_board_range_test.sql",
  "supabase/tests/operations_calendar_inclusive_range_test.sql",
  "supabase/tests/timetable_continuous_class_scope_test.sql",
  "supabase/tests/timetable_guard_aggregation_test.sql",
  "supabase/tests/timetable_legacy_content_preservation_test.sql",
  "supabase/tests/timetable_lesson_save_performance_test.sql",
  "supabase/tests/timetable_makeup_domain_sqlstate_test.sql",
  "supabase/tests/timetable_normalized_time_matching_test.sql",
  "supabase/tests/timetable_nullable_classroom_test.sql",
  "supabase/tests/class_lesson_input_policy_test.sql",
  "supabase/tests/class_basic_info_input_policy_test.sql",
  "supabase/tests/class_lesson_input_save_performance_test.sql",
  "supabase/tests/timetable_operational_conflicts_test.sql",
  "supabase/tests/timetable_repeatable_read_guard_test.sql",
  "supabase/tests/timetable_serializable_guard_test.sql",
  "supabase/tests/timetable_plan_import_test.sql",
  "supabase/tests/timetable_plan_no_send_test.sql",
  "supabase/tests/timetable_plan_permissions_test.sql",
  "supabase/tests/timetable_plan_storage_test.sql",
  "supabase/tests/timetable_plan_batch_save_test.sql",
  "supabase/tests/timetable_preset_owned_placements_test.sql",
  "supabase/tests/timetable_plan_transfers_test.sql",
  "supabase/tests/timetable_schedule_mutation_safety_test.sql",
  "supabase/tests/timetable_scoped_occupancy_test.sql",
  "supabase/tests/academic_operations_numbered_pages_test.sql",
  "supabase/tests/performance_catalog_taxonomy_test.sql",
  "supabase/tests/makeup_approval_collision_candidates_test.sql",
  "supabase/tests/makeup_legacy_approval_occupancy_test.sql",
  "supabase/tests/makeup_numbered_pages_test.sql",
  "supabase/tests/makeup_numbered_optional_keys_test.sql",
  "supabase/tests/textbook_stock_count_atomic_test.sql",
  "supabase/tests/textbook_purchase_lifecycle_atomic_test.sql",
  "supabase/tests/textbook_workflow_numbered_reads_test.sql",
  "supabase/tests/textbook_workflow_purchase_cost_whitespace_test.sql",
  "supabase/tests/signup_identity_isolation_test.sql",
  "supabase/tests/textbook_sale_transition_atomic_test.sql",
  "supabase/tests/dashboard_statistics_sources_test.sql",
  "supabase/tests/dashboard_workload_test.sql",
  "supabase/tests/dashboard_conflict_task_producer_test.sql",
  "supabase/tests/ops_task_page_reads_test.sql",
  "supabase/tests/ops_task_numbered_pages_test.sql",
  "supabase/tests/ops_task_source_plan_budget_test.sql",
  "supabase/tests/active_registration_workflow_sqlstate_contract_test.sql",
  "supabase/tests/registration_consultation_saved_facts_counter_test.sql",
  "supabase/tests/registration_integrated_level_counter_test.sql",
  "supabase/tests/registration_integrated_level_role_contract_test.sql",
  "supabase/tests/registration_integrated_level_read_contract_test.sql",
  "supabase/tests/registration_integrated_waiting_count_test.sql",
  "supabase/tests/registration_integrated_constraints_validated_test.sql",
  "supabase/tests/registration_teacher_feedback_request_retirement_test.sql",
  "supabase/tests/registration_observation_status_independence_test.sql",
  "supabase/tests/registration_observation_booking_test.sql",
  "supabase/tests/registration_observation_class_lifecycle_test.sql",
  "supabase/tests/registration_notification_readiness_decoupling_test.sql",
  "supabase/tests/registration_flat_common_input_decoupling_test.sql",
  "supabase/tests/registration_subject_soft_archive_test.sql",
  "supabase/tests/registration_subject_snapshot_test.sql",
  "supabase/tests/registration_flat_case_creation_test.sql",
  "supabase/tests/registration_collaboration_write_role_test.sql",
  "supabase/tests/registration_archived_subject_delivery_fence_test.sql",
  "supabase/tests/registration_manager_write_and_integrity_fence_test.sql",
  "supabase/tests/registration_management_notification_explicit_v2_test.sql",
  "supabase/tests/registration_flat_fact_runtime_finalization_test.sql",
  "supabase/tests/registration_admission_order_independence_test.sql",
  "supabase/tests/registration_multiple_textbooks_test.sql",
  "supabase/tests/registration_admission_checklist_roster_consistency_test.sql",
  "supabase/tests/registration_level_test_result_parent_reconciliation_test.sql",
  "supabase/tests/notification_contract_drain_evidence_schema_repair_test.sql",
  "supabase/tests/registration_customer_reminder_claim_final_gate_test.sql",
  "supabase/tests/registration_customer_delivery_lookup_test.sql",
  "supabase/tests/registration_notification_settings_atomic_policy_test.sql",
  "supabase/tests/registration_visit_cancellation_explicit_test.sql",
  "supabase/tests/registration_case_customer_message_history_test.sql",
  "supabase/tests/registration_observation_explicit_chat_test.sql",
  "supabase/tests/registration_management_notification_preview_test.sql",
  "supabase/tests/registration_management_notification_owner_test.sql",
  "supabase/tests/registration_management_notification_source_recovery_test.sql",
  "supabase/tests/dashboard_google_chat_profile_mentions_test.sql",
  "supabase/tests/registration_manual_workflow_status_test.sql",
  "supabase/tests/operations_subject_completion_chat_test.sql",
  "supabase/tests/word_retest_google_chat_retirement_test.sql",
  "supabase/tests/standalone_approvals_retirement_test.sql",
  "supabase/tests/legacy_notification_retry_storm_test.sql",
  "supabase/tests/agent_past_lesson_state_correction_test.sql",
  "supabase/tests/timetable_default_projection_performance_test.sql",
  "supabase/tests/timetable_save_conflict_details_test.sql",
  "supabase/tests/timetable_validation_date_reuse_test.sql",
  "supabase/tests/timetable_reader_explicit_native_resolution_test.sql",
  "supabase/tests/timetable_shared_validation_workset_test.sql",
  "supabase/tests/timetable_close_gateway_validation_reuse_test.sql",
  "supabase/tests/legacy_context_binding_preparation_test.sql",
  "supabase/tests/timetable_unknown_snapshot_reader_fast_path_test.sql",
  "supabase/tests/ai_agent_chat_outbox_test.sql",
  "supabase/tests/ai_agent_chat_runtime_test.sql",
  "supabase/tests/ai_agent_credentials_test.sql",
  "supabase/tests/ai_agent_requests_authz_test.sql",
  "supabase/tests/ai_agent_requests_transition_test.sql",
  "supabase/tests/ai_agent_space_policy_test.sql",
  "supabase/tests/ai_agent_personal_owner_test.sql",
  "supabase/tests/agent_personal_dashboard_read_test.sql",
  "supabase/tests/ai_agent_thread_replies_test.sql",
  "supabase/tests/ai_agent_nonexpiring_chat_test.sql",
]);

// Preserve the existing main/AI run and register exactly the approved PR additions.
export const PR_AI_SQL_TESTS = Object.freeze([
  ...AI_SQL_TESTS.flatMap(path => path === "supabase/tests/makeup_legacy_approval_occupancy_test.sql"
    ? [path, "supabase/tests/makeup_legacy_pair_adoption_test.sql"]
    : path === "supabase/tests/class_public_memo_test.sql"
      ? [path, "supabase/tests/public_classes_summary_scalar_test.sql"] : [path]),
  "supabase/tests/dashboard_audit_predecessor_lookup_test.sql",
  "supabase/tests/timetable_date_override_native_reader_test.sql",
  "supabase/tests/legacy_context_adoption_reuse_test.sql",
  "supabase/tests/legacy_adoption_pair_reuse_test.sql",
  "supabase/tests/timetable_close_validation_proof_test.sql",
  "supabase/tests/timetable_reader_weekly_arrays_test.sql",
  "supabase/tests/textbook_purchase_summary_return_ledger_test.sql",
  "supabase/tests/class_close_atomic_roster_transition_test.sql",
  "supabase/tests/agent_api_class_students_test.sql",
  "supabase/tests/agent_compact_class_directory_test.sql",
  "supabase/tests/agent_legacy_class_directory_parity_test.sql",
  "supabase/tests/independent_app_session_bridge_test.sql",
  "supabase/tests/registration_list_owner_scope_test.sql",
  "supabase/tests/registration_visit_booking_required_test.sql",
  "supabase/tests/registration_enrollment_guarded_save_test.sql",
  "supabase/tests/registration_list_scope_facets_test.sql",
  "supabase/tests/normalized_lesson_schedule_domain_parity_test.sql",
  "supabase/tests/allow_schedule_overlap_writes_test.sql",
]);
export function isApprovedAiSqlInventory(tests){
 return Array.isArray(tests)&&[AI_SQL_TESTS,PR_AI_SQL_TESTS].some(expected=>
  tests.length===expected.length&&expected.every((path,index)=>tests[index]===path));
}

export const AI_PROBES = Object.freeze([
  "tests/probe-agent-class-edit-dto.mjs",
  "tests/probe-agent-calendar-dto.mjs",
  "tests/probe-public-class-memo-dto.mjs",
  "tests/probe-curriculum-scheduling-dto.mjs",
  "tests/probe-operations-annual-board-http.mjs",
  "tests/probe-timetable-batch-save-dto.mjs",
  "tests/probe-timetable-preset-owned-dto.mjs",
  "tests/probe-timetable-preset-owned-concurrency.mjs",
  "tests/probe-timetable-batch-save-concurrency.mjs",
  "tests/probe-makeup-approval-collision-dto.mjs",
  "tests/probe-textbook-stock-count-concurrency.mjs",
  "tests/probe-signup-identity-concurrency.mjs",
  "tests/probe-textbook-purchase-concurrency.mjs",
  "tests/probe-textbook-sale-transition-concurrency.mjs",
  "tests/probe-dashboard-workload-dto.mjs",
  "tests/probe-registration-subject-snapshot-concurrency.mjs",
  "tests/probe-registration-management-recovery-concurrency.mjs",
  "tests/probe-registration-visit-cancellation-dto.mjs",
  "tests/probe-ai-agent-auth-concurrency.mjs",
  "tests/probe-ai-agent-claim-concurrency.mjs",
  "tests/probe-ai-agent-space-policy-concurrency.mjs",
  "tests/probe-ai-agent-nonexpiring-concurrency.mjs",
  "tests/probe-ai-agent-chat-runtime-concurrency.mjs",
  "tests/probe-ai-agent-http-producer.mjs",
  "tests/probe-ai-agent-personal-integration.mjs",
  "tests/probe-ai-agent-thread-replies-concurrency.mjs",
  "tests/probe-timetable-nullable-room-concurrency.mjs",
]);

// The SQL and probe lists form one exact approved run. Mixing the main SQL
// inventory with PR probes (or the inverse) is not an approved full run.
export const PR_AI_PROBES = Object.freeze(['tests/probe-timetable-close-proof-phases.mjs', ...AI_PROBES.flatMap(path =>
  path === "tests/probe-makeup-approval-collision-dto.mjs"
    ? ["tests/probe-makeup-legacy-adoption-concurrency.mjs", path] : [path])]);
export function approvedAiProbesForSqlInventory(tests){
 if(!Array.isArray(tests))return null;
 for(const [sql,probes] of [[AI_SQL_TESTS,AI_PROBES],[PR_AI_SQL_TESTS,PR_AI_PROBES]]){
  if(tests.length===sql.length&&sql.every((path,index)=>tests[index]===path))return probes;
 }
 return null;
}
