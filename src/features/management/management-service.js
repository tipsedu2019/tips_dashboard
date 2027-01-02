import { withReadDeadline } from "../../lib/read-deadline.ts";
import { createTimetableOperationalMutation } from "../academic/timetable-operational-service.ts";
import { createClassCloseConfirmation, isUncertainClassWrite } from "./class-close-confirmation.ts";
import { withClassCloseWriteDeadline } from "./class-close-write-deadline.ts";
import { buildClassTextbookUsage } from "./class-textbook-usage.ts";
import { supabase as sharedSupabase, supabaseConfigError } from "../../lib/supabase.ts";
import {
  ACADEMIC_SUBJECT_VALUES,
  isScienceGrade,
  parseAcademicSubject,
  sortAcademicSubjects,
} from "../../lib/academic-subject-registry.ts";
import { normalizeStudentStatus } from "../../lib/student-status.js";
import { invalidatePublicClassesCacheAfterMutation } from "../../lib/public-classes-cache-invalidation.js";

const DEFAULT_CLASS_STATUS = "수강";
const DEFAULT_CLASS_TYPE = "정규";
const ARCHIVED_CLASS_STATUS = "종강";
const DASHBOARD_ROLES = ["admin", "staff", "teacher", "assistant", "viewer"];
const CLASS_REPLACE_GROUPS_RPC = "replace_class_group_memberships_v1";
const MANAGEMENT_LIST_PAGE_SIZES = new Set([10, 15, 20]);
const MANAGEMENT_LIST_DEFAULT_PAGE_SIZE = 20;
const MANAGEMENT_RELATION_PAGE_SIZE = 30;
const MANAGEMENT_READ_TIMEOUT_MS = 8_000;
const MANAGEMENT_KINDS = new Set(["students", "classes", "textbooks"]);
const MANAGEMENT_FILTER_KEYS = Object.freeze({
  students: ["kind", "search", "status", "schoolCategory", "school", "grade"],
  classes: ["kind", "search", "periodId", "status", "subject", "grade", "teacher", "classroom"],
  textbooks: ["kind", "search", "status", "subject", "publisher"],
});
const MANAGEMENT_RELATIONS = Object.freeze({
  students: new Set(["enrollments", "lifecycle_history", "class_picker"]),
  classes: new Set(["registered_students", "waitlisted_students"]),
  textbooks: new Set(["active_classes", "purchase_history"]),
});
const CLASSROOM_ALIAS_MAP = new Map([
  ["별3", "별관 3강"],
  ["별3강", "별관 3강"],
  ["별4", "별관 4강"],
  ["별4강", "별관 4강"],
  ["별관4강", "별관 4강"],
  ["별5", "별관 5강"],
  ["별5강", "별관 5강"],
  ["별7", "별관 5강"],
  ["별7강", "별관 5강"],
  ["본2", "본관 2강"],
  ["본2강", "본관 2강"],
  ["본3", "본관 3강"],
  ["본3강", "본관 3강"],
  ["본5", "본관 5강"],
  ["본5강", "본관 5강"],
]);

function trimText(value) {
  return typeof value === "string" ? value.trim() : String(value || "").trim();
}

function managementReadError(code) {
  return Object.assign(new Error(code), { code });
}

function assertManagementKind(kind) {
  if (!MANAGEMENT_KINDS.has(kind)) throw managementReadError("management_kind_invalid");
}

function assertManagementListLimit(limit) {
  if (!MANAGEMENT_LIST_PAGE_SIZES.has(limit)) {
    throw managementReadError("management_page_limit_invalid");
  }
}

function assertManagementFilters(kind, filters) {
  assertManagementKind(kind);
  if (!filters || typeof filters !== "object" || Array.isArray(filters) || filters.kind !== kind) {
    throw managementReadError("management_filters_invalid");
  }
  const expected = MANAGEMENT_FILTER_KEYS[kind];
  const actual = Object.keys(filters).sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== [...expected].sort()[index])) {
    throw managementReadError("management_filters_invalid");
  }
  if (typeof filters.search !== "string") throw managementReadError("management_filters_invalid");
  for (const key of expected.filter((key) => key !== "kind" && key !== "search")) {
    if (filters[key] !== null && typeof filters[key] !== "string") {
      throw managementReadError("management_filters_invalid");
    }
  }
}

function canonicalManagementJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalManagementJson).join(",")}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalManagementJson(value[key])}`).join(",")}}`;
}

async function managementScopeHash(kind, filters) {
  const bytes = new TextEncoder().encode(canonicalManagementJson({ surface: "management", kind, filters }));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function encodeBase64Url(value) {
  const json = JSON.stringify(value);
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return globalThis.btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/u, "");
}

function decodeBase64Url(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 1024 || !/^[A-Za-z0-9_-]+$/u.test(value)) {
    throw managementReadError("relation_cursor_mismatch");
  }
  try {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
    const binary = globalThis.atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    const json = new TextDecoder().decode(bytes);
    return JSON.parse(json);
  } catch {
    throw managementReadError("relation_cursor_mismatch");
  }
}

function encodeManagementRelationCursor(envelope) {
  assertManagementKind(envelope?.kind);
  if (!MANAGEMENT_RELATIONS[envelope.kind].has(envelope.relationKind)
    || !trimText(envelope.entityId) || !trimText(envelope.sortValue) || !trimText(envelope.id)) {
    throw managementReadError("relation_cursor_mismatch");
  }
  return encodeBase64Url({
    v: 1,
    kind: envelope.kind,
    entityId: envelope.entityId,
    relationKind: envelope.relationKind,
    sortValue: envelope.sortValue,
    id: envelope.id,
  });
}

function decodeManagementRelationCursor(cursor, expected) {
  const envelope = decodeBase64Url(cursor);
  if (!envelope || envelope.v !== 1
    || envelope.kind !== expected.kind
    || envelope.entityId !== expected.entityId
    || envelope.relationKind !== expected.relationKind
    || typeof envelope.sortValue !== "string"
    || typeof envelope.id !== "string") {
    throw managementReadError("relation_cursor_mismatch");
  }
  return { sortValue: envelope.sortValue, id: envelope.id };
}

function unwrapRpcObject(value) {
  return Array.isArray(value) && value.length === 1 ? value[0] : value;
}

export function normalizeClassRelationRecord(record = {}) {
  if (!record || typeof record !== "object" || Array.isArray(record)) return record;
  const teacher = trimText(record.teacher_name) || trimText(record.teacherName) || trimText(record.teacher);
  const classroom = trimText(record.classroom) || trimText(record.room) || trimText(record.class_room);
  return { ...record, teacher, classroom };
}

export function getAssignedClassTextbookIds(detail) {
  const record = detail?.record && typeof detail.record === "object" && !Array.isArray(detail.record)
    ? detail.record
    : {};
  const explicitSources = [
    [record, "textbookIds"],
    [record, "textbook_ids"],
    [detail, "assignedTextbookIds"],
    [detail, "assigned_textbook_ids"],
  ];
  for (const [source, key] of explicitSources) {
    if (source && typeof source === "object" && Object.prototype.hasOwnProperty.call(source, key)) {
      return normalizeIdList(source[key]);
    }
  }
  return normalizeIdList((Array.isArray(detail?.textbooks) ? detail.textbooks : []).map((textbook) => textbook?.id));
}

function withOpaqueRelationCursor(page, context) {
  if (!page || typeof page !== "object" || Array.isArray(page)) return page;
  const rawCursor = page.nextCursor;
  return {
    ...page,
    rows: context.kind === "students" && Array.isArray(page.rows)
      ? page.rows.map(normalizeClassRelationRecord)
      : page.rows,
    nextCursor: rawCursor && typeof rawCursor === "object"
      ? encodeManagementRelationCursor({
          ...context,
          sortValue: rawCursor.sortValue,
          id: rawCursor.id,
        })
      : null,
  };
}

function withOpaqueDetailRelationCursors(detail, kind, entityId) {
  if (!detail || typeof detail !== "object" || Array.isArray(detail)) return detail;
  const fields = kind === "students"
    ? [["enrollments", "enrollments"], ["lifecycleHistory", "lifecycle_history"], ["classPicker", "class_picker"]]
    : kind === "classes"
      ? [["registeredStudents", "registered_students"], ["waitlistedStudents", "waitlisted_students"]]
      : [["activeClasses", "active_classes"], ["purchaseHistory", "purchase_history"]];
  return fields.reduce((result, [field, relationKind]) => ({
    ...result,
    [field]: withOpaqueRelationCursor(result[field], { kind, entityId, relationKind }),
  }), { ...detail });
}

export function createManagementReadService(options = {}) {
  const client = ensureClient(options.supabase);
  const inFlightInitialClassBundles = new Map();
  const initialClassBundleRevisions = new Map();
  const canonicalReplayBundles = new Map();
  let canonicalReplaySequence = 0;

  const filterFingerprint = (filters) => JSON.stringify(
    Object.keys(filters).sort().map((key) => [key, filters[key]]),
  );

  /**
   * @param {{
   *   kind: "students" | "classes" | "textbooks",
   *   filters: Record<string, unknown>,
   *   cursor?: null | { sortKey: string, id: string, scopeHash: string },
   *   limit?: number,
   *   signal?: AbortSignal
   * }} request
   */
  const readListPage = async ({ kind, filters, cursor = null, limit = MANAGEMENT_LIST_DEFAULT_PAGE_SIZE, signal }) => {
    assertManagementFilters(kind, filters);
    assertManagementListLimit(limit);
    const deadline = AbortSignal.timeout(MANAGEMENT_READ_TIMEOUT_MS);
    const scopeHash = await managementScopeHash(kind, filters);
    if (cursor !== null && (!cursor || typeof cursor !== "object" || cursor.scopeHash !== scopeHash
      || typeof cursor.sortKey !== "string" || typeof cursor.id !== "string")) {
      throw managementReadError("management_cursor_mismatch");
    }
    const { data, error } = await withReadDeadline((readSignal) => client.rpc("list_management_page_v1", {
        p_kind: kind,
        p_filters: filters,
        p_cursor_sort_key: cursor?.sortKey || null,
        p_cursor_id: cursor?.id || null,
        // This legacy cursor transport stays at its server-proven upper bound.
        // Numbered 10/15/20-row UI reads use management-numbered-service.ts.
        p_limit: 30,
      })
      .abortSignal(AbortSignal.any([readSignal, deadline])).retry(false), { signal, deadline });
    if (error) throw error;
    const received = Array.isArray(data) ? data : [];
    const rows = received.slice(0, limit).map((row) => row?.row_data || row);
    const boundary = received.length > limit ? received[limit - 1] : null;
    return {
      rows,
      hasMore: received.length > limit,
      nextCursor: boundary ? { sortKey: trimText(boundary.sort_key), id: trimText(boundary.id), scopeHash } : null,
    };
  };

  const loadMetadata = ({ kind, filters, signal }) => {
    const deadline = AbortSignal.timeout(MANAGEMENT_READ_TIMEOUT_MS);
    return withReadDeadline((readSignal) => Promise.all([
      client.rpc("get_management_stats_v1", { p_kind: kind, p_filters: filters })
        .abortSignal(AbortSignal.any([readSignal, deadline])).retry(false).then((result) => { if (result.error) throw result.error; return result; }),
      client.rpc("list_management_filter_options_v1", { p_kind: kind, p_filters: filters })
        .abortSignal(AbortSignal.any([readSignal, deadline])).retry(false).then((result) => { if (result.error) throw result.error; return result; }),
    ]), { signal, deadline })
      .then(([statsResult, filterOptionsResult]) => {
        if (statsResult.error) throw statsResult.error;
        if (filterOptionsResult.error) throw filterOptionsResult.error;
        return {
          ok: true,
          stats: unwrapRpcObject(statsResult.data) || {},
          filterOptions: unwrapRpcObject(filterOptionsResult.data) || {},
        };
      })
      .catch((error) => ({ ok: false, error }));
  };

  const loadPageBundle = async ({ kind, filters, cursor = null, limit = MANAGEMENT_LIST_DEFAULT_PAGE_SIZE, signal }) => {
    assertManagementFilters(kind, filters);
    assertManagementListLimit(limit);
    const metadata = loadMetadata({ kind, filters, signal });
    const page = await readListPage({ kind, filters, cursor, limit, signal });
    return {
      page,
      metadata,
      effectiveFilters: filters,
    };
  };

  return {
    encodeRelationCursor: encodeManagementRelationCursor,
    loadPage: loadPageBundle,
    discardCanonicalReplay(token) {
      canonicalReplayBundles.delete(trimText(token));
    },
    async loadInitialPage({
      kind,
      filters,
      cursor = null,
      limit = MANAGEMENT_LIST_DEFAULT_PAGE_SIZE,
      canonicalReplayToken = "",
      coalesceInitialRequest = true,
      signal,
    }) {
      assertManagementFilters(kind, filters);
      assertManagementListLimit(limit);
      const requestedFingerprint = filterFingerprint(filters);
      const safeReplayToken = trimText(canonicalReplayToken);
      if (safeReplayToken && coalesceInitialRequest) {
        const replay = canonicalReplayBundles.get(safeReplayToken);
        canonicalReplayBundles.delete(safeReplayToken);
        if (replay
          && kind === "classes"
          && cursor === null
          && replay.limit === limit
          && replay.effectiveFingerprint === requestedFingerprint) {
          if (replay.signal === signal) return replay.result;
          return {
            page: replay.result.page,
            effectiveFilters: replay.result.effectiveFilters,
            metadata: loadMetadata({ kind, filters: replay.result.effectiveFilters, signal }),
            canonicalReplayToken: null,
          };
        }
      } else if (safeReplayToken) {
        canonicalReplayBundles.delete(safeReplayToken);
      }

      if (kind === "classes" && !trimText(filters.periodId)) {
        const initialFingerprint = filterFingerprint({ kind, filters, cursor, limit });
        let requestRevision = initialClassBundleRevisions.get(initialFingerprint) || 0;
        if (!coalesceInitialRequest) {
          requestRevision += 1;
          initialClassBundleRevisions.set(initialFingerprint, requestRevision);
          inFlightInitialClassBundles.delete(initialFingerprint);
          for (const [token, replay] of canonicalReplayBundles) {
            if (replay.initialFingerprint === initialFingerprint) canonicalReplayBundles.delete(token);
          }
        } else {
          const inFlightBySignal = inFlightInitialClassBundles.get(initialFingerprint);
          const inFlight = inFlightBySignal?.get(signal);
          if (inFlight) return inFlight;
        }
        const initialPromise = (async () => {
          const deadline = AbortSignal.timeout(MANAGEMENT_READ_TIMEOUT_MS);
          const { data, error } = await withReadDeadline((readSignal) => client.rpc("get_management_default_class_period_v1")
            .abortSignal(AbortSignal.any([readSignal, deadline])).retry(false), { signal, deadline });
          if (error) throw error;
          const periodId = trimText(unwrapRpcObject(data)?.periodId);
          if (!periodId) throw managementReadError("management_default_period_unavailable");
          const effectiveFilters = { ...filters, periodId };
          const result = await loadPageBundle({ kind, filters: effectiveFilters, cursor, limit, signal });
          if ((initialClassBundleRevisions.get(initialFingerprint) || 0) !== requestRevision) {
            return { ...result, canonicalReplayToken: null };
          }
          const replayToken = `management-canonical-${canonicalReplaySequence += 1}`;
          canonicalReplayBundles.set(replayToken, {
            initialFingerprint,
            limit,
            signal,
            effectiveFingerprint: filterFingerprint(effectiveFilters),
            result: { ...result, canonicalReplayToken: null },
          });
          return { ...result, canonicalReplayToken: replayToken };
        })();
        if (coalesceInitialRequest) {
          const inFlightBySignal = inFlightInitialClassBundles.get(initialFingerprint) || new Map();
          inFlightBySignal.set(signal, initialPromise);
          inFlightInitialClassBundles.set(initialFingerprint, inFlightBySignal);
        }
        try {
          return await initialPromise;
        } finally {
          const inFlightBySignal = inFlightInitialClassBundles.get(initialFingerprint);
          if (inFlightBySignal?.get(signal) === initialPromise) {
            inFlightBySignal.delete(signal);
            if (inFlightBySignal.size === 0) inFlightInitialClassBundles.delete(initialFingerprint);
          }
        }
      }
      const result = await loadPageBundle({ kind, filters, cursor, limit, signal });
      return { ...result, canonicalReplayToken: null };
    },
    loadNextPage: readListPage,
    async loadClassFormReferences({ signal } = {}) {
      const deadline = AbortSignal.timeout(MANAGEMENT_READ_TIMEOUT_MS);
      return withReadDeadline(async (operationSignal) => {
        const requestSignal = AbortSignal.any([operationSignal, deadline]);
        requestSignal.throwIfAborted();
        // Like the resource master editor, publish only a complete, bounded-page catalog.
        const readCatalog = async (table) => {
          const rows = [];
          const seenIds = new Set();
          for (let offset = 0; ; offset += 30) {
            requestSignal.throwIfAborted();
            const { data, error } = await client.from(table)
              .select("id, name, subjects, is_visible, sort_order")
              .eq("is_visible", true)
              .range(offset, offset + 29).limit(30)
              .order("sort_order", { ascending: true })
              .order("name", { ascending: true })
              .order("id", { ascending: true })
              .abortSignal(requestSignal).retry(false);
            requestSignal.throwIfAborted();
            if (error) throw error;
            if (!Array.isArray(data) || data.length > 30) throw managementReadError("class_catalog_page_invalid");
            for (const row of data) {
              const id = trimText(row?.id);
              if (!id || seenIds.has(id)) throw managementReadError("class_catalog_page_changed");
              seenIds.add(id);
              rows.push(row);
            }
            if (data.length < 30) return rows;
          }
        };
        const readScienceAreas = async () => {
          const { data, error } = await client.rpc("list_active_science_subject_areas_v1")
            .abortSignal(requestSignal).retry(false);
          requestSignal.throwIfAborted();
          if (error) throw error;
          if (!Array.isArray(data)) throw managementReadError("science_subject_areas_invalid");
          return data;
        };
        const [teacherCatalogs, classroomCatalogs, scienceSubjectAreas] = await Promise.all([
          readCatalog("teacher_catalogs"), readCatalog("classroom_catalogs"), readScienceAreas(),
        ]);
        return { teacherCatalogs, classroomCatalogs, scienceSubjectAreas };
      }, { signal, deadline });
    },
    async loadDetail({ kind, id }) {
      assertManagementKind(kind);
      if (!trimText(id)) throw managementReadError("management_detail_id_invalid");
      const deadline = AbortSignal.timeout(MANAGEMENT_READ_TIMEOUT_MS);
      const { data, error } = await withReadDeadline((readSignal) => client.rpc("get_management_detail_v1", { p_kind: kind, p_id: id })
        .abortSignal(AbortSignal.any([readSignal, deadline])).retry(false), { deadline });
      if (error) throw error;
      return withOpaqueDetailRelationCursors(unwrapRpcObject(data), kind, id);
    },
    /**
     * @param {{
     *   kind: "students" | "classes" | "textbooks",
     *   id: string,
     *   relationKind: string,
     *   cursor?: string | null,
     *   limit?: number
     * }} request
     */
    async loadRelationPage({ kind, id, relationKind, cursor = null, limit = MANAGEMENT_RELATION_PAGE_SIZE }) {
      assertManagementKind(kind);
      if (!MANAGEMENT_RELATIONS[kind].has(relationKind) || !trimText(id) || limit !== MANAGEMENT_RELATION_PAGE_SIZE) {
        throw managementReadError("management_relation_invalid");
      }
      const deadline = AbortSignal.timeout(MANAGEMENT_READ_TIMEOUT_MS);
      const decoded = cursor === null ? { sortValue: null, id: null } : decodeManagementRelationCursor(cursor, {
        kind,
        entityId: id,
        relationKind,
      });
      const { data, error } = await withReadDeadline((readSignal) => client.rpc("list_management_detail_relation_page_v1", {
          p_kind: kind,
          p_id: id,
          p_relation_kind: relationKind,
          p_cursor_sort_key: decoded.sortValue,
          p_cursor_id: decoded.id,
          p_limit: 30,
        })
        .abortSignal(AbortSignal.any([readSignal, deadline])).retry(false), { deadline });
      if (error) throw error;
      const response = unwrapRpcObject(data);
      return {
        ...response,
        page: withOpaqueRelationCursor(response?.page, { kind, entityId: id, relationKind }),
      };
    },
    /**
     * @param {{
     *   classId: string,
     *   search?: string,
     *   filters?: { subject: string, schoolLevel: string, gradeLevel: string, subSubject: string },
     *   cursor?: null | { sortKey: string, id: string, scopeHash: string },
     *   limit?: number
     * }} request
     */
    async searchClassTextbookCandidates({
      classId,
      search = "",
      filters = { subject: "", schoolLevel: "", gradeLevel: "", subSubject: "" },
      cursor = null,
      limit = MANAGEMENT_RELATION_PAGE_SIZE,
    }) {
      const safeClassId = trimText(classId);
      const safeSearch = trimText(search);
      const expectedFilterKeys = ["gradeLevel", "schoolLevel", "subSubject", "subject"];
      if (!safeClassId || limit !== MANAGEMENT_RELATION_PAGE_SIZE || !filters || typeof filters !== "object" || Array.isArray(filters)
        || JSON.stringify(Object.keys(filters).sort()) !== JSON.stringify(expectedFilterKeys)
        || Object.values(filters).some((value) => typeof value !== "string")) {
        throw managementReadError("management_textbook_picker_invalid");
      }
      const safeFilters = Object.fromEntries(Object.entries(filters).map(([key, value]) => [key, trimText(value)]));
      const deadline = AbortSignal.timeout(MANAGEMENT_READ_TIMEOUT_MS);
      const scopeHash = await managementScopeHash("textbooks", {
        surface: "class_textbook_picker",
        classId: safeClassId,
        search: safeSearch,
        filters: safeFilters,
      });
      if (cursor !== null && (!cursor || typeof cursor !== "object" || cursor.scopeHash !== scopeHash
        || typeof cursor.sortKey !== "string" || typeof cursor.id !== "string")) {
        throw managementReadError("management_cursor_mismatch");
      }
      const { data, error } = await withReadDeadline((readSignal) => client.rpc("list_management_class_textbook_candidates_v1", {
          p_class_id: safeClassId,
          p_search: safeSearch,
          p_filters: safeFilters,
          p_cursor_sort_key: cursor?.sortKey || null,
          p_cursor_id: cursor?.id || null,
          p_limit: 30,
        })
        .abortSignal(AbortSignal.any([readSignal, deadline])).retry(false), { deadline });
      if (error) throw error;
      const received = Array.isArray(data) ? data : [];
      const rows = received.slice(0, limit).map((row) => row?.row_data || row);
      const boundary = received.length > limit ? received[limit - 1] : null;
      return {
        rows,
        hasMore: received.length > limit,
        nextCursor: boundary ? { sortKey: trimText(boundary.sort_key), id: trimText(boundary.id), scopeHash } : null,
      };
    },
  };
}

function isMissingContinuousScheduleRpc(error) {
  const code = trimText(error?.code).toUpperCase();
  const message = trimText(error?.message).toLowerCase();
  return code === "PGRST202" || code === "42883"
    || (message.includes("class_schedule") && message.includes("schema cache"));
}

export function createId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  return `mgmt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function normalizeClassroomName(value) {
  const normalized = trimText(value).replace(/\s+/g, "");
  if (!normalized) {
    return "";
  }
  return CLASSROOM_ALIAS_MAP.get(normalized) || trimText(value);
}

function getClassTypeValue(record = {}) {
  return (
    trimText(
      record.classType ||
        record.class_type ||
        record.type ||
        record.lessonType ||
        record.lesson_type ||
        record.courseType ||
        record.course_type,
    ) || DEFAULT_CLASS_TYPE
  );
}

function normalizeSubjectList(subjects) {
  return [...new Set((Array.isArray(subjects) ? subjects : []).map((subject) => trimText(subject)).filter(Boolean))];
}

function getCatalogSubjectMemberships(catalog = {}) {
  if (Array.isArray(catalog.subjects)) {
    return normalizeSubjectList(catalog.subjects);
  }
  return trimText(catalog.subjects)
    .split(/[,，/]+/)
    .map((subject) => trimText(subject))
    .filter(Boolean);
}

function normalizeCatalogSubjectToken(value) {
  return trimText(value).replace(/\s+/g, "").replace(/(과목|팀)$/g, "");
}

function matchesLegacyCatalogSubject(catalog, subject) {
  const selectedSubject = trimText(subject);
  if (!selectedSubject) return true;
  const memberships = getCatalogSubjectMemberships(catalog);
  if (memberships.length === 0) return true;
  const selectedToken = normalizeCatalogSubjectToken(selectedSubject);
  return memberships.some((membership) => (
    membership === selectedSubject
    || normalizeCatalogSubjectToken(membership) === selectedToken
  ));
}

export function isTeacherCatalogForClassSubject(catalog = {}, subject = "") {
  const selectedSubject = parseAcademicSubject(subject) || trimText(subject);
  if (selectedSubject === "과학") {
    return getCatalogSubjectMemberships(catalog).includes("과학팀");
  }
  return matchesLegacyCatalogSubject(catalog, selectedSubject);
}

export function isClassroomCatalogForClassSubject(catalog = {}, subject = "") {
  const selectedSubject = parseAcademicSubject(subject) || trimText(subject);
  if (selectedSubject === "과학") {
    return getCatalogSubjectMemberships(catalog).includes("과학");
  }
  return matchesLegacyCatalogSubject(catalog, selectedSubject);
}

function getVisibleScienceCatalogNames(catalogs, predicate, normalizeName = trimText) {
  return new Set((Array.isArray(catalogs) ? catalogs : [])
    .filter((catalog) => catalog?.is_visible !== false && predicate(catalog, "과학"))
    .map((catalog) => normalizeName(catalog?.name))
    .filter(Boolean));
}

function getSelectedClassResourceNames(value, normalizeName = trimText) {
  return trimText(value)
    .split(/[,，/]+/)
    .map((name) => normalizeName(name.replace(/\([^)]*\)/g, "")))
    .filter(Boolean);
}

function assertScienceClassCandidateMembership(record, context) {
  if (!context || typeof context !== "object") return;

  const teacherNames = getVisibleScienceCatalogNames(
    context.teacherCatalogs,
    isTeacherCatalogForClassSubject,
  );
  const classroomNames = getVisibleScienceCatalogNames(
    context.classroomCatalogs,
    isClassroomCatalogForClassSubject,
    normalizeClassroomName,
  );
  const selectedTeachers = getSelectedClassResourceNames(record.teacher || record.teacherName || record.teacher_name);
  const selectedClassrooms = getSelectedClassResourceNames(
    record.classroom || record.room,
    normalizeClassroomName,
  );

  if (selectedTeachers.length === 0 || selectedTeachers.some((name) => !teacherNames.has(name))) {
    throw new Error("과학 수업은 표시 중인 과학팀 교사를 선택해야 합니다.");
  }
  if (selectedClassrooms.length === 0 || selectedClassrooms.some((name) => !classroomNames.has(name))) {
    throw new Error("과학 수업은 표시 중인 과학 강의실을 선택해야 합니다.");
  }
}

function normalizeClassroomSubjectList(subjects) {
  const values = Array.isArray(subjects) ? subjects : [];
  const parsed = values.map((subject) => parseAcademicSubject(subject));
  if (parsed.length === 0 || parsed.some((subject) => subject === null)) {
    throw new Error("강의실 과목은 영어, 수학, 과학 중 하나 이상 선택해야 합니다.");
  }
  return sortAcademicSubjects(parsed);
}

function normalizeClassroomCampus(value) {
  if (value !== "본관" && value !== "별관") {
    throw new Error("강의실 건물을 선택해 주세요.");
  }
  return value;
}

export function filterClassroomCatalogRowsForSubject(rows = [], subject = "전체") {
  const selectedSubject = trimText(subject);
  return (rows || []).filter((row) => {
    const hasValidCampus = row?.campus === "본관" || row?.campus === "별관";
    return !hasValidCampus
      || !selectedSubject
      || selectedSubject === "전체"
      || getCatalogSubjectMemberships(row).includes(selectedSubject);
  });
}

function normalizeDashboardRole(value) {
  const role = trimText(value).toLowerCase();
  return DASHBOARD_ROLES.includes(role) ? role : "teacher";
}

function normalizeNullableText(value) {
  const trimmed = trimText(value);
  return trimmed || null;
}

function normalizeNullableLowerText(value) {
  const trimmed = trimText(value).toLowerCase();
  return trimmed || null;
}

function normalizeComparableSubjects(value) {
  return normalizeSubjectList(value).join("\n");
}

function normalizeComparableTeacherCatalog(row = {}) {
  return {
    id: trimText(row.id),
    name: trimText(row.name),
    subjects: normalizeComparableSubjects(row.subjects),
    profile_id: normalizeNullableText(row.profile_id || row.profileId),
    account_email: normalizeNullableLowerText(row.account_email || row.accountEmail),
    dashboard_role: normalizeDashboardRole(row.dashboard_role || row.dashboardRole),
    is_visible: row.is_visible !== false && row.isVisible !== false,
    sort_order: Number(row.sort_order ?? row.sortOrder ?? 0) || 0,
  };
}

function isSameTeacherCatalogPayload(nextRow = {}, currentRow = {}) {
  const next = normalizeComparableTeacherCatalog(nextRow);
  const current = normalizeComparableTeacherCatalog(currentRow);

  return (
    next.name === current.name &&
    next.subjects === current.subjects &&
    next.profile_id === current.profile_id &&
    next.account_email === current.account_email &&
    next.dashboard_role === current.dashboard_role &&
    next.is_visible === current.is_visible &&
    next.sort_order === current.sort_order
  );
}

export function filterChangedTeacherCatalogPayload(payload = [], currentRows = []) {
  const currentById = new Map(
    (currentRows || []).map((row) => [trimText(row?.id), row]),
  );

  return (payload || []).filter((row) => {
    const id = trimText(row?.id);
    const current = id ? currentById.get(id) : null;
    return !current || !isSameTeacherCatalogPayload(row, current);
  });
}

function isMissingColumnError(error) {
  const message = trimText(error?.message).toLowerCase();
  return message.includes("column") &&
    (message.includes("does not exist") || message.includes("schema cache") || message.includes("could not find"));
}

function getMissingColumnName(error) {
  const message = trimText(error?.message);
  const quotedColumn = message.match(/'([^']+)'\s+column/i)?.[1];
  if (quotedColumn) {
    return quotedColumn;
  }

  return message.match(/column\s+(?:[a-z0-9_]+\.)?([a-z0-9_]+)\s+does not exist/i)?.[1] || "";
}

function isMissingRelationError(error) {
  const code = trimText(error?.code);
  const message = trimText(error?.message).toLowerCase();

  return (
    code === "42P01" ||
    code === "PGRST205" ||
    message.includes("does not exist") ||
    message.includes("schema cache") ||
    message.includes("could not find the table")
  );
}

function isMissingRegistrationRosterRpc(error) {
  const code = trimText(error?.code).toUpperCase();
  const message = trimText(error?.message).toLowerCase();
  return code === "PGRST202" || code === "42883"
    || (message.includes("schema cache") && message.includes("could not find the function"));
}

function resolveClient(client) {
  if (client) {
    return client;
  }
  return sharedSupabase;
}

function ensureClient(client) {
  const resolved = resolveClient(client);
  if (!resolved) {
    throw new Error("Supabase 연결 설정을 확인해 주세요.");
  }
  return resolved;
}

export function buildAcademicSchoolPayload(schools = []) {
  return (schools || []).map((school, index) => ({
    id: school?.id,
    name: trimText(school?.name),
    category: trimText(school?.category),
    color: school?.color ?? null,
    sort_order: school?.sortOrder ?? school?.sort_order ?? index,
  }));
}

export function buildResourceCatalogPayload(resources = [], options = {}) {
  const { kind = "teacher", generateId = createId } = options;

  return (resources || []).map((resource, index) => ({
    id: resource?.id || generateId(),
    name:
      kind === "classroom"
        ? normalizeClassroomName(resource?.name)
        : trimText(resource?.name),
    subjects: kind === "classroom"
      ? normalizeClassroomSubjectList(resource?.subjects)
      : normalizeSubjectList(resource?.subjects),
    ...(kind === "classroom"
      ? { campus: normalizeClassroomCampus(resource?.campus) }
      : {}),
    is_visible: resource?.isVisible !== false,
    sort_order: resource?.sortOrder ?? resource?.sort_order ?? index,
    ...(kind === "teacher"
      ? {
          profile_id: trimText(resource?.profileId || resource?.profile_id) || null,
          account_email: trimText(resource?.accountEmail || resource?.account_email).toLowerCase() || null,
          dashboard_role: normalizeDashboardRole(resource?.dashboardRole || resource?.dashboard_role),
        }
      : {}),
  }));
}

export function buildClassTermPayload(terms = [], options = {}) {
  const { generateId = createId, now = new Date() } = options;
  const defaultYear = Number(now.getFullYear());

  return (terms || []).map((term, index) => ({
    id: term?.id || generateId(),
    academic_year: Number(term?.academicYear || term?.academic_year || defaultYear),
    name: trimText(term?.name),
    status: trimText(term?.status) || DEFAULT_CLASS_STATUS,
    start_date: trimText(term?.startDate || term?.start_date) || null,
    end_date: trimText(term?.endDate || term?.end_date) || null,
    sort_order: term?.sortOrder ?? term?.sort_order ?? index,
  }));
}

async function upsertRows(client, table, payload, { onConflict = "id", select = true } = {}) {
  let query = client.from(table).upsert(payload, { onConflict });
  if (select) {
    query = query.select();
  }
  const { data, error } = await query;
  if (error) {
    throw error;
  }
  return data || [];
}

async function deleteRows(client, table, ids = []) {
  const targets = [...new Set((ids || []).filter(Boolean))];
  if (targets.length === 0) {
    return { deletedIds: [] };
  }
  const { data, error } = await client.from(table).delete().in("id", targets).select("id");
  if (error) {
    throw error;
  }
  const deletedIds = (data || []).map((row) => row?.id).filter(Boolean);
  if (deletedIds.length !== targets.length) {
    throw new Error("삭제 대상을 다시 불러오세요.");
  }
  return { deletedIds };
}

function stripTeacherAccountFields(row) {
  const baseRow = { ...row };
  delete baseRow.profile_id;
  delete baseRow.account_email;
  delete baseRow.dashboard_role;
  return baseRow;
}

async function upsertTeacherCatalogRows(client, rows = []) {
  try {
    return await upsertRows(client, "teacher_catalogs", rows);
  } catch (error) {
    if (!isMissingColumnError(error)) {
      throw error;
    }
    return upsertRows(client, "teacher_catalogs", rows.map(stripTeacherAccountFields));
  }
}

async function selectTeacherCatalogRowsByIds(client, rows = []) {
  const ids = [...new Set((rows || []).map((row) => trimText(row.id)).filter(Boolean))];
  if (ids.length === 0) {
    return [];
  }

  const extendedSelect = "id, name, subjects, is_visible, sort_order, profile_id, account_email, dashboard_role";
  const baseSelect = "id, name, subjects, is_visible, sort_order";
  let result = await client.from("teacher_catalogs").select(extendedSelect).in("id", ids);

  if (!result.error) {
    return result.data || [];
  }
  if (!isMissingColumnError(result.error)) {
    throw result.error;
  }

  result = await client.from("teacher_catalogs").select(baseSelect).in("id", ids);
  if (result.error) {
    throw result.error;
  }
  return result.data || [];
}

async function selectProfilesByIdsForTeacherSync(client, ids = []) {
  const targets = [...new Set((ids || []).map(trimText).filter(Boolean))];
  if (targets.length === 0) {
    return [];
  }

  let result = await client
    .from("profiles")
    .select("id, role, teacher_catalog_id")
    .in("id", targets);
  if (!result.error) {
    return result.data || [];
  }
  if (!isMissingColumnError(result.error)) {
    throw result.error;
  }

  result = await client.from("profiles").select("id, role").in("id", targets);
  if (result.error) {
    throw result.error;
  }
  return result.data || [];
}

function buildLinkedTeacherProfilePatch(row = {}) {
  return {
    role: normalizeDashboardRole(row.dashboard_role),
    teacher_catalog_id: normalizeNullableText(row.id),
  };
}

function hasProfilePatchChanges(profile = {}, patch = {}) {
  if (!profile || !trimText(profile.id)) {
    return true;
  }
  if (normalizeDashboardRole(profile.role) !== patch.role) {
    return true;
  }
  if (
    Object.prototype.hasOwnProperty.call(profile, "teacher_catalog_id") &&
    normalizeNullableText(profile.teacher_catalog_id) !== patch.teacher_catalog_id
  ) {
    return true;
  }
  return false;
}

function updateLinkedTeacherProfile(client, profileId, patch) {
  return client.from("profiles").update(patch).eq("id", profileId)
    .select("id,role,teacher_catalog_id").maybeSingle()
    .abortSignal(AbortSignal.timeout(8_000)).retry(false);
}

function updateLinkedTeacherProfileRole(client, profileId, patch) {
  return client.from("profiles").update(patch).eq("id", profileId)
    .select("id,role").maybeSingle()
    .abortSignal(AbortSignal.timeout(8_000)).retry(false);
}

async function syncLinkedTeacherProfiles(client, rows = []) {
  const linkedRows = rows.filter((row) => trimText(row.profile_id));
  if (linkedRows.length === 0) {
    return [];
  }

  const profileRows = await selectProfilesByIdsForTeacherSync(
    client,
    linkedRows.map((row) => row.profile_id),
  );
  const profilesById = new Map(
    profileRows.map((profile) => [trimText(profile.id), profile]),
  );
  const updates = [];
  for (const row of linkedRows) {
    const profileId = trimText(row.profile_id);
    const extendedPatch = buildLinkedTeacherProfilePatch(row);
    if (!hasProfilePatchChanges(profilesById.get(profileId), extendedPatch)) {
      continue;
    }

    let expectedPatch = extendedPatch;
    let result = await updateLinkedTeacherProfile(client, profileId, expectedPatch);
    if (result.error && isMissingColumnError(result.error)) {
      expectedPatch = { role: extendedPatch.role };
      result = await updateLinkedTeacherProfileRole(client, profileId, expectedPatch);
    }
    if (result.error) {
      throw result.error;
    }
    const savedProfile = result.data;
    if (!savedProfile || savedProfile.id !== profileId || Object.entries(expectedPatch).some(([key, value]) => savedProfile[key] !== value)) {
      throw new Error("선생님 계정 권한의 저장 결과를 확인하지 못했습니다. 다시 시도해 주세요.");
    }
    updates.push(savedProfile);
  }

  return updates;
}

async function selectTeacherCatalogsWithAccountFields(client) {
  const extendedSelect = "id, name, subjects, is_visible, sort_order, profile_id, account_email, dashboard_role";
  const baseSelect = "id, name, subjects, is_visible, sort_order";
  const extended = await client
    .from("teacher_catalogs")
    .select(extendedSelect)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });

  if (!extended.error) {
    return { rows: extended.data || [], isAccountSchemaReady: true, schemaWarning: "" };
  }
  if (!isMissingColumnError(extended.error)) {
    throw extended.error;
  }

  const base = await client
    .from("teacher_catalogs")
    .select(baseSelect)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  if (base.error) {
    throw base.error;
  }

  return {
    rows: base.data || [],
    isAccountSchemaReady: false,
    schemaWarning: "선생님 계정 연동 DB 마이그레이션이 아직 적용되지 않았습니다.",
  };
}

async function selectAccountProfiles(client) {
  const extended = await client
    .from("profiles")
    .select("id, name, login_id, email, role, teacher_catalog_id, updated_at")
    .order("name", { ascending: true });

  if (!extended.error) {
    return extended.data || [];
  }
  if (!isMissingColumnError(extended.error)) {
    throw extended.error;
  }

  const base = await client
    .from("profiles")
    .select("id, role, updated_at")
    .order("updated_at", { ascending: false });
  if (base.error) {
    throw base.error;
  }
  return base.data || [];
}

async function selectRecentAuditLogs(client) {
  const { data, error } = await client
    .from("dashboard_audit_logs")
    .select("id, actor_profile_id, actor_email, actor_role, action, entity_table, entity_id, entity_label, changed_at")
    .in("entity_table", ["teacher_catalogs", "profiles"])
    .order("changed_at", { ascending: false })
    .limit(12);

  if (!error) {
    return data || [];
  }
  if (isMissingColumnError(error) || trimText(error.message).includes("dashboard_audit_logs")) {
    return [];
  }
  throw error;
}

function toNumberOrNull(value) {
  const trimmed = trimText(value);
  if (!trimmed) {
    return null;
  }
  const numeric = Number(trimmed.replace(/,/g, ""));
  return Number.isFinite(numeric) ? numeric : null;
}

function splitList(value) {
  if (Array.isArray(value)) {
    return value.map((item) => trimText(item)).filter(Boolean);
  }
  return trimText(value)
    .split(/[,\n]/)
    .map((item) => trimText(item))
    .filter(Boolean);
}

function normalizeIdList(value) {
  return [...new Set((Array.isArray(value) ? value : []).map((item) => trimText(item)).filter(Boolean))];
}

function addUnique(values, value) {
  const safeValue = trimText(value);
  const next = normalizeIdList(values);
  return safeValue && !next.includes(safeValue) ? [...next, safeValue] : next;
}

function removeId(values, value) {
  const safeValue = trimText(value);
  return normalizeIdList(values).filter((item) => item !== safeValue);
}

function getArrayField(record, snakeKey, camelKey) {
  return Array.isArray(record?.[snakeKey])
    ? record[snakeKey]
    : Array.isArray(record?.[camelKey])
      ? record[camelKey]
      : [];
}

async function selectRows(client, table) {
  const { data, error } = await client.from(table).select("*");
  if (error) throw error;
  return data || [];
}

async function selectStudentRosterRecord(client, studentId) {
  const { data, error } = await client
    .from("students")
    .select("id,name,status,class_ids,waitlist_class_ids")
    .eq("id", studentId)
    .maybeSingle()
    .abortSignal(AbortSignal.timeout(8_000))
    .retry(false);
  if (error) throw error;
  return data || null;
}

async function selectClassRosterRecord(client, classId) {
  const { data, error } = await client
    .from("classes")
    .select("id,name,status,student_ids,waitlist_ids")
    .eq("id", classId)
    .maybeSingle()
    .abortSignal(AbortSignal.timeout(8_000))
    .retry(false);
  if (error) throw error;
  return data || null;
}

async function updateStudentRosterRecord(client, studentId, record) {
  const { data, error } = await client
    .from("students")
    .update({
      class_ids: normalizeIdList(record?.class_ids || record?.classIds),
      waitlist_class_ids: normalizeIdList(record?.waitlist_class_ids || record?.waitlistClassIds),
    })
    .eq("id", studentId)
    .select("id,name,status,class_ids,waitlist_class_ids")
    .maybeSingle()
    .abortSignal(AbortSignal.timeout(8_000))
    .retry(false);
  if (error) throw error;
  return data || null;
}

async function updateClassRosterRecord(client, classId, record) {
  const waitlistIds = getClassWaitlistIds(record);
  const { data, error } = await client
    .from("classes")
    .update({
      student_ids: normalizeIdList(record?.student_ids || record?.studentIds),
      waitlist_ids: waitlistIds,
    })
    .eq("id", classId)
    .select("id,name,status,student_ids,waitlist_ids")
    .maybeSingle()
    .abortSignal(AbortSignal.timeout(8_000))
    .retry(false);
  if (error) throw error;
  return data || null;
}

async function selectOptionalRows(client, table) {
  try {
    return await selectRows(client, table);
  } catch (error) {
    if (isMissingRelationError(error) || isMissingColumnError(error)) return [];
    throw error;
  }
}

function stripFields(row, fields) {
  const nextRow = { ...row };
  for (const field of fields) {
    delete nextRow[field];
  }
  return nextRow;
}

function stripPayloadFields(payload, fields) {
  return Array.isArray(payload)
    ? payload.map((row) => stripFields(row, fields))
    : stripFields(payload, fields);
}

function stripReadyStudentWriteFields(payload) {
  return stripPayloadFields(payload, ["status", "class_ids", "waitlist_class_ids"]);
}

function stripReadyClassWriteFields(payload) {
  return stripPayloadFields(payload, ["student_ids", "waitlist_ids"]);
}

function getStaleSchemaFallbackFields(error, optionalFields) {
  if (!isMissingColumnError(error)) {
    return [];
  }

  const missingColumn = getMissingColumnName(error);
  if (missingColumn && optionalFields.includes(missingColumn)) {
    return [missingColumn];
  }

  return missingColumn ? [] : optionalFields;
}

async function upsertStudentRows(client, payload) {
  try {
    return await upsertRows(client, "students", payload);
  } catch (error) {
    const fallbackFields = getStaleSchemaFallbackFields(error, ["status", "recent_issue", "counseling_note"]);
    if (fallbackFields.length === 0) {
      throw error;
    }
    return upsertRows(client, "students", stripPayloadFields(payload, fallbackFields));
  }
}

async function updateClassMetadataRows(client, payload) {
  const write = async (value) => {
    const { data, error } = await client.from("classes")
      .update(stripPayloadFields(value, ["id"]))
      .eq("id", payload.id)
      .select("id,name,subject,grade,status,capacity,fee,teacher,room,schedule,public_memo,student_ids,waitlist_ids,textbook_ids,closed_at,closed_by,color,created_at,end_date,lessons,period,schedule_plan,schedule_revision,schedule_storage_mode,start_date,term_id,textbook_info")
      .limit(1).order("id")
      .abortSignal(AbortSignal.timeout(8_000)).retry(false);
    if (error) throw error;
    if (!Array.isArray(data) || data.length !== 1) {
      throw Object.assign(new Error("수업을 찾을 수 없거나 수정 권한이 없습니다."), { code: "P0002" });
    }
    return data.map((row) => ({ ...value, ...row }));
  };
  try {
    return await write(payload);
  } catch (error) {
    const optionalFields = trimText(payload?.subject) === "과학"
      ? ["class_type"]
      : ["class_type", "subject_area_key"];
    const fallbackFields = getStaleSchemaFallbackFields(error, optionalFields);
    if (fallbackFields.length === 0) {
      throw error;
    }
    return write(stripPayloadFields(payload, fallbackFields));
  }
}

async function restoreRelationRowsAfterFailure(
  client,
  { student, classItem, studentSaved = false, classSaved = false } = {},
) {
  const restores = [];
  if (studentSaved && student) {
    restores.push(updateStudentRosterRecord(client, student.id, student));
  }
  if (classSaved && classItem) {
    restores.push(updateClassRosterRecord(client, classItem.id, classItem));
  }
  await Promise.allSettled(restores);
}

function getStudentClassMode(student, classId) {
  const safeClassId = trimText(classId);
  if (!safeClassId) {
    return "";
  }
  if (normalizeIdList(student?.class_ids || student?.classIds).includes(safeClassId)) {
    return "enrolled";
  }
  if (normalizeIdList(student?.waitlist_class_ids || student?.waitlistClassIds).includes(safeClassId)) {
    return "waitlist";
  }
  return "";
}

function getClassWaitlistIds(classItem) {
  return [
    ...normalizeIdList(classItem?.waitlist_ids || classItem?.waitlistIds),
    ...normalizeIdList(classItem?.waitlist_student_ids || classItem?.waitlistStudentIds),
  ];
}

function getClassStudentMode(classItem, studentId) {
  const safeStudentId = trimText(studentId);
  if (!safeStudentId) {
    return "";
  }
  if (normalizeIdList(classItem?.student_ids || classItem?.studentIds).includes(safeStudentId)) {
    return "enrolled";
  }
  if (getClassWaitlistIds(classItem).includes(safeStudentId)) {
    return "waitlist";
  }
  return "";
}

async function assertStudentPhysicalDeleteAllowed(client, studentId) {
  const safeStudentId = trimText(studentId);
  if (!safeStudentId) return;
  const [students, classes, history, registrationEnrollments] = await Promise.all([
    selectRows(client, "students"),
    selectRows(client, "classes"),
    selectOptionalRows(client, "student_class_enrollment_history"),
    selectOptionalRows(client, "ops_registration_enrollments"),
  ]);
  const student = findById(students, safeStudentId);
  const ownLinks = normalizeIdList(student?.class_ids || student?.classIds).length
    + normalizeIdList(student?.waitlist_class_ids || student?.waitlistClassIds).length;
  const reverseLinks = classes.some((classItem) => (
    normalizeIdList(classItem?.student_ids || classItem?.studentIds).includes(safeStudentId)
    || getClassWaitlistIds(classItem).includes(safeStudentId)
  ));
  const hasHistory = history.some((row) => trimText(row?.student_id || row?.studentId) === safeStudentId);
  const hasRegistrationHistory = registrationEnrollments.some((row) => (
    trimText(row?.student_id || row?.studentId) === safeStudentId
  ));
  if (ownLinks > 0 || reverseLinks || hasHistory || hasRegistrationHistory) {
    throw new Error("연결 또는 수강 이력이 있는 학생은 퇴원 처리하세요.");
  }
}

function assertCommittedRosterProjection(student, classItem, committed = {}, expectedNextMode = "") {
  const requiredArrayFields = [
    "studentClassIds",
    "studentWaitlistClassIds",
    "classStudentIds",
    "classWaitlistIds",
  ];
  const committedNextMode = trimText(committed.nextMode);
  const validMode = ["enrolled", "waitlist", "removed"].includes(committedNextMode)
    && committedNextMode === trimText(expectedNextMode);
  const idsMatch = trimText(committed.studentId) === trimText(student?.id)
    && trimText(committed.classId) === trimText(classItem?.id);
  const arraysAreComplete = requiredArrayFields.every((field) => Array.isArray(committed[field]));
  const studentClassIds = normalizeIdList(committed.studentClassIds);
  const studentWaitlistClassIds = normalizeIdList(committed.studentWaitlistClassIds);
  const classStudentIds = normalizeIdList(committed.classStudentIds);
  const classWaitlistIds = normalizeIdList(committed.classWaitlistIds);
  const studentId = trimText(student?.id);
  const classId = trimText(classItem?.id);
  const enrolled = studentClassIds.includes(classId) && classStudentIds.includes(studentId)
    && !studentWaitlistClassIds.includes(classId) && !classWaitlistIds.includes(studentId);
  const waitlisted = studentWaitlistClassIds.includes(classId) && classWaitlistIds.includes(studentId)
    && !studentClassIds.includes(classId) && !classStudentIds.includes(studentId);
  const removed = !studentClassIds.includes(classId) && !studentWaitlistClassIds.includes(classId)
    && !classStudentIds.includes(studentId) && !classWaitlistIds.includes(studentId);
  const projectionMatchesMode = (committedNextMode === "enrolled" && enrolled)
    || (committedNextMode === "waitlist" && waitlisted)
    || (committedNextMode === "removed" && removed);
  if (!validMode || !idsMatch || !arraysAreComplete || !projectionMatchesMode) {
    throw new Error("학생 명단 변경 결과를 다시 불러오세요.");
  }
}

function buildCommittedRosterRecords(student, classItem, committed = {}, expectedNextMode = "") {
  assertCommittedRosterProjection(student, classItem, committed, expectedNextMode);
  const studentClassIds = normalizeIdList(committed.studentClassIds);
  const studentWaitlistClassIds = normalizeIdList(committed.studentWaitlistClassIds);
  const classStudentIds = normalizeIdList(committed.classStudentIds);
  const classWaitlistIds = normalizeIdList(committed.classWaitlistIds);

  return {
    student: {
      ...student,
      status: ["enrolled", "waitlist"].includes(trimText(committed.nextMode))
        ? "재원"
        : student?.status,
      class_ids: studentClassIds,
      classIds: studentClassIds,
      waitlist_class_ids: studentWaitlistClassIds,
      waitlistClassIds: studentWaitlistClassIds,
    },
    class: {
      ...classItem,
      student_ids: classStudentIds,
      studentIds: classStudentIds,
      waitlist_ids: classWaitlistIds,
      waitlistIds: classWaitlistIds,
      waitlist_student_ids: classWaitlistIds,
      waitlistStudentIds: classWaitlistIds,
    },
  };
}

async function insertStudentClassHistory(client, rows = []) {
  const payload = rows.filter((row) => row.student_id && row.class_id);
  if (payload.length === 0) {
    return [];
  }

  const { data, error } = await client
    .from("student_class_enrollment_history")
    .insert(payload)
    .select();

  if (error) {
    if (isMissingRelationError(error) || isMissingColumnError(error)) {
      return [];
    }
    throw error;
  }

  return data || [];
}

function findById(rows, id) {
  const safeId = trimText(id);
  return (rows || []).find((row) => trimText(row?.id) === safeId) || null;
}

function formatDateOnly(value) {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  return trimText(value);
}

export function buildStudentPayload(record = {}, options = {}) {
  const { generateId = createId } = options;
  const id = trimText(record.id) || generateId();
  return {
    id,
    name: trimText(record.name),
    uid: trimText(record.uid),
    school: trimText(record.school),
    grade: trimText(record.grade),
    contact: trimText(record.contact),
    parent_contact: trimText(record.parentContact || record.parent_contact),
    recent_issue: trimText(record.recentIssue || record.recent_issue || record.latestIssue || record.latest_issue || record.specialNote || record.special_note),
    enroll_date: formatDateOnly(record.enrollDate || record.enroll_date || new Date()),
    status: normalizeStudentStatus(record.status),
    class_ids: getArrayField(record, "class_ids", "classIds"),
    waitlist_class_ids: getArrayField(record, "waitlist_class_ids", "waitlistClassIds"),
  };
}

export function buildClassPayload(record = {}, options = {}) {
  const { generateId = createId, candidateMembershipContext } = options;
  const id = trimText(record.id) || generateId();
  const name = trimText(record.name || record.className || record.class_name);
  const classroom = normalizeClassroomName(Object.hasOwn(record, "classroom") ? record.classroom : record.room);
  const rawSubject = trimText(record.subject);
  const subject = parseAcademicSubject(rawSubject) || rawSubject;
  const grade = trimText(record.grade);
  const subjectAreaKey = trimText(record.subjectAreaKey || record.subject_area_key);

  if (subject === "과학") {
    if (!isScienceGrade(grade)) {
      throw new Error("과학 수업은 고1~고3만 선택할 수 있습니다.");
    }
    if (!subjectAreaKey) {
      throw new Error("과학 영역을 선택하세요.");
    }
    assertScienceClassCandidateMembership(record, candidateMembershipContext);
  } else if (subjectAreaKey) {
    throw new Error("과학 수업에서만 과학 영역을 선택할 수 있습니다.");
  }

  return {
    id,
    name,
    class_type: getClassTypeValue(record),
    subject,
    subject_area_key: subjectAreaKey || null,
    grade,
    teacher: trimText(record.teacher || record.teacherName || record.teacher_name),
    schedule: trimText(record.schedule),
    ...(Object.hasOwn(record, "public_memo") || Object.hasOwn(record, "publicMemo")
      ? { public_memo: trimText(Object.hasOwn(record, "public_memo") ? record.public_memo : record.publicMemo) }
      : {}),
    room: classroom,
    capacity: toNumberOrNull(record.capacity) ?? 0,
    fee: toNumberOrNull(record.fee || record.tuition) ?? 0,
    status: trimText(record.status) || DEFAULT_CLASS_STATUS,
    student_ids: getArrayField(record, "student_ids", "studentIds"),
    waitlist_ids: getArrayField(record, "waitlist_ids", "waitlistIds").length
      ? getArrayField(record, "waitlist_ids", "waitlistIds")
      : getArrayField(record, "waitlist_student_ids", "waitlistStudentIds"),
    textbook_ids: getArrayField(record, "textbook_ids", "textbookIds"),
    ...(Object.hasOwn(record, "textbook_usage") || Object.hasOwn(record, "textbookUsage")
      ? { textbook_usage: buildClassTextbookUsage(record.textbook_usage ?? record.textbookUsage, getArrayField(record, "textbook_ids", "textbookIds")) }
      : {}),
  };
}

export function buildClassMetadataPayload(record = {}, options = {}) {
  return stripPayloadFields(
    buildClassPayload(record, options),
    ["teacher", "schedule", "room"],
  );
}

export function buildClassSubjectOptions(rows = []) {
  const legacyValues = (Array.isArray(rows) ? rows : [])
    .map((row) => trimText(row?.subject))
    .filter(Boolean)
    .map((subject) => parseAcademicSubject(subject) || subject);
  const registered = new Set(ACADEMIC_SUBJECT_VALUES);
  return [
    ...ACADEMIC_SUBJECT_VALUES,
    ...legacyValues.filter((subject, index, values) => (
      !registered.has(subject) && values.indexOf(subject) === index
    )),
  ];
}

export function buildTextbookPayload(record = {}, options = {}) {
  const { generateId = createId, now = new Date() } = options;
  const id = trimText(record.id) || generateId();
  const title = trimText(record.title || record.name);
  return {
    id,
    title,
    name: title,
    subject: trimText(record.subject),
    publisher: trimText(record.publisher),
    price: toNumberOrNull(record.price) ?? 0,
    tags: splitList(record.tags),
    lessons: Array.isArray(record.lessons) ? record.lessons : [],
    updated_at: formatDateOnly(record.updatedAt || record.updated_at || now),
  };
}

function withPublicClassesCacheRefresh(value, publicClassesCacheRefresh) {
  if (Array.isArray(value)) return Object.assign(value, { publicClassesCacheRefresh });
  if (value && typeof value === "object") return { ...value, publicClassesCacheRefresh };
  return value;
}

async function loadClassCloseBlockingRegistrations(client, classId) {
  const safeClassId = trimText(classId);
  if (!safeClassId || !client || typeof client.from !== "function") {
    return null;
  }
  try {
    // Query planned rows independently from historical completed-admission rows so
    // 20+ completed enrollments never truncate an older blocking planned row.
    const [plannedResult, batchedResult] = await Promise.all([
      client
        .from("ops_registration_enrollments")
        .select("id,track_id,student_id,admission_batch_id,status,class_start_date,created_at")
        .eq("class_id", safeClassId)
        .eq("status", "planned")
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .limit(20)
        .abortSignal(AbortSignal.timeout(8_000))
        .retry(false),
      client
        .from("ops_registration_enrollments")
        .select("id,track_id,student_id,admission_batch_id,status,class_start_date,created_at")
        .eq("class_id", safeClassId)
        .neq("status", "planned")
        .not("admission_batch_id", "is", null)
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .limit(20)
        .abortSignal(AbortSignal.timeout(8_000))
        .retry(false),
    ]);
    if (plannedResult.error && batchedResult.error) {
      return null;
    }
    const enrollmentsById = new Map();
    for (const source of [plannedResult.data, batchedResult.data]) {
      if (!Array.isArray(source)) continue;
      for (const row of source) {
        const rowId = trimText(row?.id);
        if (rowId && !enrollmentsById.has(rowId)) enrollmentsById.set(rowId, row);
      }
    }
    const enrollments = [...enrollmentsById.values()];
    if (enrollments.length === 0) {
      return null;
    }

    const batchIds = [...new Set(
      enrollments
        .map((row) => trimText(row?.admission_batch_id))
        .filter(Boolean),
    )].slice(0, 20);
    const batchById = new Map();
    let batchesLookupOk = true;
    if (batchIds.length > 0) {
      const { data: batches, error: batchesError } = await client
        .from("ops_registration_admission_batches")
        .select("id,task_id,status")
        .in("id", batchIds)
        .order("id", { ascending: true })
        .limit(20)
        .abortSignal(AbortSignal.timeout(8_000))
        .retry(false);
      if (batchesError || !Array.isArray(batches)) {
        batchesLookupOk = false;
      } else {
        for (const batch of batches) {
          const id = trimText(batch?.id);
          if (id) batchById.set(id, batch);
        }
      }
    }

    const blockingEnrollments = enrollments.filter((row) => {
      if (trimText(row?.status) === "planned") return true;
      const batchId = trimText(row?.admission_batch_id);
      if (!batchId) return false;
      if (!batchesLookupOk) return false;
      const batch = batchById.get(batchId);
      const batchStatus = trimText(batch?.status);
      return Boolean(batch && !["completed", "canceled"].includes(batchStatus));
    });
    if (blockingEnrollments.length === 0) {
      return null;
    }

    const trackIds = [...new Set(
      blockingEnrollments
        .map((row) => trimText(row?.track_id))
        .filter(Boolean),
    )].slice(0, 20);
    const trackById = new Map();
    let tracksLookupOk = true;
    if (trackIds.length > 0) {
      const { data: tracks, error: tracksError } = await client
        .from("ops_registration_subject_tracks")
        .select("id,task_id,subject,workflow_status,pipeline_status")
        .in("id", trackIds)
        .order("id", { ascending: true })
        .limit(20)
        .abortSignal(AbortSignal.timeout(8_000))
        .retry(false);
      if (tracksError || !Array.isArray(tracks)) {
        tracksLookupOk = false;
      } else {
        for (const track of tracks) {
          const id = trimText(track?.id);
          if (id) trackById.set(id, track);
        }
      }
    }

    const taskIds = [...new Set(
      blockingEnrollments.map((enrollment) => {
        const trackId = trimText(enrollment?.track_id);
        const batchId = trimText(enrollment?.admission_batch_id);
        const track = trackId ? trackById.get(trackId) : null;
        const batch = batchId ? batchById.get(batchId) : null;
        return trimText(track?.task_id || batch?.task_id);
      }).filter(Boolean),
    )].sort().slice(0, 20);
    const taskById = new Map();
    if (taskIds.length > 0) {
      const { data: tasks, error: tasksError } = await client
        .from("ops_tasks")
        .select("id,title,student_name,status")
        .in("id", taskIds)
        .order("id", { ascending: true })
        .limit(20)
        .abortSignal(AbortSignal.timeout(8_000))
        .retry(false);
      if (!tasksError && Array.isArray(tasks)) {
        for (const task of tasks) {
          const id = trimText(task?.id);
          if (id) taskById.set(id, task);
        }
      }
    }

    const seenKeys = new Set();
    const blockers = [];
    for (const enrollment of blockingEnrollments) {
      const trackId = trimText(enrollment?.track_id);
      const dedupeKey = trackId || trimText(enrollment?.id);
      if (!dedupeKey || seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);
      const batchId = trimText(enrollment?.admission_batch_id);
      const track = trackId ? trackById.get(trackId) || null : null;
      const batch = batchId ? batchById.get(batchId) || null : null;
      const taskId = trimText(track?.task_id || batch?.task_id);
      const task = taskId ? taskById.get(taskId) || null : null;
      const hasOpenBatch = Boolean(batch && !["completed", "canceled"].includes(trimText(batch.status)));
      blockers.push({
        enrollmentId: trimText(enrollment?.id),
        classId: safeClassId,
        taskId,
        trackId,
        studentName: trimText(task?.student_name || task?.title),
        subject: trimText(track?.subject),
        workflowStatus: trimText(track?.workflow_status || track?.pipeline_status),
        archivedTrack: Boolean(tracksLookupOk && trackId && !track),
        hasOpenBatch,
        enrollmentStatus: trimText(enrollment?.status),
      });
    }
    return blockers.length > 0 ? blockers : null;
  } catch {
    return null;
  }
}

async function enrichClassCloseError(client, classId, error) {
  if (!error || typeof error !== "object" || trimText(error.message) !== "class_close_open_admission_batch") {
    return error;
  }
  const classCloseBlockers = await loadClassCloseBlockingRegistrations(client, classId);
  if (!classCloseBlockers || classCloseBlockers.length === 0) {
    return error;
  }
  if (error instanceof Error) {
    const enriched = new Error(error.message);
    Object.assign(enriched, error, { classCloseBlockers });
    return enriched;
  }
  return {
    ...error,
    classCloseBlockers,
  };
}

export function createManagementService(options = {}) {
  const { supabase = sharedSupabase, generateId = createId } = options;
  let registrationRuntimeProbe = null;
  const probeRegistrationRuntime = options.probeRegistrationRuntime || (async () => {
    if (!supabase || typeof supabase.rpc !== "function") {
      return { mode: "legacy", version: 0 };
    }
    if (!registrationRuntimeProbe) {
      const { createRegistrationRuntimeProbe } = await import("../tasks/registration-runtime-probe");
      registrationRuntimeProbe = createRegistrationRuntimeProbe(supabase);
    }
    return registrationRuntimeProbe.probe();
  });
  const invalidateRegistrationRuntimeAfterReadyFailure = options.invalidateRegistrationRuntimeAfterReadyFailure || ((cause) => {
    if (registrationRuntimeProbe) return registrationRuntimeProbe.invalidateAfterReadyFailure(cause);
    throw cause;
  });
  const refreshPublicClassesCache = options.refreshPublicClassesCache || ((reason) =>
    invalidatePublicClassesCacheAfterMutation(supabase, reason));
  const classCloseRequestKeys = new Map();
  const operationalRequestKeys = new Map();
  const commitClassClose = async (client, classId, requestKey) => {
    const safeClassId = trimText(classId);
    if (!safeClassId) {
      throw new Error("수업 ID를 찾을 수 없습니다.");
    }
    const safeRequestKey = trimText(requestKey)
      || classCloseRequestKeys.get(safeClassId)
      || trimText(generateId());
    if (!safeRequestKey) {
      throw new Error("종강 요청 키를 만들 수 없습니다.");
    }
    classCloseRequestKeys.set(safeClassId, safeRequestKey);
    const { data, error } = await client.rpc("close_class_atomic_v1", {
      p_class_id: safeClassId,
      p_request_key: safeRequestKey,
    })
      .abortSignal(AbortSignal.timeout(8_000))
      .retry(false);
    if (error) {
      throw await enrichClassCloseError(client, safeClassId, error);
    }
    return data || null;
  };

  return {
    get configError() {
      return supabase ? null : supabaseConfigError || "Supabase 연결 설정을 확인해 주세요.";
    },

    async upsertAcademicSchools(schools = []) {
      const client = ensureClient(supabase);
      return upsertRows(client, "academic_schools", buildAcademicSchoolPayload(schools));
    },

    async deleteAcademicSchools(ids = []) {
      const client = ensureClient(supabase);
      return deleteRows(client, "academic_schools", ids);
    },

    async upsertTeacherCatalogs(resources = []) {
      const client = ensureClient(supabase);
      const payload = buildResourceCatalogPayload(resources, { kind: "teacher", generateId });
      const currentRows = await selectTeacherCatalogRowsByIds(client, payload);
      const changedPayload = filterChangedTeacherCatalogPayload(payload, currentRows);
      const rows = changedPayload.length > 0 ? await upsertTeacherCatalogRows(client, changedPayload) : [];
      // A previous catalog write can have committed while its profile write failed.
      // Reconcile every requested link, including unchanged catalog rows, on retry.
      await syncLinkedTeacherProfiles(client, payload);
      return rows;
    },

    async deleteTeacherCatalogs(ids = []) {
      const client = ensureClient(supabase);
      return deleteRows(client, "teacher_catalogs", ids);
    },

    async listTeacherAccountSettingsData() {
      const client = ensureClient(supabase);
      const teachersResult = await selectTeacherCatalogsWithAccountFields(client);
      const [profiles, auditLogs] = await Promise.all([
        selectAccountProfiles(client),
        selectRecentAuditLogs(client),
      ]);

      return {
        teachers: teachersResult.rows,
        profiles,
        auditLogs,
        isAccountSchemaReady: teachersResult.isAccountSchemaReady,
        schemaWarning: teachersResult.schemaWarning,
      };
    },

    async upsertClassroomCatalogs(resources = []) {
      const client = ensureClient(supabase);
      return upsertRows(
        client,
        "classroom_catalogs",
        buildResourceCatalogPayload(resources, { kind: "classroom", generateId }),
      );
    },

    async deleteClassroomCatalogs(ids = []) {
      const client = ensureClient(supabase);
      return deleteRows(client, "classroom_catalogs", ids);
    },

    async upsertClassTerms(terms = []) {
      const client = ensureClient(supabase);
      return upsertRows(client, "class_terms", buildClassTermPayload(terms, { generateId }));
    },

    async deleteClassTerm(id) {
      const client = ensureClient(supabase);
      return deleteRows(client, "class_terms", Array.isArray(id) ? id : id ? [id] : []);
    },

    async createStudent(record = {}) {
      const client = ensureClient(supabase);
      const runtime = await probeRegistrationRuntime();
      const payload = buildStudentPayload(record, { generateId });
      const created = await upsertStudentRows(
        client,
        runtime.mode === "legacy" ? payload : stripReadyStudentWriteFields(payload),
      );
      return Array.isArray(created) ? created[0] || null : created || null;
    },

    async updateStudent(record = {}) {
      const client = ensureClient(supabase);
      const runtime = await probeRegistrationRuntime();
      const payload = buildStudentPayload(record, { generateId });
      const updated = await upsertStudentRows(
        client,
        runtime.mode === "legacy" ? payload : stripReadyStudentWriteFields(payload),
      );
      return Array.isArray(updated) ? updated[0] || null : updated || null;
    },

    async updateStudentCounselingNote({ studentId, note } = {}) {
      const client = ensureClient(supabase);
      const safeStudentId = trimText(studentId);
      if (!safeStudentId) {
        throw new Error("학생 ID를 찾을 수 없습니다.");
      }
      const { data, error } = await client
        .from("students")
        .update({ counseling_note: trimText(note) })
        .eq("id", safeStudentId)
        .select();
      if (error) {
        throw error;
      }
      return Array.isArray(data) ? data[0] || null : data || null;
    },

    async deleteStudent(id) {
      const client = ensureClient(supabase);
      await assertStudentPhysicalDeleteAllowed(client, id);
      return deleteRows(client, "students", id ? [id] : []);
    },

    async createClass(record = {}, options = {}) {
      const client = ensureClient(supabase);
      const groupIds = normalizeIdList(options.groupIds);
      const payload = buildClassPayload(record, {
        generateId,
        candidateMembershipContext: options.candidateMembershipContext,
      });
      const { data, error } = await client.rpc("create_class_with_group_memberships_v1", {
        p_class: stripPayloadFields(payload, ["student_ids", "waitlist_ids"]),
        p_group_ids: groupIds,
      })
        .abortSignal(AbortSignal.timeout(8_000))
        .retry(false);
      if (error) {
        throw error;
      }
      await refreshPublicClassesCache("class");
      return Array.isArray(data) ? data[0] || null : data || null;
    },

    async updateClass(record = {}, options = {}) {
      const client = ensureClient(supabase);
      // Status-only and bulk field edits must not replay list snapshots or form defaults.
      const bulkStatusOnly = options.bulkStatusOnly === true;
      const bulkPatchFields = Array.isArray(options.bulkPatchFields) && options.bulkPatchFields.length > 0
        ? options.bulkPatchFields
        : null;
      const skipCacheRefresh = options.skipCacheRefresh === true;
      const runtime = bulkStatusOnly || bulkPatchFields ? null : await probeRegistrationRuntime();
      const payloadOptions = {
        generateId,
        candidateMembershipContext: options.candidateMembershipContext,
      };
      let scheduleOwnership = options.scheduleOwnership;
      if (options.resolveScheduleOwnership && !bulkStatusOnly) {
        const { data: defaults, error } = await client.rpc("get_class_schedule_defaults_v1", {
          p_class_id: trimText(record.id),
        }).abortSignal(AbortSignal.timeout(8_000)).retry(false);
        if (error) throw error;
        if (!["legacy", "shadow", "normalized"].includes(defaults?.storageMode)) {
          throw new Error("수업 일정 저장 방식을 확인한 뒤 다시 시도해 주세요.");
        }
        scheduleOwnership = defaults.storageMode === "normalized" ? "normalized" : undefined;
      }
      if (bulkPatchFields && scheduleOwnership === "normalized" && bulkPatchFields.some((key) => ["teacher", "schedule", "room"].includes(key))) {
        throw new Error("정규 시간표로 관리되는 수업은 수업 상세의 시간표에서 선생님/강의실을 수정해 주세요.");
      }
      const allowedBulkPatchFields = new Set(["status", "subject", "subject_area_key", "teacher", "room"]);
      let payload;
      if (bulkStatusOnly) {
        payload = { id: trimText(record.id), status: trimText(record.status) };
      } else if (bulkPatchFields) {
        payload = { id: trimText(record.id) };
        for (const key of bulkPatchFields) {
          if (!allowedBulkPatchFields.has(key)) {
            throw new Error("일괄 변경할 수 없는 항목입니다.");
          }
          if (key === "subject_area_key") {
            payload[key] = record[key] == null ? null : (trimText(record[key]) || null);
          } else {
            payload[key] = trimText(record[key]);
          }
        }
      } else {
        payload = scheduleOwnership === "normalized"
          ? buildClassMetadataPayload(record, payloadOptions)
          : buildClassPayload(record, payloadOptions);
      }
      const operationalFields = ["status", "teacher", "teacherName", "teacher_name", "schedule", "room", "classroom"];
      if (bulkStatusOnly || bulkPatchFields || operationalFields.some((key) => Object.hasOwn(record, key))) {
        const patch = stripPayloadFields(payload, ["id", "student_ids", "waitlist_ids"]);
        const body = JSON.stringify({ classId: payload.id, patch });
        const requestKey = options.requestKey || operationalRequestKeys.get(body) || generateId();
        operationalRequestKeys.set(body, requestKey);
        const action = createTimetableOperationalMutation({ requestKey,
          rpc: (_name, args) => {
            const deadline = AbortSignal.timeout(8_000);
            const write = () => client.rpc("update_class_operational_v1", args)
              .abortSignal(deadline).retry(false);
            return patch.status === ARCHIVED_CLASS_STATUS
              ? withClassCloseWriteDeadline(write, deadline)
              : write();
          }, refresh: skipCacheRefresh ? undefined : () => patch.status === ARCHIVED_CLASS_STATUS
            ? withReadDeadline(() => refreshPublicClassesCache("class"), { deadline: AbortSignal.timeout(3_000) })
            : refreshPublicClassesCache("class") });
        let outcome;
        try {
          outcome = await action.save({ classId: payload.id, patch });
        } catch (error) {
          if (patch.status === ARCHIVED_CLASS_STATUS && trimText(error?.message) === "class_close_open_admission_batch") {
            throw await enrichClassCloseError(client, payload.id, error);
          }
          if (patch.status !== ARCHIVED_CLASS_STATUS || !options.confirmCloseResult || !isUncertainClassWrite(error)) throw error;
          // Only a writer/receipt failure reaches this branch. Preflight failures
          // remain failures; confirmation never resubmits a mutation.
          const confirm = createClassCloseConfirmation({
            classId: payload.id, patch,
            readDetail: () => createManagementReadService({ supabase: client }).loadDetail({ kind: "classes", id: payload.id }),
            isCurrent: options.confirmCloseResult.isCurrent,
            onChecking: options.confirmCloseResult.onChecking,
            onConfirmed: async () => {
              if (operationalRequestKeys.get(body) === requestKey) operationalRequestKeys.delete(body);
              try {
                const cache = await withReadDeadline(() => refreshPublicClassesCache("class"), {
                  deadline: AbortSignal.timeout(3_000),
                });
                return { status: cache?.status === "pending" ? "pending" : "complete" };
              } catch {
                return { status: "pending" };
              }
            },
          });
          return confirm();
        }
        const { data, refreshStatus } = outcome;
        operationalRequestKeys.delete(body);
        const result = data?.closeResult || data?.classRow || data || null;
        return result && typeof result === "object"
          ? skipCacheRefresh ? result : { ...result, publicClassesCacheRefresh: { status: refreshStatus === "pending" ? "pending" : "complete" } }
          : result;
      }
      const updated = await updateClassMetadataRows(
        client,
        stripPayloadFields(runtime.mode === "legacy" ? payload : stripReadyClassWriteFields(payload), ["status", "schedule", "teacher", "room"]),
      );
      if (!skipCacheRefresh) await refreshPublicClassesCache("class");
      return Array.isArray(updated) ? updated[0] || null : updated || null;
    },

    async refreshPublicClassesCache(reason = "class") {
      try {
        const result = await withReadDeadline(() => refreshPublicClassesCache(reason), {
          deadline: AbortSignal.timeout(3_000),
        });
        return result && typeof result === "object" ? result : { status: "complete" };
      } catch {
        return { status: "pending" };
      }
    },

    async getClassScheduleDefaults(classId) {
      const client = ensureClient(supabase);
      const { data, error } = await client.rpc("get_class_schedule_defaults_v1", {
        p_class_id: trimText(classId),
      }).abortSignal(AbortSignal.timeout(8_000)).retry(false);
      if (error) {
        if (isMissingContinuousScheduleRpc(error)) return null;
        throw error;
      }
      return data || null;
    },

    async saveClassScheduleDefaults({
      classId,
      expectedScheduleRevision,
      slots,
      requestKey,
      reason = null,
    } = {}) {
      const client = ensureClient(supabase);
      const { data, error } = await client.rpc("save_class_schedule_defaults_v1", {
        p_class_id: trimText(classId),
        p_expected_schedule_revision: expectedScheduleRevision,
        p_slots: Array.isArray(slots) ? slots : [],
        p_request_key: trimText(requestKey),
        p_reason: reason,
      }).abortSignal(AbortSignal.timeout(8_000)).retry(false);
      if (error) throw error;
      let publicClassesCacheRefresh;
      try { publicClassesCacheRefresh = await refreshPublicClassesCache("schedule"); }
      catch { publicClassesCacheRefresh = { status: "pending" }; }
      return data && typeof data === "object" ? { ...data, publicClassesCacheRefresh } : data || null;
    },

    async initializeClassSchedule({
      classId,
      expectedScheduleRevision,
      expectedSchedulePlanHash,
      slots,
      requestKey,
    } = {}) {
      const client = ensureClient(supabase);
      const { data, error } = await client.rpc("initialize_new_class_schedule_v1", {
        p_class_id: trimText(classId),
        p_expected_schedule_revision: expectedScheduleRevision,
        p_expected_schedule_plan_hash: trimText(expectedSchedulePlanHash),
        p_slots: Array.isArray(slots) ? slots : [],
        p_request_key: trimText(requestKey),
      }).abortSignal(AbortSignal.timeout(8_000)).retry(false);
      if (error) throw error;
      let publicClassesCacheRefresh;
      try { publicClassesCacheRefresh = await refreshPublicClassesCache("schedule"); }
      catch { publicClassesCacheRefresh = { status: "pending" }; }
      return data && typeof data === "object" ? { ...data, publicClassesCacheRefresh } : data || null;
    },

    async replaceClassGroupMemberships({ classId, groupIds = [] } = {}) {
      const client = ensureClient(supabase);
      const safeClassId = trimText(classId);
      if (!safeClassId) {
        throw new Error("수업 ID를 찾을 수 없습니다.");
      }

      const nextGroupIds = normalizeIdList(groupIds);
      if (nextGroupIds.length === 0) {
        throw new Error("기간을 하나 이상 선택하세요.");
      }
      const { data, error } = await client.rpc(CLASS_REPLACE_GROUPS_RPC, {
        p_class_id: safeClassId,
        p_group_ids: nextGroupIds,
      });
      if (error) {
        throw error;
      }
      await refreshPublicClassesCache("schedule");
      return data || null;
    },

    async deleteClass(id, options = {}) {
      const client = ensureClient(supabase);
      const safeId = trimText(id);
      if (!safeId) {
        return [];
      }
      const data = await commitClassClose(client, safeId, options.requestKey);
      await refreshPublicClassesCache("class");
      return data || [];
    },

    async createTextbook(record = {}) {
      const client = ensureClient(supabase);
      const created = await upsertRows(client, "textbooks", buildTextbookPayload(record, { generateId }));
      const publicClassesCacheRefresh = await refreshPublicClassesCache("textbook");
      return withPublicClassesCacheRefresh(Array.isArray(created) ? created[0] || null : created || null, publicClassesCacheRefresh);
    },

    async updateTextbook(record = {}) {
      const client = ensureClient(supabase);
      const updated = await upsertRows(client, "textbooks", buildTextbookPayload(record, { generateId }));
      const publicClassesCacheRefresh = await refreshPublicClassesCache("textbook");
      return withPublicClassesCacheRefresh(Array.isArray(updated) ? updated[0] || null : updated || null, publicClassesCacheRefresh);
    },

    async deleteTextbook(id) {
      const client = ensureClient(supabase);
      const safeId = trimText(id);
      if (!safeId) {
        return { ids: [], deletedIds: [], archivedIds: [] };
      }
      const hasRow = async (queryPromise) => {
        const { data, error } = await queryPromise;
        if (error) {
          if (isMissingRelationError(error) || isMissingColumnError(error)) return false;
          throw error;
        }
        return Array.isArray(data) && data.length > 0;
      };
      const checks = [
        hasRow(
          client
            .from("textbook_stock_moves")
            .select("id,textbook_id")
            .in("textbook_id", [safeId])
            .order("id", { ascending: true })
            .limit(1)
            .abortSignal(AbortSignal.timeout(MANAGEMENT_READ_TIMEOUT_MS))
            .retry(false),
        ),
        hasRow(
          client
            .from("textbook_purchase_order_lines")
            .select("id,textbook_id")
            .in("textbook_id", [safeId])
            .order("id", { ascending: true })
            .limit(1)
            .abortSignal(AbortSignal.timeout(MANAGEMENT_READ_TIMEOUT_MS))
            .retry(false),
        ),
        hasRow(
          client
            .from("textbook_sale_lines")
            .select("id,textbook_id")
            .in("textbook_id", [safeId])
            .order("id", { ascending: true })
            .limit(1)
            .abortSignal(AbortSignal.timeout(MANAGEMENT_READ_TIMEOUT_MS))
            .retry(false),
        ),
        hasRow(
          client
            .from("textbook_stock_counts")
            .select("id,textbook_id")
            .in("textbook_id", [safeId])
            .order("id", { ascending: true })
            .limit(1)
            .abortSignal(AbortSignal.timeout(MANAGEMENT_READ_TIMEOUT_MS))
            .retry(false),
        ),
        hasRow(
          client
            .from("ops_registration_enrollments")
            .select("id,textbook_id")
            .in("textbook_id", [safeId])
            .order("id", { ascending: true })
            .limit(1)
            .abortSignal(AbortSignal.timeout(MANAGEMENT_READ_TIMEOUT_MS))
            .retry(false),
        ),
        hasRow(
          client
            .from("ops_registration_enrollments")
            .select("id,textbook_ids")
            .overlaps("textbook_ids", [safeId])
            .order("id", { ascending: true })
            .limit(1)
            .abortSignal(AbortSignal.timeout(MANAGEMENT_READ_TIMEOUT_MS))
            .retry(false),
        ),
        /[",\\[\]]/u.test(safeId)
          ? Promise.resolve(false)
          : hasRow(
            client
              .from("classes")
              .select("id,textbook_ids")
              .or(`textbook_ids.cs.["${safeId}"]`)
              .order("id", { ascending: true })
              .limit(1)
              .abortSignal(AbortSignal.timeout(MANAGEMENT_READ_TIMEOUT_MS))
              .retry(false),
          ),
      ];
      const isReferenced = (await Promise.all(checks)).some(Boolean);

      let deleted;
      if (isReferenced) {
        const { error: archiveError } = await client
          .from("textbooks")
          .update({
            status: "inactive",
            updated_at: new Date().toISOString().slice(0, 10),
          })
          .in("id", [safeId])
          .select("id")
          .order("id", { ascending: true })
          .limit(1)
          .abortSignal(AbortSignal.timeout(MANAGEMENT_READ_TIMEOUT_MS))
          .retry(false);
        if (archiveError) throw archiveError;
        deleted = { ids: [safeId], deletedIds: [], archivedIds: [safeId] };
      } else {
        const removed = await deleteRows(client, "textbooks", [safeId]);
        deleted = { ids: [safeId], deletedIds: removed.deletedIds, archivedIds: [] };
      }

      if (deleted.deletedIds.length === 0 && deleted.archivedIds.length === 0) return deleted;
      const publicClassesCacheRefresh = await refreshPublicClassesCache("textbook");
      return withPublicClassesCacheRefresh(deleted, publicClassesCacheRefresh);
    },

    async listStudents() {
      const client = ensureClient(supabase);
      return selectRows(client, "students");
    },

    async listClasses() {
      const client = ensureClient(supabase);
      return selectRows(client, "classes");
    },

    async searchRelationPicker({ kind, search = "" } = {}) {
      const client = ensureClient(supabase);
      const normalizedSearch = trimText(search);
      if (kind === "students") {
        const { data, error } = await client
          .from("classes")
          .select("id,name,subject,grade,status,schedule,teacher,room")
          .ilike("name", `%${normalizedSearch}%`)
          .order("name", { ascending: true })
          .order("id", { ascending: true })
          .limit(30)
          .abortSignal(AbortSignal.timeout(8_000))
          .retry(false);
        if (error) throw error;
        return (data || []).map(normalizeClassRelationRecord);
      }
      if (kind === "classes") {
        const { data, error } = await client
          .from("students")
          .select("id,name,school,grade,status,recent_issue")
          .ilike("name", `%${normalizedSearch}%`)
          .order("name", { ascending: true })
          .order("id", { ascending: true })
          .limit(30)
          .abortSignal(AbortSignal.timeout(8_000))
          .retry(false);
        if (error) throw error;
        return data || [];
      }
      return [];
    },

    async assignStudentToClass({ studentId, classId, mode = "enrolled" } = {}) {
      const client = ensureClient(supabase);
      const safeStudentId = trimText(studentId);
      const safeClassId = trimText(classId);
      const registrationRuntime = await probeRegistrationRuntime();
      if (registrationRuntime.mode === "maintenance") {
        throw new Error("데이터 전환 중에는 학생 명단을 변경할 수 없습니다.");
      }
      const [student, classItem] = await Promise.all([
        selectStudentRosterRecord(client, safeStudentId),
        selectClassRosterRecord(client, safeClassId),
      ]);
      if (!student || !classItem) {
        throw new Error("학생 또는 수업 데이터를 찾을 수 없습니다.");
      }

      const enrolled = mode === "enrolled";
      const previousMode = getStudentClassMode(student, safeClassId);
      const nextMode = enrolled ? "enrolled" : "waitlist";
      if (registrationRuntime.mode === "ready") {
        const committed = await client.rpc("set_student_class_roster_mode", {
          p_student_id: safeStudentId,
          p_class_id: safeClassId,
          p_next_mode: nextMode,
          p_expected_mode: previousMode || "removed",
          p_memo: "management_roster",
        });
        if (committed.error) {
          if (isMissingRegistrationRosterRpc(committed.error)) {
            invalidateRegistrationRuntimeAfterReadyFailure(committed.error);
          }
          throw committed.error;
        }
        if (!committed.data || typeof committed.data !== "object" || Array.isArray(committed.data)) {
          throw new Error("학생 명단 변경 결과를 다시 불러오세요.");
        }
        const { student: nextStudent, class: nextClass } = buildCommittedRosterRecords(
          student,
          classItem,
          committed.data,
          nextMode,
        );
        return { student: nextStudent, class: nextClass };
      }
      const nextStudentClassIds = enrolled ? addUnique(student.class_ids || student.classIds, safeClassId) : removeId(student.class_ids || student.classIds, safeClassId);
      const nextStudentWaitlistIds = enrolled
        ? removeId(student.waitlist_class_ids || student.waitlistClassIds, safeClassId)
        : addUnique(student.waitlist_class_ids || student.waitlistClassIds, safeClassId);
      const nextClassStudentIds = enrolled
        ? addUnique(classItem.student_ids || classItem.studentIds, safeStudentId)
        : removeId(classItem.student_ids || classItem.studentIds, safeStudentId);
      const nextClassWaitlistIds = enrolled
        ? removeId(getClassWaitlistIds(classItem), safeStudentId)
        : addUnique(getClassWaitlistIds(classItem), safeStudentId);
      const nextStudent = {
        ...student,
        class_ids: nextStudentClassIds,
        classIds: nextStudentClassIds,
        waitlist_class_ids: nextStudentWaitlistIds,
        waitlistClassIds: nextStudentWaitlistIds,
      };
      const nextClass = {
        ...classItem,
        student_ids: nextClassStudentIds,
        studentIds: nextClassStudentIds,
        waitlist_ids: nextClassWaitlistIds,
        waitlistIds: nextClassWaitlistIds,
        waitlist_student_ids: nextClassWaitlistIds,
        waitlistStudentIds: nextClassWaitlistIds,
      };
      let studentSaved = false;
      let classSaved = false;
      try {
        await updateStudentRosterRecord(client, safeStudentId, nextStudent);
        studentSaved = true;
        await updateClassRosterRecord(client, safeClassId, nextClass);
        classSaved = true;
      } catch (writeError) {
        await restoreRelationRowsAfterFailure(client, {
          student,
          classItem,
          studentSaved,
          classSaved,
        });
        throw writeError;
      }
      if (previousMode !== nextMode) {
        await insertStudentClassHistory(client, [{
          student_id: safeStudentId,
          class_id: safeClassId,
          action: nextMode,
          previous_mode: previousMode || null,
          next_mode: nextMode,
        }]);
      }
      return { student: nextStudent, class: nextClass };
    },

    async removeStudentFromClass({ studentId, classId } = {}) {
      const client = ensureClient(supabase);
      const safeStudentId = trimText(studentId);
      const safeClassId = trimText(classId);
      const registrationRuntime = await probeRegistrationRuntime();
      if (registrationRuntime.mode === "maintenance") {
        throw new Error("데이터 전환 중에는 학생 명단을 변경할 수 없습니다.");
      }
      const [student, classItem] = await Promise.all([
        selectStudentRosterRecord(client, safeStudentId),
        selectClassRosterRecord(client, safeClassId),
      ]);
      if (!student && !classItem) {
        throw new Error("학생 또는 수업 데이터를 찾을 수 없습니다.");
      }
      const previousMode = getStudentClassMode(student, safeClassId) || getClassStudentMode(classItem, safeStudentId);
      if (registrationRuntime.mode === "ready") {
        if (!student || !classItem) {
          throw new Error("학생 또는 수업 데이터를 찾을 수 없습니다.");
        }
        const committed = await client.rpc("set_student_class_roster_mode", {
          p_student_id: safeStudentId,
          p_class_id: safeClassId,
          p_next_mode: "removed",
          p_expected_mode: previousMode || "removed",
          p_memo: "management_roster",
        });
        if (committed.error) {
          if (isMissingRegistrationRosterRpc(committed.error)) {
            invalidateRegistrationRuntimeAfterReadyFailure(committed.error);
          }
          throw committed.error;
        }
        if (!committed.data || typeof committed.data !== "object" || Array.isArray(committed.data)) {
          throw new Error("학생 명단 변경 결과를 다시 불러오세요.");
        }
        const { student: nextStudent, class: nextClass } = buildCommittedRosterRecords(
          student,
          classItem,
          committed.data,
          "removed",
        );
        return { student: nextStudent, class: nextClass };
      }
      const nextStudent = student
        ? {
            ...student,
            class_ids: removeId(student.class_ids || student.classIds, safeClassId),
            classIds: removeId(student.class_ids || student.classIds, safeClassId),
            waitlist_class_ids: removeId(student.waitlist_class_ids || student.waitlistClassIds, safeClassId),
            waitlistClassIds: removeId(student.waitlist_class_ids || student.waitlistClassIds, safeClassId),
          }
        : null;
      const nextWaitlistIds = removeId(getClassWaitlistIds(classItem), safeStudentId);
      const nextClass = classItem
        ? {
            ...classItem,
            student_ids: removeId(classItem.student_ids || classItem.studentIds, safeStudentId),
            studentIds: removeId(classItem.student_ids || classItem.studentIds, safeStudentId),
            waitlist_ids: nextWaitlistIds,
            waitlistIds: nextWaitlistIds,
            waitlist_student_ids: nextWaitlistIds,
            waitlistStudentIds: nextWaitlistIds,
          }
        : null;
      let studentSaved = false;
      let classSaved = false;
      try {
        if (nextStudent) {
          await updateStudentRosterRecord(client, safeStudentId, nextStudent);
          studentSaved = true;
        }
        if (nextClass) {
          await updateClassRosterRecord(client, safeClassId, nextClass);
          classSaved = true;
        }
      } catch (writeError) {
        await restoreRelationRowsAfterFailure(client, {
          student,
          classItem,
          studentSaved,
          classSaved,
        });
        throw writeError;
      }
      if (previousMode && student && classItem) {
        await insertStudentClassHistory(client, [{
          student_id: safeStudentId,
          class_id: safeClassId,
          action: "removed",
          previous_mode: previousMode,
          next_mode: null,
        }]);
      }
      return { student: nextStudent, class: nextClass };
    },
  };
}

export const managementService = createManagementService({ supabase: sharedSupabase });
