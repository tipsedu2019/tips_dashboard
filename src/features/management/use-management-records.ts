"use client";

import { withReadDeadline } from "../../lib/read-deadline.ts";
import { DEFAULT_STUDENT_STATUS_FILTER } from "./student-enrollment-status.js";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { supabase } from "@/lib/supabase";
import {
  buildClassManagementStats,
  buildStudentManagementStats,
  buildTextbookManagementStats,
  normalizeClassManagementRecord,
  normalizeStudentManagementRecord,
  normalizeTextbookManagementRecord,
} from "./records.js";
import { buildCurriculumWorkspaceModel } from "../academic/records.js";
import { createManagementReadService, getAssignedClassTextbookIds } from "./management-service.js";
import type { ManagementListPageSize } from "./management-page-size";
import { createNumberedPageController, type NumberedPageSnapshot } from "@/lib/numbered-page-controller";
import { createManagementNumberedReadService, type ManagementNumberedSort } from "./management-numbered-service";
import { sanitizeManagementNumberedSort, type ManagementNumberedQuery } from "./management-numbered-state";
import type { ClassRosterPage } from "./class-enrollment-status-cell";

export type ManagementKind = "students" | "classes" | "textbooks";

export type ClassListStatus = { requested: string | null; accepted: string | null };

export type ManagementStat = {
  label: string;
  value: string;
  hint: string;
};

export type ManagementRow = {
  kind: ManagementKind;
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  badgeValue: string;
  status: string;
  statusValue: string;
  metaSummary: string;
  searchText: string;
  raw: Record<string, unknown>;
  metrics: Record<string, unknown>;
};

export type ClassFormReferences = {
  teacherCatalogs: Record<string, unknown>[];
  classroomCatalogs: Record<string, unknown>[];
  scienceSubjectAreas: Record<string, unknown>[];
};

const EMPTY_CLASS_FORM_REFERENCES: ClassFormReferences = {
  teacherCatalogs: [],
  classroomCatalogs: [],
  scienceSubjectAreas: [],
};

const MANAGEMENT_METADATA_CACHE_TTL_MS = 30_000;
const MANAGEMENT_METADATA_CACHE_MAX_ENTRIES = 20;

type ManagementMetadataCacheEntry = {
  authorizationScope: string;
  kind: ManagementKind;
  stats: { key: string; values: ManagementStat[] } | null;
  filterOptions: Record<string, unknown>;
  expiresAt: number;
};

const managementMetadataCache = new Map<string, ManagementMetadataCacheEntry>();

function readManagementMetadataCache(cacheKey: string, now = Date.now()) {
  if (!cacheKey) return null;
  const entry = managementMetadataCache.get(cacheKey);
  if (!entry) return null;
  if (now >= entry.expiresAt) {
    managementMetadataCache.delete(cacheKey);
    return null;
  }
  managementMetadataCache.delete(cacheKey);
  managementMetadataCache.set(cacheKey, entry);
  return entry;
}

function writeManagementMetadataCache(cacheKey: string, entry: ManagementMetadataCacheEntry) {
  if (!cacheKey) return;
  managementMetadataCache.delete(cacheKey);
  managementMetadataCache.set(cacheKey, entry);
  while (managementMetadataCache.size > MANAGEMENT_METADATA_CACHE_MAX_ENTRIES) {
    const oldestKey = managementMetadataCache.keys().next().value;
    if (oldestKey === undefined) break;
    managementMetadataCache.delete(oldestKey);
  }
}

function clearManagementMetadataCacheForScope(authorizationScope: string, kind: ManagementKind) {
  for (const [key, entry] of managementMetadataCache.entries()) {
    if (entry.authorizationScope === authorizationScope && entry.kind === kind) {
      managementMetadataCache.delete(key);
    }
  }
}

const CONFIG = {
  students: {
    table: "students",
    normalize: (row: Record<string, unknown>) =>
      normalizeStudentManagementRecord(row) as ManagementRow,
    buildStats: (rows: ManagementRow[]) =>
      buildStudentManagementStats(rows) as ManagementStat[],
  },
  classes: {
    table: "classes",
    normalize: (row: Record<string, unknown>) =>
      normalizeClassManagementRecord(row) as ManagementRow,
    buildStats: (rows: ManagementRow[]) =>
      buildClassManagementStats(rows) as ManagementStat[],
  },
  textbooks: {
    table: "textbooks",
    normalize: (row: Record<string, unknown>) =>
      normalizeTextbookManagementRecord(row) as ManagementRow,
    buildStats: (rows: ManagementRow[]) =>
      buildTextbookManagementStats(rows) as ManagementStat[],
  },
} satisfies Record<
  ManagementKind,
  {
    table: string;
    normalize: (row: Record<string, unknown>) => ManagementRow;
    buildStats: (rows: ManagementRow[]) => ManagementStat[];
  }
>;

function textValue(value: unknown) {
  return String(value || "").trim();
}

function normalizePeriodLabel(value: unknown) {
  return textValue(value)
    .replace(/\b(20\d{2})\s+\1(?=\s|$)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

const MANAGEMENT_TABLE_TIMEOUT_MS = 8000;

function isMissingRelationError(error: unknown) {
  const code = String((error as { code?: string })?.code || "").trim();
  const message = String((error as { message?: string })?.message || "").toLowerCase();

  return (
    code === "42P01" ||
    code === "PGRST205" ||
    message.includes("does not exist") ||
    message.includes("could not find the table")
  );
}

function isMissingColumnError(error: unknown) {
  const message = String((error as { message?: string })?.message || "").toLowerCase();
  return message.includes("column") &&
    (message.includes("does not exist") || message.includes("schema cache") || message.includes("could not find"));
}

function withTableTimeout<T>(request: PromiseLike<T>, table: string, optional: boolean): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((resolve, reject) => {
    timer = setTimeout(() => {
      if (optional) {
        resolve({ data: [], error: null } as T);
        return;
      }

      reject(new Error(`${table} 데이터를 불러오지 못했습니다.`));
    }, MANAGEMENT_TABLE_TIMEOUT_MS);
  });

  return Promise.race([Promise.resolve(request), timeout]).finally(() => {
    if (timer) {
      clearTimeout(timer);
    }
  });
}

async function readOptionalTable(table: string, columns = "*") {
  const { data, error } = await withTableTimeout(supabase!.from(table).select(columns), table, true);

  if (error) {
    if (isMissingRelationError(error) || isMissingColumnError(error)) {
      return [] as Record<string, unknown>[];
    }
    throw error;
  }

  return (data || []) as unknown as Record<string, unknown>[];
}

async function readActiveScienceSubjectAreas() {
  const { data, error } = await withTableTimeout(
    supabase!.rpc("list_active_science_subject_areas_v1"),
    "list_active_science_subject_areas_v1",
    true,
  );

  if (error) {
    const code = textValue((error as { code?: unknown })?.code);
    if (["42883", "PGRST202"].includes(code) || isMissingRelationError(error)) {
      return [] as Record<string, unknown>[];
    }
    throw error;
  }

  return (data || []) as unknown as Record<string, unknown>[];
}

function listValue(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map(textValue).filter(Boolean);
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return [];

    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map(textValue).filter(Boolean);
      }
    } catch {
      // String arrays may also be stored as comma-separated IDs.
    }

    return trimmed.split(",").map(textValue).filter(Boolean);
  }

  return [];
}

function toClassStudentSummary(student: Record<string, unknown> | undefined, id: string) {
  const studentName = textValue(student?.name);
  const recentIssue = textValue(
    student?.recent_issue ||
      student?.recentIssue ||
      student?.latest_issue ||
      student?.latestIssue ||
      student?.special_note ||
      student?.specialNote ||
      student?.important_note ||
      student?.importantNote,
  );

  return {
    id,
    name: studentName || "학생 정보 확인 필요",
    school: textValue(student?.school),
    grade: textValue(student?.grade),
    status: textValue(student?.status),
    contact: textValue(student?.contact || student?.phone || student?.student_contact || student?.studentContact),
    parentContact: textValue(student?.parent_contact || student?.parentContact || student?.guardian_contact || student?.guardianContact),
    counselingNote: textValue(student?.counseling_note || student?.counselingNote || student?.memo || student?.note),
    recentIssue,
  };
}

function attachClassStudentSummaries(
  classRow: Record<string, unknown>,
  studentsById: Map<string, Record<string, unknown>>,
) {
  const registeredIds = listValue(classRow.student_ids || classRow.studentIds);
  const waitlistIds = listValue(
    classRow.waitlist_student_ids ||
      classRow.waitlistStudentIds ||
      classRow.waitlist_ids ||
      classRow.waitlistIds,
  );

  return {
    ...classRow,
    registered_students: registeredIds.map((id) => toClassStudentSummary(studentsById.get(id), id)),
    registeredStudents: registeredIds.map((id) => toClassStudentSummary(studentsById.get(id), id)),
    waitlist_students: waitlistIds.map((id) => toClassStudentSummary(studentsById.get(id), id)),
    waitlistStudents: waitlistIds.map((id) => toClassStudentSummary(studentsById.get(id), id)),
  };
}

function toStudentClassSummary(classRow: Record<string, unknown> | undefined, id: string) {
  return {
    id,
    name: textValue(classRow?.name || classRow?.className || classRow?.class_name) || id,
    subject: textValue(classRow?.subject),
    teacher: textValue(classRow?.teacher || classRow?.teacher_name || classRow?.teacherName),
    classroom: textValue(classRow?.classroom || classRow?.room),
    schedule: textValue(classRow?.schedule),
  };
}

function attachStudentClassSummaries(
  studentRow: Record<string, unknown>,
  classesById: Map<string, Record<string, unknown>>,
) {
  const enrolledIds = listValue(studentRow.class_ids || studentRow.classIds);
  const waitlistIds = listValue(
    studentRow.waitlist_class_ids ||
      studentRow.waitlistClassIds ||
      studentRow.waitlist_ids ||
      studentRow.waitlistIds,
  );

  return {
    ...studentRow,
    enrolled_classes: enrolledIds.map((id) => toStudentClassSummary(classesById.get(id), id)),
    enrolledClasses: enrolledIds.map((id) => toStudentClassSummary(classesById.get(id), id)),
    waitlist_classes: waitlistIds.map((id) => toStudentClassSummary(classesById.get(id), id)),
    waitlistClasses: waitlistIds.map((id) => toStudentClassSummary(classesById.get(id), id)),
  };
}

function groupRowsByKey(rows: Record<string, unknown>[], key: string) {
  return rows.reduce<Map<string, Record<string, unknown>[]>>((result, row) => {
    const id = textValue(row[key]);
    if (!id) {
      return result;
    }
    const current = result.get(id) || [];
    current.push(row);
    result.set(id, current);
    return result;
  }, new Map());
}

function getStudentClassHistoryLabel(action: unknown, nextMode: unknown, previousMode: unknown) {
  const normalizedAction = textValue(action);
  const normalizedNextMode = textValue(nextMode);
  const normalizedPreviousMode = textValue(previousMode);
  const mode = normalizedNextMode || normalizedPreviousMode || normalizedAction;

  if (normalizedAction === "removed") {
    return "연결 해제";
  }
  if (mode === "waitlist") {
    return "대기 등록";
  }
  return "수강 등록";
}

function toStudentClassHistorySummary(
  historyRow: Record<string, unknown>,
  classesById: Map<string, Record<string, unknown>>,
) {
  const classId = textValue(historyRow.class_id || historyRow.classId);
  const classRow = classesById.get(classId);
  return {
    id: textValue(historyRow.id) || `${classId}-${textValue(historyRow.changed_at || historyRow.changedAt)}`,
    classId,
    className: textValue(classRow?.name || classRow?.class_name || classRow?.className) || classId,
    subject: textValue(classRow?.subject),
    teacher: textValue(classRow?.teacher || classRow?.teacher_name || classRow?.teacherName),
    action: textValue(historyRow.action),
    label: getStudentClassHistoryLabel(historyRow.action, historyRow.next_mode || historyRow.nextMode, historyRow.previous_mode || historyRow.previousMode),
    previousMode: textValue(historyRow.previous_mode || historyRow.previousMode),
    nextMode: textValue(historyRow.next_mode || historyRow.nextMode),
    changedAt: textValue(historyRow.changed_at || historyRow.changedAt || historyRow.created_at || historyRow.createdAt),
    memo: textValue(historyRow.memo),
  };
}

function toStudentTextbookHistorySummary(
  saleLine: Record<string, unknown>,
  textbooksById: Map<string, Record<string, unknown>>,
  classesById: Map<string, Record<string, unknown>>,
) {
  const textbookId = textValue(saleLine.textbook_id || saleLine.textbookId);
  const classId = textValue(saleLine.class_id || saleLine.classId);
  const textbook = textbooksById.get(textbookId);
  const classRow = classesById.get(classId);
  return {
    id: textValue(saleLine.id) || `${textbookId}-${classId}-${textValue(saleLine.created_at || saleLine.createdAt)}`,
    textbookId,
    title: textValue(textbook?.title || textbook?.name || saleLine.textbook_title || saleLine.textbookTitle) || textbookId,
    publisher: textValue(textbook?.publisher),
    classId,
    className: textValue(classRow?.name || classRow?.class_name || classRow?.className),
    quantity: Number(saleLine.quantity || 0),
    status: textValue(saleLine.status),
    chargeMonth: textValue(saleLine.charge_month || saleLine.chargeMonth),
    issuedAt: textValue(saleLine.issued_at || saleLine.issuedAt),
    createdAt: textValue(saleLine.created_at || saleLine.createdAt),
  };
}

function attachStudentHistorySummaries(
  studentRow: Record<string, unknown>,
  classHistoryByStudentId: Map<string, Record<string, unknown>[]>,
  textbookHistoryByStudentId: Map<string, Record<string, unknown>[]>,
  classesById: Map<string, Record<string, unknown>>,
  textbooksById: Map<string, Record<string, unknown>>,
) {
  const studentId = textValue(studentRow.id);
  const classHistory = (classHistoryByStudentId.get(studentId) || [])
    .map((historyRow) => toStudentClassHistorySummary(historyRow, classesById))
    .sort((left, right) => right.changedAt.localeCompare(left.changedAt));
  const textbookHistory = (textbookHistoryByStudentId.get(studentId) || [])
    .map((saleLine) => toStudentTextbookHistorySummary(saleLine, textbooksById, classesById))
    .sort((left, right) => (right.issuedAt || right.createdAt).localeCompare(left.issuedAt || left.createdAt));

  return {
    ...studentRow,
    class_history: classHistory,
    classHistory,
    textbook_history: textbookHistory,
    textbookHistory,
  };
}

function toClassGroupSummary(group: Record<string, unknown> | undefined, id: string) {
  const rawName = textValue(group?.name);
  return {
    id,
    name: normalizePeriodLabel(rawName) || id,
    rawName,
    subject: textValue(group?.subject),
    sortOrder: group?.sort_order ?? group?.sortOrder ?? 0,
    isDefault: group?.is_default === true || group?.isDefault === true,
  };
}

function attachClassGroupSummaries(
  classRow: Record<string, unknown>,
  groupsById: Map<string, Record<string, unknown>>,
  membersByClassId: Map<string, string[]>,
) {
  const classId = textValue(classRow.id);
  const groupIds = membersByClassId.get(classId) || [];
  const classGroups = groupIds.map((id) => toClassGroupSummary(groupsById.get(id), id));

  return {
    ...classRow,
    class_group_ids: groupIds,
    classGroupIds: groupIds,
    class_groups: classGroups,
    classGroups,
    class_group_names: classGroups.map((group) => group.name),
    classGroupNames: classGroups.map((group) => group.name),
  };
}

function attachClassCurriculumSummary(
  classRow: Record<string, unknown>,
  curriculumByClassId: Map<string, Record<string, unknown>>,
) {
  const classId = textValue(classRow.id);
  const curriculum = curriculumByClassId.get(classId);
  if (!curriculum) {
    return classRow;
  }

  return {
    ...classRow,
    curriculum_summary: curriculum,
    curriculumSummary: curriculum,
    state_label: curriculum.stateLabel,
    stateLabel: curriculum.stateLabel,
    textbook_count: curriculum.textbookCount,
    textbookCount: curriculum.textbookCount,
    textbook_catalog: curriculum.textbookCatalog,
    textbookCatalog: curriculum.textbookCatalog,
    total_sessions: curriculum.totalSessions,
    totalSessions: curriculum.totalSessions,
    progress_target_sessions: curriculum.progressTargetSessions,
    progressTargetSessions: curriculum.progressTargetSessions,
    planned_progress_sessions: curriculum.plannedProgressSessions,
    plannedProgressSessions: curriculum.plannedProgressSessions,
    delayed_progress_sessions: curriculum.delayedProgressSessions,
    delayedProgressSessions: curriculum.delayedProgressSessions,
    progress_target_percent: curriculum.progressTargetPercent,
    progressTargetPercent: curriculum.progressTargetPercent,
    next_session: curriculum.nextSession,
    nextSession: curriculum.nextSession,
  };
}

async function readOptionalClassAuditLogs() {
  if (!supabase) {
    return [] as Record<string, unknown>[];
  }

  const { data, error } = await withTableTimeout(
    supabase
      .from("dashboard_audit_logs")
      .select("id, actor_profile_id, actor_email, actor_role, action, entity_table, entity_id, entity_label, changed_at")
      .eq("entity_table", "classes")
      .order("changed_at", { ascending: false })
      .limit(300),
    "dashboard_audit_logs",
    true,
  );

  if (error) {
    if (isMissingRelationError(error) || isMissingColumnError(error)) {
      return [] as Record<string, unknown>[];
    }
    throw error;
  }

  return (data || []) as unknown as Record<string, unknown>[];
}

function toClassAuditSummary(log: Record<string, unknown>) {
  return {
    id: textValue(log.id),
    action: textValue(log.action),
    actorProfileId: textValue(log.actor_profile_id || log.actorProfileId),
    actorEmail: textValue(log.actor_email || log.actorEmail),
    actorRole: textValue(log.actor_role || log.actorRole),
    changedAt: textValue(log.changed_at || log.changedAt),
  };
}

function attachClassAuditSummary(
  classRow: Record<string, unknown>,
  auditLogsByClassId: Map<string, Record<string, unknown>[]>,
) {
  const classId = textValue(classRow.id);
  const auditLogs = (auditLogsByClassId.get(classId) || []).map(toClassAuditSummary);
  const latestAudit = auditLogs[0];
  const latestChangedAt = textValue(classRow.updated_at || classRow.updatedAt || latestAudit?.changedAt);
  const latestActor = textValue(
    classRow.updated_by_name ||
      classRow.updatedByName ||
      classRow.updated_by ||
      classRow.updatedBy ||
      latestAudit?.actorEmail ||
      latestAudit?.actorRole ||
      latestAudit?.actorProfileId,
  );

  return {
    ...classRow,
    audit_logs: auditLogs,
    auditLogs,
    latest_audit_action: latestAudit?.action || "",
    latestAuditAction: latestAudit?.action || "",
    updated_at: latestChangedAt,
    updatedAt: latestChangedAt,
    updated_by: latestActor,
    updatedBy: latestActor,
    updated_by_name: latestActor,
    updatedByName: latestActor,
  };
}

function normalizeManagementRows(
  kind: ManagementKind,
  sourceRows: Record<string, unknown>[],
  preserveOrder = false,
) {
  const config = CONFIG[kind];
  const rows = sourceRows.map((row) => config.normalize(row));
  return preserveOrder ? rows : rows.sort((left, right) => left.title.localeCompare(right.title, "ko"));
}

// Kept for the legacy enrichment compatibility helpers exercised by older callers.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
async function enrichManagementRows(
  kind: ManagementKind,
  initialRows: Record<string, unknown>[],
) {
  let sourceRows = initialRows;
  let classFormReferences = EMPTY_CLASS_FORM_REFERENCES;

  if (kind === "students") {
    const [classes, classHistory, textbookSaleLines, textbooks] = await Promise.all([
      readOptionalTable("classes"),
      readOptionalTable("student_class_enrollment_history"),
      readOptionalTable("textbook_sale_lines"),
      readOptionalTable("textbooks"),
    ]);
    const classesById = new Map(
      classes.map((classRow) => [textValue(classRow.id), classRow]),
    );
    const textbooksById = new Map(
      textbooks.map((textbook) => [textValue(textbook.id), textbook]),
    );
    const classHistoryByStudentId = groupRowsByKey(classHistory, "student_id");
    const textbookHistoryByStudentId = groupRowsByKey(textbookSaleLines, "student_id");

    sourceRows = sourceRows.map((row) =>
      attachStudentHistorySummaries(
        attachStudentClassSummaries(row, classesById),
        classHistoryByStudentId,
        textbookHistoryByStudentId,
        classesById,
        textbooksById,
      ),
    );
  }

  if (kind === "classes") {
    const [students, classGroups, classGroupMembers, classTerms, textbooks, progressLogs, classAuditLogs, teacherCatalogs, classroomCatalogs, scienceSubjectAreas] = await Promise.all([
      readOptionalTable("students"),
      readOptionalTable("class_schedule_sync_groups"),
      readOptionalTable("class_schedule_sync_group_members", "group_id,class_id,sort_order"),
      readOptionalTable("class_terms"),
      readOptionalTable("textbooks"),
      readOptionalTable("progress_logs"),
      readOptionalClassAuditLogs(),
      readOptionalTable("teacher_catalogs", "id,name,subjects,is_visible,sort_order"),
      readOptionalTable("classroom_catalogs", "id,name,subjects,is_visible,sort_order"),
      readActiveScienceSubjectAreas(),
    ]);
    classFormReferences = { teacherCatalogs, classroomCatalogs, scienceSubjectAreas };
    const studentsById = new Map(
      students.map((student) => [textValue(student.id), student]),
    );
    const groupsById = new Map(
      classGroups.map((group) => [textValue(group.id), group]),
    );
    const membersByClassId = classGroupMembers.reduce<Map<string, string[]>>((result, member) => {
      const classId = textValue(member.class_id || member.classId);
      const groupId = textValue(member.group_id || member.groupId);
      if (!classId || !groupId) {
        return result;
      }
      const list = result.get(classId) || [];
      list.push(groupId);
      result.set(classId, list);
      return result;
    }, new Map());
    const curriculumModel = buildCurriculumWorkspaceModel({
      classes: sourceRows,
      classTerms,
      classGroups,
      classGroupMembers,
      textbooks,
      progressLogs,
      filters: {},
    }) as { rows?: Record<string, unknown>[] };
    const curriculumByClassId = new Map(
      (curriculumModel.rows || []).map((row) => [textValue(row.id), row]),
    );
    const auditLogsByClassId = groupRowsByKey(classAuditLogs, "entity_id");

    sourceRows = sourceRows.map((row) =>
      ({
        ...attachClassAuditSummary(
          attachClassCurriculumSummary(
            attachClassGroupSummaries(
              attachClassStudentSummaries(row, studentsById),
              groupsById,
              membersByClassId,
            ),
            curriculumByClassId,
          ),
          auditLogsByClassId,
        ),
        available_class_groups: classGroups.map((group) => toClassGroupSummary(group, textValue(group.id))),
        availableClassGroups: classGroups.map((group) => toClassGroupSummary(group, textValue(group.id))),
        available_teacher_catalogs: teacherCatalogs,
        availableTeacherCatalogs: teacherCatalogs,
        available_classroom_catalogs: classroomCatalogs,
        availableClassroomCatalogs: classroomCatalogs,
        available_science_subject_areas: scienceSubjectAreas,
        availableScienceSubjectAreas: scienceSubjectAreas,
        available_textbooks: textbooks.map((textbook) => ({
          id: textValue(textbook.id),
          title: textValue(textbook.title || textbook.name),
          subject: textValue(textbook.subject),
          school_level: textValue(textbook.school_level),
          grade_level: textValue(textbook.grade_level),
          school_levels: Array.isArray(textbook.school_levels) ? textbook.school_levels : [],
          grade_levels: Array.isArray(textbook.grade_levels) ? textbook.grade_levels : [],
          sub_subject: textValue(textbook.sub_subject),
          subject_area_key: textValue(textbook.subject_area_key),
          publisher: textValue(textbook.publisher),
        })).filter((textbook) => textbook.id && textbook.title),
      }),
    );
  }

  return { sourceRows, classFormReferences };
}

export type ManagementListFilters =
  | { kind: "students"; search: string; status: string | null; schoolCategory: string | null; school: string | null; grade: string | null }
  | { kind: "classes"; search: string; periodId: string | null; status: string | null; subject: string | null; grade: string | null; teacher: string | null; classroom: string | null }
  | { kind: "textbooks"; search: string; status: string | null; subject: string | null; publisher: string | null };

type ManagementPageCursor = { sortKey: string; id: string; scopeHash: string };

export type UseManagementRecordsOptions = {
  pageSize: ManagementListPageSize;
  enabled: boolean;
  authorizationScope?: string;
  classFormOpen?: boolean;
  page?: number;
  sort?: ManagementNumberedSort;
  onQueryChange?: (query: ManagementNumberedQuery) => void;
};

function defaultManagementFilters(kind: ManagementKind): ManagementListFilters {
  if (kind === "students") return { kind, search: "", status: DEFAULT_STUDENT_STATUS_FILTER, schoolCategory: null, school: null, grade: null };
  if (kind === "classes") return { kind, search: "", periodId: null, status: "수강", subject: null, grade: null, teacher: null, classroom: null };
  return { kind, search: "", status: null, subject: null, publisher: null };
}

function aggregateToStats(kind: ManagementKind, aggregate: Record<string, unknown>): ManagementStat[] {
  const total = Number(aggregate.total || 0);
  const byStatus = aggregate.byStatus && typeof aggregate.byStatus === "object" && !Array.isArray(aggregate.byStatus)
    ? aggregate.byStatus as Record<string, unknown>
    : {};
  const primaryLabel = kind === "students" ? "전체 학생" : kind === "classes" ? "전체 수업" : "전체 교재";
  return [
    { label: primaryLabel, value: total.toLocaleString("ko-KR"), hint: "현재 필터 전체" },
    ...Object.entries(byStatus).slice(0, 3).map(([label, value]) => ({
      label,
      value: Number(value || 0).toLocaleString("ko-KR"),
      hint: "서버 집계",
    })),
  ];
}

function relationRows(value: unknown): Record<string, unknown>[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const source = value as Record<string, unknown>;
  const page = source.page && typeof source.page === "object" && !Array.isArray(source.page)
    ? source.page as Record<string, unknown>
    : source;
  return Array.isArray(page.rows) ? page.rows as Record<string, unknown>[] : [];
}

function relationPage(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const source = value as Record<string, unknown>;
  return source.page && typeof source.page === "object" && !Array.isArray(source.page)
    ? source.page as Record<string, unknown>
    : source;
}

function detailToSourceRow(kind: ManagementKind, detail: unknown): Record<string, unknown> | null {
  if (!detail || typeof detail !== "object" || Array.isArray(detail)) return null;
  const source = detail as Record<string, unknown>;
  if (source.kind !== kind || !source.record || typeof source.record !== "object" || Array.isArray(source.record)) return null;
  const record = source.record as Record<string, unknown>;
  if (kind === "students") {
    const enrollments = relationRows(source.enrollments);
    const enrollmentClasses: Record<string, unknown>[] = enrollments.map((row) => ({
      ...row,
      id: row.classId,
      name: row.className,
    }));
    const enrolledClasses = enrollmentClasses.filter((row) => row.status === "enrolled");
    const waitlistClasses = enrollmentClasses.filter((row) => ["waitlist", "waitlisted"].includes(textValue(row.status)));
    return {
      ...record,
      school_category: record.schoolCategory,
      parent_contact: record.parentContact,
      enroll_date: record.enrollDate,
      counseling_note: record.counselingNote,
      recent_issue: record.recentIssue,
      updated_at: record.updatedAt,
      class_ids: enrolledClasses.map((row) => row.id),
      waitlist_class_ids: waitlistClasses.map((row) => row.id),
      enrolled_classes: enrolledClasses,
      enrolledClasses,
      waitlist_classes: waitlistClasses,
      waitlistClasses,
      class_history: relationRows(source.lifecycleHistory),
      classHistory: relationRows(source.lifecycleHistory),
      enrollments_relation_page: relationPage(source.enrollments),
      lifecycle_history_relation_page: relationPage(source.lifecycleHistory),
      class_picker_relation_page: relationPage(source.classPicker),
    };
  }
  if (kind === "classes") {
    const registeredStudents = relationRows(source.registeredStudents);
    const waitlistedStudents = relationRows(source.waitlistedStudents);
    const textbooks = Array.isArray(source.textbooks)
      ? source.textbooks.filter((textbook): textbook is Record<string, unknown> => Boolean(textbook && typeof textbook === "object" && !Array.isArray(textbook)))
      : [];
    const assignedTextbookIds = getAssignedClassTextbookIds(source);
    const schedule = source.schedule && typeof source.schedule === "object" && !Array.isArray(source.schedule)
      ? source.schedule as Record<string, unknown>
      : {};
    const formReferences = source.formReferences && typeof source.formReferences === "object" && !Array.isArray(source.formReferences)
      ? source.formReferences as Record<string, unknown>
      : {};
    return {
      ...record,
      class_type: record.classType,
      subject_area_key: record.subjectAreaKey,
      updated_at: record.updatedAt,
      student_ids: registeredStudents.map((row) => row.id),
      waitlist_ids: waitlistedStudents.map((row) => row.id),
      textbook_ids: assignedTextbookIds,
      textbook_usage: record.textbookUsage || record.textbook_usage || {},
      public_memo: Object.prototype.hasOwnProperty.call(record, "public_memo") ? record.public_memo : record.publicMemo ?? "",
      textbookIds: assignedTextbookIds,
      registered_count: source.registeredCount,
      waitlist_count: source.waitlistCount,
      registered_students: registeredStudents,
      registeredStudents,
      waitlist_students: waitlistedStudents,
      waitlistStudents: waitlistedStudents,
      registered_students_relation_page: relationPage(source.registeredStudents),
      waitlisted_students_relation_page: relationPage(source.waitlistedStudents),
      schedule_plan: schedule.plan || null,
      schedule_slots: Array.isArray(schedule.slots) ? schedule.slots : [],
      textbooks,
      available_textbooks: textbooks,
      class_groups: Array.isArray(source.groups) ? source.groups : [],
      available_teacher_catalogs: Array.isArray(formReferences.teacherCatalogs) ? formReferences.teacherCatalogs : [],
      available_classroom_catalogs: Array.isArray(formReferences.classroomCatalogs) ? formReferences.classroomCatalogs : [],
      available_science_subject_areas: Array.isArray(formReferences.scienceSubjectAreas) ? formReferences.scienceSubjectAreas : [],
    };
  }
  return {
    ...record,
    updated_at: record.updatedAt,
    school_levels: (source.taxonomy as Record<string, unknown> | undefined)?.schoolLevels || [],
    grade_levels: (source.taxonomy as Record<string, unknown> | undefined)?.gradeLevels || [],
    sub_subject: (source.taxonomy as Record<string, unknown> | undefined)?.subSubject || null,
    active_classes: relationRows(source.activeClasses),
    purchase_history: relationRows(source.purchaseHistory),
    active_classes_relation_page: relationPage(source.activeClasses),
    purchase_history_relation_page: relationPage(source.purchaseHistory),
    progress_summary: source.progressSummary || {},
  };
}

function listRowToSource(kind: ManagementKind, row: Record<string, unknown>) {
  if (kind === "students") return { ...row, updated_at: row.updatedAt };
  if (kind === "classes") {
    const waitlistTotal = row.waitlistCount ?? row.waitlist_count;
    return {
      ...row, teacher_name: row.teacherName, student_count: row.studentCount, updated_at: row.updatedAt,
      numbered_waitlist_total_unavailable: typeof waitlistTotal !== "number" || !Number.isSafeInteger(waitlistTotal) || waitlistTotal < 0,
    };
  }
  return { ...row, name: row.title, active_class_count: row.activeClassCount, updated_at: row.updatedAt };
}

export function useManagementRecords(
  kind: ManagementKind,
  requestedFilters?: ManagementListFilters,
  { pageSize, enabled, authorizationScope = "", classFormOpen = false, page = 1, sort, onQueryChange }: UseManagementRecordsOptions = { pageSize: 20, enabled: true },
) {
  // Native history updates are transitions, while size preferences/measurements
  // are urgent. Reconcile the request pair before effects can issue a query.
  const [requestPagination, setRequestPagination] = useState({
    urlPage: page, page, pageSize, initialized: enabled,
  });
  if (requestPagination.urlPage !== page || requestPagination.pageSize !== pageSize || (!requestPagination.initialized && enabled)) {
    setRequestPagination({
      urlPage: page,
      page: requestPagination.initialized && requestPagination.pageSize !== pageSize
        ? 1 : requestPagination.urlPage !== page ? page : requestPagination.page,
      pageSize,
      initialized: requestPagination.initialized || enabled,
    });
  }
  const [serverStats, setServerStats] = useState<{ key: string; values: ManagementStat[] } | null>(null);
  const [classFormReferences, setClassFormReferences] = useState<{
    owner: string; status: "loading" | "ready" | "error"; references: ClassFormReferences;
  } | null>(null);
  const [classFormReferenceRetry, setClassFormReferenceRetry] = useState(0);
  const detailAuthorizationRef = useRef<{ owner: string } | null>(null);
  const [filterOptions, setFilterOptions] = useState<Record<string, unknown>>({});
  const [metadataFailure, setMetadataFailure] = useState<{ owner: string; error: string } | null>(null);
  const [snapshot, setSnapshot] = useState<(NumberedPageSnapshot<ManagementRow> & { authorizationScope: string; kind: ManagementKind; classListStatus?: ClassListStatus }) | null>(null);
  const [metadataOwner, setMetadataOwner] = useState("");
  const controllerRef = useRef<ReturnType<typeof createNumberedPageController<ManagementRow>> | null>(null);
  const lastRequestKeyRef = useRef("");
  const invalidateMetadataRef = useRef<() => void>(() => {});
  const onQueryChangeRef = useRef(onQueryChange);
  useEffect(() => { onQueryChangeRef.current = onQueryChange; }, [onQueryChange]);
  const filters = useMemo(() => {
    const next = requestedFilters || defaultManagementFilters(kind);
    return next.kind === "classes" ? { ...next, periodId: null } : next;
  }, [kind, requestedFilters]);
  const readService = useMemo(() => supabase ? createManagementReadService({ supabase }) : null, []);
  const numberedService = useMemo(() => supabase ? createManagementNumberedReadService({ supabase }) : null, []);
  const requestedSort = sanitizeManagementNumberedSort(kind, sort);
  const scope = JSON.stringify({ authorizationScope, kind, filters, sort: requestedSort });
  const owner = JSON.stringify([authorizationScope, kind]);
  if (classFormReferences && classFormReferences.owner !== owner) {
    setClassFormReferences(null);
  }
  useEffect(() => {
    if (!enabled || kind !== "classes") {
      setClassFormReferences(null);
      return;
    }
    // Existing bulk edits also consume the last complete catalogs for this actor.
    // Closing cancels the request; reopening always refreshes before form edits.
    if (!classFormOpen) return;
    const controller = new AbortController();
    setClassFormReferences((current) => ({ owner, status: "loading", references: current?.owner === owner ? current.references : EMPTY_CLASS_FORM_REFERENCES }));
    const load = async () => {
      try {
        if (!readService) throw new Error("Supabase 연결 설정을 확인해 주세요.");
        const references = await readService.loadClassFormReferences({ signal: controller.signal });
        if (!controller.signal.aborted) setClassFormReferences({ owner, status: "ready", references });
      } catch {
        if (!controller.signal.aborted) setClassFormReferences((current) => ({ owner, status: "error", references: current?.owner === owner ? current.references : EMPTY_CLASS_FORM_REFERENCES }));
      }
    };
    void load();
    return () => controller.abort();
  }, [classFormOpen, classFormReferenceRetry, enabled, kind, owner, readService]);
  const retryClassFormReferences = useCallback(() => {
    setClassFormReferences((current) => current ? { ...current, status: "loading" } : null);
    setClassFormReferenceRetry((value) => value + 1);
  }, []);
  useEffect(() => {
    const authorization = { owner };
    detailAuthorizationRef.current = authorization;
    return () => {
      if (detailAuthorizationRef.current === authorization) detailAuthorizationRef.current = null;
    };
  }, [owner]);
  useEffect(() => {
    let active = true;
    lastRequestKeyRef.current = "";
    // One scope per mounted owner: pages/sorts share in-flight metadata, while
    // changing filters or mutating data invalidates it independently of page reads.
    let metadata: { key: string; controller: AbortController; expiresAt: number } | null = null;
    const abortMetadata = () => { metadata?.controller.abort(); metadata = null; };
    const invalidateMetadata = () => {
      abortMetadata();
      if (authorizationScope) clearManagementMetadataCacheForScope(authorizationScope, kind);
    };
    invalidateMetadataRef.current = invalidateMetadata;
    const controller = createNumberedPageController<ManagementRow>({
      loadPage: async ({ scope: requestScope, page: requestedPage, pageSize: requestedSize, signal }) => {
        if (!supabase || !numberedService) throw new Error("Supabase 연결 설정을 확인해 주세요.");
        const client = supabase;
        const request = JSON.parse(requestScope) as { filters: ManagementListFilters; sort: ManagementNumberedSort };
        const effectiveFilters = request.filters;
        const metadataKey = JSON.stringify(effectiveFilters);
        const metadataCacheKey = authorizationScope ? JSON.stringify([authorizationScope, kind, metadataKey]) : "";
        if (!metadata || metadata.key !== metadataKey || Date.now() >= metadata.expiresAt) {
          abortMetadata();
          const cachedMetadata = metadataCacheKey ? readManagementMetadataCache(metadataCacheKey) : null;
          if (cachedMetadata) {
            metadata = { key: metadataKey, controller: new AbortController(), expiresAt: cachedMetadata.expiresAt };
            setMetadataFailure(null);
            setMetadataOwner(owner);
            setServerStats(cachedMetadata.stats);
            setFilterOptions(cachedMetadata.filterOptions);
          } else {
            const entry = { key: metadataKey, controller: new AbortController(), expiresAt: Infinity };
            metadata = entry;
            const deadline = AbortSignal.timeout(MANAGEMENT_TABLE_TIMEOUT_MS);
            setMetadataFailure(null);
            void withReadDeadline((metadataSignal) => Promise.all([
              // For a single status the filtered total is already the exact subtotal.
              effectiveFilters.status === null ? client.rpc("get_management_stats_v1", { p_kind: kind, p_filters: effectiveFilters }).abortSignal(AbortSignal.any([metadataSignal, deadline])).retry(false).then((result) => { if (result.error) throw result.error; return result; }) : null,
              client.rpc("list_management_filter_options_v1", { p_kind: kind, p_filters: effectiveFilters }).abortSignal(AbortSignal.any([metadataSignal, deadline])).retry(false).then((result) => { if (result.error) throw result.error; return result; }),
            ]), { signal: entry.controller.signal, deadline }).then(([statsResult, optionsResult]) => {
              if (!active || metadata !== entry || entry.controller.signal.aborted) return;
              const expiresAt = Date.now() + MANAGEMENT_METADATA_CACHE_TTL_MS;
              entry.expiresAt = expiresAt;
              const nextStats = statsResult ? {
                key: metadataKey,
                values: aggregateToStats(kind, (Array.isArray(statsResult.data) ? statsResult.data[0] : statsResult.data) || {}),
              } : null;
              const nextFilterOptions = (Array.isArray(optionsResult.data) ? optionsResult.data[0] : optionsResult.data) || {};
              if (metadataCacheKey) {
                writeManagementMetadataCache(metadataCacheKey, {
                  authorizationScope,
                  kind,
                  stats: nextStats,
                  filterOptions: nextFilterOptions,
                  expiresAt,
                });
              }
              setMetadataOwner(owner);
              setServerStats(nextStats);
              setFilterOptions(nextFilterOptions);
            }).catch((error) => {
              if (!active || metadata !== entry || entry.controller.signal.aborted) return;
              metadata = null;
              setMetadataFailure({ owner, error: error instanceof Error ? error.message : "목록 부가 정보를 불러오지 못했습니다." });
            });
          }
        }
        const result = await numberedService.readPage({ kind, filters: effectiveFilters, page: requestedPage, pageSize: requestedSize, sort: request.sort, signal });
        return { ...result, rows: normalizeManagementRows(kind, result.rows.map((row) => listRowToSource(kind, row)), true) };
      },
      onChange: (next) => {
        if (!active) return;
        const [requestScope, requestedPage, requestedSize] = lastRequestKeyRef.current
          ? JSON.parse(lastRequestKeyRef.current) as [string, number, number] : [];
        // A failed request can still carry rows from the last successful status.
        const classListStatus = kind === "classes" ? {
          requested: requestScope ? JSON.parse(requestScope).filters.status : null,
          accepted: next.scope ? JSON.parse(next.scope).filters.status : null,
        } : undefined;
        setSnapshot({ ...next, authorizationScope, kind, classListStatus });
        if (!next.loading && !next.error && next.scope && requestScope) {
          if (requestedPage !== next.page) {
            lastRequestKeyRef.current = JSON.stringify([requestScope, next.page, requestedSize]);
            onQueryChangeRef.current?.({ page: next.page, sort: JSON.parse(next.scope).sort });
          }
        }
      },
    });
    controllerRef.current = controller;
    return () => {
      active = false;
      abortMetadata();
      controller.dispose();
      if (controllerRef.current === controller) controllerRef.current = null;
    };
  }, [authorizationScope, enabled, kind, numberedService, owner]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      const { page: requestedPage, pageSize: requestedSize } = requestPagination;
      const key = JSON.stringify([scope, requestedPage, requestedSize]);
      if (!active || !enabled || lastRequestKeyRef.current === key) return;
      lastRequestKeyRef.current = key;
      void controllerRef.current?.load({ scope, page: requestedPage, pageSize: requestedSize });
    });
    return () => { active = false; };
  }, [enabled, scope, requestPagination]);

  const goToPage = useCallback((nextPage: number) => onQueryChangeRef.current?.({ page: nextPage, sort: JSON.parse(scope).sort }), [onQueryChangeRef, scope]);
  const setSort = useCallback((nextSort: ManagementNumberedSort) => onQueryChangeRef.current?.({ page: 1, sort: sanitizeManagementNumberedSort(kind, nextSort) }), [kind, onQueryChangeRef]);

  const loadDetail = useCallback(async (id: string) => {
    if (!readService) return null;
    const authorization = detailAuthorizationRef.current;
    if (!authorization || authorization.owner !== owner) return null;
    const detail = await readService.loadDetail({ kind, id });
    if (detailAuthorizationRef.current !== authorization) return null;
    const sourceRow = detailToSourceRow(kind, detail);
    if (!sourceRow) return null;
    return normalizeManagementRows(kind, [sourceRow])[0] || null;
  }, [kind, owner, readService]);

  const loadRelationPage = useCallback(async ({
    id,
    relationKind,
    cursor,
  }: {
    id: string;
    relationKind: string;
    cursor: string | null;
  }) => {
    if (!readService) return null;
    return readService.loadRelationPage({ kind, id, relationKind, cursor, limit: 30 });
  }, [kind, readService]);

  const loadClassRosterPreview = useCallback(async ({
    classId,
    mode,
    cursor = null,
  }: {
    classId: string;
    mode: "registered" | "waitlist";
    cursor?: string | null;
  }): Promise<ClassRosterPage | null> => {
    if (!readService || kind !== "classes") return null;
    const result = await readService.loadRelationPage({
      kind: "classes",
      id: classId,
      relationKind: mode === "registered" ? "registered_students" : "waitlisted_students",
      cursor,
      limit: 30,
    });
    return result?.page as ClassRosterPage | null ?? null;
  }, [kind, readService]);

  const loadClassTextbookCandidatePage = useCallback(async ({
    classId,
    search,
    filters,
    cursor,
  }: {
    classId: string;
    search: string;
    filters: { subject: string; schoolLevel: string; gradeLevel: string; subSubject: string };
    cursor: ManagementPageCursor | null;
  }) => {
    if (!readService) return null;
    return readService.searchClassTextbookCandidates({ classId, search, filters, cursor, limit: 30 });
  }, [readService]);

  const reloadRow = useCallback(async (id: string) => {
    const detailRow = await loadDetail(id);
    if (detailRow) { invalidateMetadataRef.current(); await controllerRef.current?.retry(); }
    return detailRow;
  }, [loadDetail]);

  const removeRows = useCallback((ids: string[]) => {
    // Keep the displayed count and rows from one server snapshot until reconciliation.
    if (ids.length) { invalidateMetadataRef.current(); void controllerRef.current?.retry(); }
  }, []);

  const refresh = useCallback(async () => {
    invalidateMetadataRef.current();
    if (enabled) await controllerRef.current?.retry();
  }, [enabled]);
  const displayed = snapshot?.authorizationScope === authorizationScope && snapshot.kind === kind ? snapshot : null;
  const displayedQueryScope = displayed?.scope || scope;
  const displayedSort = useMemo(() => JSON.parse(displayedQueryScope).sort as ManagementNumberedSort, [displayedQueryScope]);
  const acceptedScope = displayed?.scope;
  const acceptedTotal = displayed?.totalCount;
  const stats = useMemo(() => {
    // Loading and failed transitions may retain rows from the last accepted filter.
    if (!acceptedScope || acceptedTotal == null) return [];
    const { filters: accepted } = JSON.parse(acceptedScope) as { filters: ManagementListFilters };
    if (accepted.status === null) {
      return metadataOwner === owner && serverStats?.key === JSON.stringify(accepted) ? serverStats.values : [];
    }
    return aggregateToStats(kind, {
      total: acceptedTotal,
      byStatus: acceptedTotal ? { [accepted.status]: acceptedTotal } : {},
    });
  }, [acceptedScope, acceptedTotal, kind, metadataOwner, owner, serverStats]);
  const rows = displayed?.rows || [];
  const loading = !displayed || (enabled && displayed.loading);
  const fetchError = displayed?.error;
  const error = fetchError ? fetchError instanceof Error ? fetchError.message : "목록을 불러오지 못했습니다." : metadataFailure?.owner === owner ? metadataFailure.error : null;
  const errorSource = fetchError ? "list" as const : metadataFailure?.owner === owner ? "metadata" as const : null;

  return {
    rows,
    stats,
    loading,
    error,
    errorSource,
    classFormReferences: classFormReferences?.owner === owner ? classFormReferences.references : EMPTY_CLASS_FORM_REFERENCES,
    classFormReferencesStatus: classFormReferences?.owner === owner ? classFormReferences.status : "loading",
    retryClassFormReferences,
    filterOptions: metadataOwner === owner ? filterOptions : {},
    page: displayed?.page || 1,
    pageSize: displayed?.totalCount !== null && displayed ? displayed.pageSize : pageSize,
    totalCount: displayed?.totalCount ?? null,
    sort: displayedSort,
    scope: displayed?.scope || owner,
    classListStatus: displayed?.classListStatus,
    goToPage,
    setSort,
    loadDetail,
    loadRelationPage,
    loadClassRosterPreview,
    loadClassTextbookCandidatePage,
    reloadRow,
    removeRows,
    refresh,
  };
}
