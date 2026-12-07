const MAKEUP_REQUEST_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// A preservation tag, never an authorization grant. SQL still validates occupancy.
export function isRequestMakeupSession(session) {
  const requestId = session?.makeupRequestId;
  if (typeof requestId !== 'string' || !MAKEUP_REQUEST_UUID.test(requestId)) return false;
  const adoption = session.makeupAdoption;
  if (session.makeupRequestRole === 'makeup' && adoption?.version === 1
    && typeof session.id === 'string' && session.id.trim() && adoption.makeupId === session.id
    && typeof adoption.originalId === 'string' && adoption.originalId.trim() && adoption.originalId !== session.id
    && (session.sessionKey === undefined || session.sessionKey === session.id)
    && typeof adoption.requestUpdatedAt === 'string' && Number.isFinite(Date.parse(adoption.requestUpdatedAt))) return true;
  if (session.makeupRequestRole === 'cancel' && typeof (session.id || session.sessionKey) === 'string') return true;
  if (session.id === `makeup-cancel:${requestId}` && session.sessionKey === session.id) return true;
  const prefix = `makeup-request:${requestId}:`;
  return typeof session.id === 'string' && session.id.startsWith(prefix)
    && /^[0-9]+$/.test(session.id.slice(prefix.length))
    && session.sessionKey === session.id;
}

function parseSchedule(scheduleStr = "") {
  const text = String(scheduleStr || "").trim();
  if (!text) {
    return [];
  }

  const matches = text.match(/[월화수목금토일]/g) || [];
  return matches.map((day) => ({ day }));
}

export const SCHEDULE_PLAN_VERSION = 2;
export const DAY_OPTIONS = [
  { value: 1, label: "\uC6D4" },
  { value: 2, label: "\uD654" },
  { value: 3, label: "\uC218" },
  { value: 4, label: "\uBAA9" },
  { value: 5, label: "\uAE08" },
  { value: 6, label: "\uD1A0" },
  { value: 0, label: "\uC77C" },
];
export const SUBJECT_OPTIONS = ["\uC601\uC5B4", "\uC218\uD559"];
export const SESSION_COUNT_OPTIONS = Array.from(
  { length: 12 },
  (_, index) => index + 1,
);

const DAY_TO_INDEX = {
  "\uC77C": 0,
  "\uC6D4": 1,
  "\uD654": 2,
  "\uC218": 3,
  "\uBAA9": 4,
  "\uAE08": 5,
  "\uD1A0": 6,
};

const STATE_PRIORITY = {
  active: 0,
  force_active: 0,
  exception: 1,
  tbd: 2,
  makeup: 3,
  skipped: 4,
};

const PERIOD_COLORS = [
  "#5c8f7d",
  "#8d73bc",
  "#758d58",
  "#a46f90",
  "#4f8e87",
  "#8b7a58",
];

const DEFAULT_PLAN_RANGE = {
  rangeType: "custom",
  start: "",
  end: "",
  label: "",
  memo: "",
};

const DEFAULT_ACTUAL_RANGE = {
  status: "pending",
  rangeType: "custom",
  start: "",
  end: "",
  label: "",
  publicNote: "",
  teacherNote: "",
  updatedAt: "",
};

function createPlannerId() {
  if (typeof window !== "undefined" && window.crypto?.randomUUID) {
    return window.crypto.randomUUID();
  }

  return `plan-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function buildDeterministicSessionId(source = {}, countedSessions = null) {
  const parts = ["session"];
  if (Number.isFinite(Number(countedSessions)) && Number(countedSessions) > 0) {
    parts.push(String(Math.round(Number(countedSessions))).padStart(3, "0"));
  }

  const sourceDate = String(source?.date || "").trim();
  const billingId = String(source?.billingId || "").trim();
  const scheduleState = String(source?.state || "active").trim();
  const originalDate = String(source?.originalDate || "").trim();
  const makeupDate = String(source?.makeupDate || "").trim();

  if (sourceDate) parts.push(sourceDate);
  if (billingId) parts.push(billingId);
  if (originalDate) parts.push(originalDate);
  if (makeupDate) parts.push(makeupDate);
  if (scheduleState) parts.push(scheduleState);

  return parts.join(":");
}

function clampMonth(value) {
  const monthMatch = String(value || "").match(/(?:^|\D)(1[0-2]|0?[1-9])(?:\D|$)/);
  if (monthMatch) {
    return Number(monthMatch[1]);
  }

  const number = Number(value);
  if (!Number.isFinite(number) || number < 1 || number > 12) {
    return 1;
  }
  return number;
}

export function getNextBillingPeriodMonth(period = {}) {
  const currentMonth = clampMonth(
    period.month || period.label || period.endDate || period.startDate,
  );
  return currentMonth >= 12 ? 1 : currentMonth + 1;
}

function clampSessionCount(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 1) {
    return 4;
  }
  return Math.max(Math.round(number), 1);
}

function getRecommendedSessionCount(selectedDays = []) {
  const weeklyCount = uniqueSortedDays(selectedDays).length;
  return weeklyCount > 0 ? weeklyCount * 4 : 0;
}

function uniqueSortedDays(days = []) {
  return [
    ...new Set(
      (days || [])
        .map((value) => Number(value))
        .filter((value) => Number.isInteger(value) && value >= 0 && value <= 6),
    ),
  ].sort((left, right) => {
    const leftIndex = DAY_OPTIONS.findIndex((item) => item.value === left);
    const rightIndex = DAY_OPTIONS.findIndex((item) => item.value === right);
    return leftIndex - rightIndex;
  });
}

export function parseDateValue(value) {
  if (
    !value ||
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return null;
  }

  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (
    Number.isNaN(date.getTime()) ||
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }

  return date;
}

export function toDateString(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return "";
  }

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addDays(date, amount) {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

function getDateLabel(dateString) {
  const date = parseDateValue(dateString);
  if (!date) return dateString || "-";
  const dayLabel = [
    "\uC77C",
    "\uC6D4",
    "\uD654",
    "\uC218",
    "\uBAA9",
    "\uAE08",
    "\uD1A0",
  ][date.getDay()];
  return `${date.getMonth() + 1}/${date.getDate()} (${dayLabel})`;
}

function getDateTime(value) {
  const date = parseDateValue(value);
  return date ? date.getTime() : 0;
}

function normalizeSubject(subject) {
  const safeValue = String(subject || "").trim();
  if (!safeValue) {
    return SUBJECT_OPTIONS[0];
  }
  if (SUBJECT_OPTIONS.includes(safeValue)) {
    return safeValue;
  }
  return safeValue;
}

export function getFullClassName(subject, className) {
  const safeSubject = normalizeSubject(subject);
  const safeClassName = String(className || "").trim();
  if (!safeClassName) {
    return "";
  }
  return `[${safeSubject}] ${safeClassName}`;
}

export function deriveSelectedDaysFromSchedule(schedule) {
  const slots = parseSchedule(schedule || "");
  const indexes = slots
    .map((slot) => DAY_TO_INDEX[slot.day])
    .filter((value) => Number.isInteger(value));
  return uniqueSortedDays(indexes);
}

export function computeAutoEndDate(startDate, selectedDays, sessionCount) {
  const start = parseDateValue(startDate);
  const days = uniqueSortedDays(selectedDays);
  const targetCount = clampSessionCount(sessionCount);

  if (!start || days.length === 0 || targetCount < 1) {
    return "";
  }

  let cursor = new Date(start);
  let foundCount = 0;
  let protection = 0;

  while (foundCount < targetCount && protection < 366) {
    if (days.includes(cursor.getDay())) {
      foundCount += 1;
    }

    if (foundCount < targetCount) {
      cursor = addDays(cursor, 1);
    }
    protection += 1;
  }

  return toDateString(cursor);
}

export function getSuggestedNextStartDate(previousEndDate, selectedDays) {
  const previousDate = parseDateValue(previousEndDate);
  if (!previousDate) {
    return "";
  }

  const days = uniqueSortedDays(selectedDays);
  let cursor = addDays(previousDate, 1);
  let protection = 0;

  if (days.length === 0) {
    return toDateString(cursor);
  }

  while (!days.includes(cursor.getDay()) && protection < 14) {
    cursor = addDays(cursor, 1);
    protection += 1;
  }

  return toDateString(cursor);
}

function normalizeSessionStateEntry(entry) {
  if (!entry) {
    return null;
  }

  if (typeof entry === "string") {
    return {
      state: entry,
      memo: "",
      makeupDate: "",
    };
  }

  return {
    state: String(entry.state || "").trim() || "active",
    memo: String(entry.memo || "").trim(),
    makeupMemo: String(entry.makeupMemo || "").trim(),
    makeupDate: String(entry.makeupDate || "").trim(),
  };
}

function normalizeSessionStates(states) {
  return Object.entries(states || {}).reduce((result, [dateString, value]) => {
    if (!parseDateValue(dateString)) {
      return result;
    }

    const normalized = normalizeSessionStateEntry(value);
    if (!normalized) {
      return result;
    }

    if (
      normalized.state === "active" &&
      !normalized.memo &&
      !normalized.makeupMemo &&
      !normalized.makeupDate
    ) {
      return result;
    }

    result[dateString] = normalized;
    return result;
  }, {});
}

function buildSessionStateDraft(
  existing,
  { nextState, memo, makeupMemo, makeupDate, isForced },
) {
  const current = existing || {
    state: isForced ? "force_active" : "active",
    memo: "",
    makeupMemo: "",
    makeupDate: "",
  };
  const nextMemo = memo ?? current.memo ?? "";
  const nextMakeupMemo = makeupMemo ?? current.makeupMemo ?? "";
  const nextMakeupDate = makeupDate ?? current.makeupDate ?? "";

  if (nextState === "active") {
    if (isForced) {
      return {
        state: "force_active",
        memo: nextMemo,
        makeupDate: "",
      };
    }

    if (!nextMemo && !nextMakeupMemo && !nextMakeupDate) {
      return null;
    }

    return {
      state: "active",
      memo: nextMemo,
      makeupDate: "",
    };
  }

  return {
    state: nextState,
    memo: nextMemo,
    makeupMemo: nextState === "exception" ? nextMakeupMemo : "",
    makeupDate: nextState === "exception" ? nextMakeupDate : "",
  };
}

function applySessionStateChange(planInput, dateString, options) {
  if (!parseDateValue(dateString)) {
    return planInput;
  }

  const current = planInput?.sessionStates?.[dateString];
  const nextStates = { ...(planInput?.sessionStates || {}) };
  const nextDraft = buildSessionStateDraft(current, options);

  if (!nextDraft) {
    delete nextStates[dateString];
  } else {
    nextStates[dateString] = nextDraft;
  }

  return {
    ...(planInput || {}),
    sessionStates: nextStates,
  };
}

export function applyCalendarDateToggle(planInput, dateString, meta = {}) {
  const currentEntry = planInput?.sessionStates?.[dateString] || {};
  const currentState = currentEntry.state || "";

  if (!currentState) {
    if (meta?.hasSession) {
      return applySessionStateChange(planInput, dateString, {
        nextState: "exception",
        isForced: false,
      });
    }

    return applySessionStateChange(planInput, dateString, {
      nextState: "exception",
      isForced: false,
    });
  }

  if (currentState === "force_active") {
    return applySessionStateChange(planInput, dateString, {
      nextState: "exception",
      memo: planInput?.sessionStates?.[dateString]?.memo || "",
      isForced: false,
    });
  }

  if (currentState === "makeup") {
    return applySessionStateChange(planInput, dateString, {
      nextState: "tbd",
      memo: planInput?.sessionStates?.[dateString]?.memo || "",
      isForced: false,
    });
  }

  if (currentState === "exception") {
    if (currentEntry.makeupDate) {
      return applySessionStateChange(planInput, dateString, {
        nextState: "active",
        memo: "",
        makeupDate: "",
        isForced: false,
      });
    }

    return applySessionStateChange(planInput, dateString, {
      nextState: "makeup",
      memo: currentEntry.memo || "",
      isForced: false,
    });
  }

  if (currentState === "tbd") {
    return applySessionStateChange(planInput, dateString, {
      nextState: "skipped",
      memo: planInput?.sessionStates?.[dateString]?.memo || "",
      isForced: false,
    });
  }

  if (currentState === "skipped") {
    return applySessionStateChange(planInput, dateString, {
      nextState: "active",
      memo: planInput?.sessionStates?.[dateString]?.memo || "",
      isForced: !meta?.hasBaseSession,
    });
  }

  return applySessionStateChange(planInput, dateString, {
    nextState: "exception",
    memo: planInput?.sessionStates?.[dateString]?.memo || "",
    makeupDate: planInput?.sessionStates?.[dateString]?.makeupDate || "",
    isForced: false,
  });
}

export function applyCalendarDateSubstitution(planInput, sourceDate, targetDate) {
  if (!parseDateValue(sourceDate) || !parseDateValue(targetDate)) {
    return planInput;
  }

  return applySessionStateChange(planInput, sourceDate, {
    nextState: "exception",
    memo: planInput?.sessionStates?.[sourceDate]?.memo || "수업 대체",
    makeupMemo: planInput?.sessionStates?.[sourceDate]?.makeupMemo || "",
    makeupDate: targetDate,
    isForced: false,
  });
}

export function getCalendarDaySurface(session, monthColor = "#216e4e") {
  const state = session?.state || "";

  if (!state) {
    return {
      isFilled: false,
      fillColor: "transparent",
      textColor: "#94a3b8",
      mutedTextColor: "#cbd5e1",
    };
  }

  let fillColor = monthColor || "#216e4e";
  if (state === "exception") {
    fillColor = "#dc2626";
  } else if (state === "tbd") {
    fillColor = "#d97706";
  } else if (state === "makeup") {
    fillColor = "#2563eb";
  }

  return {
    isFilled: true,
    fillColor,
    textColor: "#ffffff",
    mutedTextColor: "rgba(255, 255, 255, 0.82)",
  };
}

function extractMonth(dateString) {
  const date = parseDateValue(dateString);
  return date ? date.getMonth() + 1 : 1;
}

function buildDeterministicBillingPeriodId(period = {}, index = 0, resolvedEndDate = "") {
  const explicitId = String(period.id || "").trim();
  if (explicitId) {
    return explicitId;
  }

  const startDate = String(period.startDate || "").trim() || "undated";
  const endDate = String(resolvedEndDate || period.endDate || "").trim() || "open";
  const month = clampMonth(period.month || extractMonth(startDate));
  return `period-${String(index + 1).padStart(2, "0")}-${startDate}-${endDate}-${month}`;
}

function createBillingPeriod(
  period = {},
  index = 0,
  selectedDays = [],
  sessionCount = 4,
) {
  const startDate = String(period.startDate || "").trim();
  const resolvedEndDate = String(period.endDate || "").trim() || computeAutoEndDate(startDate, selectedDays, sessionCount);
  const hasExplicitMonth = String(period.month || "").trim().length > 0;
  const monthAnchorDate = resolvedEndDate || startDate;
  const month = hasExplicitMonth
    ? clampMonth(period.month)
    : monthAnchorDate
      ? extractMonth(monthAnchorDate)
      : clampMonth(extractMonth(startDate));

  return {
    id: buildDeterministicBillingPeriodId(period, index, resolvedEndDate),
    month,
    label: `${month}\uC6D4`,
    startDate,
    endDate: resolvedEndDate,
    totalSessions: Number(period.totalSessions || 0),
    color: period.color || PERIOD_COLORS[index % PERIOD_COLORS.length],
  };
}

function ensureUniqueBillingPeriodIds(periods = []) {
  const usedIds = new Set();
  const baseCounts = new Map();

  return periods.map((period, index) => {
    const baseId =
      String(period?.id || "").trim() ||
      buildDeterministicBillingPeriodId(period, index, period?.endDate);
    const nextCount = (baseCounts.get(baseId) || 0) + 1;
    baseCounts.set(baseId, nextCount);

    let resolvedId = baseId;
    if (usedIds.has(resolvedId)) {
      let suffix = nextCount;
      do {
        resolvedId = `${baseId}-${suffix}`;
        suffix += 1;
      } while (usedIds.has(resolvedId));
    }

    usedIds.add(resolvedId);
    return resolvedId === period.id ? period : { ...period, id: resolvedId };
  });
}

function createInitialBillingPeriods(
  rawPlan,
  defaults,
  selectedDays,
  globalSessionCount,
) {
  if (Array.isArray(rawPlan?.billingPeriods)) {
    if (rawPlan.billingPeriods.length === 0) {
      return [];
    }

    return ensureUniqueBillingPeriodIds(
      rawPlan.billingPeriods.map((period, index) =>
        createBillingPeriod(period, index, selectedDays, globalSessionCount),
      ),
    );
  }

  const startDate = String(defaults.startDate || "").trim();
  const endDate = String(defaults.endDate || "").trim();

  return ensureUniqueBillingPeriodIds([
    createBillingPeriod(
      {
        month: extractMonth(startDate),
        startDate,
        endDate,
      },
      0,
      selectedDays,
      globalSessionCount,
    ),
  ]);
}

export function isDateWithinScheduleBillingPeriods(
  rawPlan = {},
  defaults = {},
  dateValue = "",
) {
  const date = parseDateValue(dateValue);
  if (!date) return false;

  const selectedDays = uniqueSortedDays(
    rawPlan?.selectedDays?.length
      ? rawPlan.selectedDays
      : deriveSelectedDaysFromSchedule(defaults.schedule || ""),
  );
  const billingPeriods = createInitialBillingPeriods(
    rawPlan,
    defaults,
    selectedDays,
    getRecommendedSessionCount(selectedDays),
  );

  return billingPeriods.some((period) => {
    const periodStart = parseDateValue(period.startDate);
    const periodEnd = parseDateValue(period.endDate);
    return (
      periodStart &&
      periodEnd &&
      periodStart <= date &&
      date <= periodEnd
    );
  });
}

function normalizeRangeType(value, fallback = "custom") {
  if (value === "pages" || value === "lessons" || value === "custom") {
    return value;
  }
  return fallback;
}

function normalizePlanRange(plan = {}) {
  return {
    rangeType: normalizeRangeType(plan.rangeType, DEFAULT_PLAN_RANGE.rangeType),
    start: String(plan.start || "").trim(),
    end: String(plan.end || "").trim(),
    label: String(plan.label || "").trim(),
    memo: String(plan.memo || "").trim(),
  };
}

function normalizeActualRange(actual = {}) {
  const status =
    actual.status === "done" || actual.status === "partial"
      ? actual.status
      : "pending";
  return {
    status,
    rangeType: normalizeRangeType(
      actual.rangeType,
      DEFAULT_ACTUAL_RANGE.rangeType,
    ),
    start: String(actual.start || "").trim(),
    end: String(actual.end || "").trim(),
    label: String(actual.label || "").trim(),
    publicNote: String(actual.publicNote || "").trim(),
    teacherNote: String(actual.teacherNote || "").trim(),
    updatedAt: String(actual.updatedAt || "").trim(),
  };
}

function normalizeTextbookRangePresets(rawPresets = []) {
  if (!Array.isArray(rawPresets)) {
    return [];
  }

  const seen = new Set();
  return rawPresets
    .map((preset, index) => {
      const start = String(preset?.start || preset?.from || "").trim();
      const end = String(preset?.end || preset?.to || "").trim();
      const label =
        String(preset?.label || preset?.title || preset?.name || "").trim() ||
        [start, end].filter(Boolean).join(" ~ ");

      if (!label && !start && !end) {
        return null;
      }

      return {
        key: String(preset?.key || preset?.id || `saved-${index}-${label || start || end}`).trim(),
        label: label || start || end,
        start: start || label || end,
        end: end || start || label,
        memo: String(preset?.memo || preset?.note || "").trim(),
      };
    })
    .filter(Boolean)
    .filter((preset) => {
      const key = `${preset.label}:${preset.start}:${preset.end}`.replace(/\s+/g, "").toLowerCase();
      if (!key || seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    })
    .slice(0, 12);
}

function normalizeTextbookCatalog(rawPlan, defaults = {}) {
  const rawTextbooks = Array.isArray(rawPlan?.textbooks)
    ? rawPlan.textbooks
    : [];
  const idsFromDefaults = Array.isArray(defaults.textbookIds)
    ? defaults.textbookIds
    : [];
  const rawCatalog = rawTextbooks
    .map((textbook, index) => ({
      textbookId: String(textbook?.textbookId || textbook?.id || "").trim(),
      order: Number.isFinite(Number(textbook?.order))
        ? Number(textbook.order)
        : index,
      role:
        textbook?.role === "supplement"
          ? "supplement"
          : index === 0
            ? "main"
            : "supplement",
      alias: String(textbook?.alias || "").trim(),
      area: String(textbook?.area || textbook?.category || "").trim(),
      subSubject: String(
        textbook?.subSubject || textbook?.sub_subject || textbook?.unit || "",
      ).trim(),
      startSessionId: String(
        textbook?.startSessionId || textbook?.start_session_id || "",
      ).trim(),
      endSessionId: String(
        textbook?.endSessionId || textbook?.end_session_id || "",
      ).trim(),
      rangePresets: normalizeTextbookRangePresets(
        textbook?.rangePresets ||
          textbook?.range_presets ||
          textbook?.lessonRangePresets ||
          textbook?.lesson_range_presets ||
          textbook?.presets ||
          [],
      ),
    }))
    .filter((textbook) => textbook.textbookId)
    .sort((left, right) => left.order - right.order);

  if (idsFromDefaults.length > 0) {
    const rawMap = new Map(
      rawCatalog.map((textbook) => [textbook.textbookId, textbook]),
    );
    const combinedTextbookIds = [
      ...new Set(
        [
          ...idsFromDefaults.map((value) => String(value || "").trim()),
          ...rawCatalog.map((textbook) => textbook.textbookId),
        ].filter(Boolean),
      ),
    ];
    return combinedTextbookIds.map((textbookId, index) => {
      const textbookMeta = (defaults.textbooks || []).find(
        (item) => String(item?.id || "") === textbookId,
      );
      const previous = rawMap.get(textbookId);
      return {
        textbookId,
        order: index,
        role:
          previous?.role === "main"
            ? "main"
            : index === 0 && previous?.role !== "supplement"
              ? "main"
              : "supplement",
        alias: previous?.alias || String(textbookMeta?.title || "").trim(),
        area:
          previous?.area ||
          String(textbookMeta?.category || textbookMeta?.area || "").trim(),
        subSubject:
          previous?.subSubject ||
          String(
            textbookMeta?.subSubject ||
              textbookMeta?.sub_subject ||
              textbookMeta?.unit ||
              "",
          ).trim(),
        startSessionId: previous?.startSessionId || "",
        endSessionId: previous?.endSessionId || "",
        rangePresets: previous?.rangePresets || [],
      };
    });
  }

  return rawCatalog.map((textbook, index) => ({
    ...textbook,
    order: index,
    role:
      index === 0 && textbook.role !== "supplement" ? "main" : textbook.role,
    area: String(textbook.area || "").trim(),
    subSubject: String(textbook.subSubject || "").trim(),
    startSessionId: String(textbook.startSessionId || "").trim(),
    endSessionId: String(textbook.endSessionId || "").trim(),
    rangePresets: normalizeTextbookRangePresets(textbook.rangePresets),
  }));
}

function normalizeTextbookEntry(entry = {}, textbook, order) {
  return {
    textbookId: textbook.textbookId,
    order,
    role: textbook.role,
    alias: textbook.alias || "",
    area: textbook.area || "",
    subSubject: textbook.subSubject || "",
    plan: normalizePlanRange(entry.plan || entry),
    actual: normalizeActualRange(entry.actual || {}),
  };
}

function ensureTextbookEntries(textbooks = [], rawEntries = []) {
  const existingMap = new Map(
    (rawEntries || [])
      .map((entry) => {
        const textbookId = String(entry?.textbookId || "").trim();
        if (!textbookId) {
          return null;
        }
        return [textbookId, entry];
      })
      .filter(Boolean),
  );

  return textbooks.map((textbook, index) =>
    normalizeTextbookEntry(
      existingMap.get(textbook.textbookId),
      textbook,
      index,
    ),
  );
}

function resolveTextbookSessionRangeIndex(sessionIndexById, sessionCount, sessionId, fallbackIndex) {
  const normalizedSessionId = String(sessionId || "").trim();
  if (!normalizedSessionId) {
    return fallbackIndex;
  }

  const directIndex = sessionIndexById.get(normalizedSessionId);
  return Number.isFinite(directIndex) ? directIndex : fallbackIndex;
}

export function applyTextbookSessionRanges(sessions = [], textbooks = []) {
  if (!Array.isArray(sessions) || sessions.length === 0) {
    return [];
  }

  const sessionIndexById = new Map(
    sessions.map((session, index) => [String(session?.id || "").trim(), index]),
  );
  const textbookById = new Map(
    textbooks.map((textbook) => [String(textbook?.textbookId || "").trim(), textbook]),
  );
  const lastSessionIndex = Math.max(0, sessions.length - 1);

  return sessions.map((session, sessionIndex) => {
    const textbookEntries = ensureTextbookEntries(
      textbooks,
      session.textbookEntries,
    ).filter((entry) => {
      const textbook = textbookById.get(String(entry?.textbookId || "").trim());
      if (!textbook) {
        return false;
      }

      const startIndex = resolveTextbookSessionRangeIndex(
        sessionIndexById,
        sessions.length,
        textbook.startSessionId,
        0,
      );
      const endIndex = resolveTextbookSessionRangeIndex(
        sessionIndexById,
        sessions.length,
        textbook.endSessionId,
        lastSessionIndex,
      );
      const firstActiveIndex = Math.min(startIndex, endIndex);
      const lastActiveIndex = Math.max(startIndex, endIndex);

      return sessionIndex >= firstActiveIndex && sessionIndex <= lastActiveIndex;
    });

    return {
      ...session,
      progressStatus: getProgressStatusFromEntries(textbookEntries),
      textbookEntries,
    };
  });
}

function getSourceDateForSession(session = {}) {
  return String(session.originalDate || session.date || "").trim();
}

function canReuseSessionForBillingPeriod(existingSession, billingId) {
  const existingBillingId = String(existingSession?.billingId || "").trim();
  const nextBillingId = String(billingId || "").trim();

  return !existingBillingId || !nextBillingId || existingBillingId === nextBillingId;
}

function isCountedScheduleState(state) {
  return !["exception", "tbd", "skipped"].includes(state);
}

function getProgressStatusFromEntries(textbookEntries = []) {
  const actualStatuses = (textbookEntries || [])
    .map((entry) => entry?.actual?.status || "pending")
    .filter(Boolean);

  if (
    actualStatuses.length === 0 ||
    actualStatuses.every((status) => status === "pending")
  ) {
    return "pending";
  }

  if (actualStatuses.every((status) => status === "done")) {
    return "done";
  }

  return "partial";
}

const SESSION_OCCUPANCY_FIELDS = ['startTime', 'endTime', 'teacherCatalogId', 'classroomCatalogId', 'teacherName', 'classroomName'];

function sessionOccupancy(session = {}) {
  return Object.fromEntries(SESSION_OCCUPANCY_FIELDS.filter(key => Object.hasOwn(session, key)).map(key => [key, session[key]]));
}

function normalizeSessionSchedules(rawPlan = {}) {
  const result = {};
  const sessions = (Array.isArray(rawPlan.sessions) ? rawPlan.sessions : []).filter(session => !isRequestMakeupSession(session));
  const dateCounts = new Map();
  for (const session of sessions) dateCounts.set(session.date, (dateCounts.get(session.date) || 0) + 1);
  for (const session of sessions) {
    if (session.date && dateCounts.get(session.date) === 1) {
      const details = sessionOccupancy(session);
      if (Object.keys(details).length) result[session.date] = details;
    }
  }
  for (const [date, details] of Object.entries(rawPlan.sessionSchedules || {})) {
    if (parseDateValue(date) && details && typeof details === 'object') result[date] = sessionOccupancy(details);
  }
  return result;
}

function normalizeExistingSession(session = {}, textbooks = []) {
  const scheduleState =
    String(session.scheduleState || session.state || "active").trim() ||
    "active";
  const textbookEntries = ensureTextbookEntries(
    textbooks,
    session.textbookEntries,
  );

  return {
    id: String(session.id || "").trim() || createPlannerId(),
    sessionKey: String(session.sessionKey || session.session_key || "").trim(),
    billingId: String(session.billingId || "").trim(),
    billingLabel: String(session.billingLabel || "").trim(),
    billingColor: String(session.billingColor || "").trim(),
    sessionNumber: Number.isFinite(Number(session.sessionNumber))
      ? Number(session.sessionNumber)
      : null,
    date: String(session.date || "").trim(),
    scheduleState,
    state: scheduleState,
    memo: String(session.memo || "").trim(),
    makeupDate: String(session.makeupDate || "").trim(),
    originalDate: String(session.originalDate || "").trim(),
    isForced: Boolean(session.isForced),
    progressStatus:
      session.progressStatus || getProgressStatusFromEntries(textbookEntries),
    publicNote: String(session.publicNote || "").trim(),
    teacherNote: String(session.teacherNote || "").trim(),
    textbookEntries,
  };
}

function buildExistingSessionMaps(rawSessions = [], textbooks = []) {
  const byId = new Map();
  const countedBySourceDate = new Map();
  const countedByBillingAndNumber = new Map();
  const rawByDate = new Map();

  (rawSessions || []).forEach((session) => {
    const normalized = normalizeExistingSession(session, textbooks);
    if (normalized.id) {
      byId.set(normalized.id, normalized);
    }

    const sourceDate = getSourceDateForSession(normalized);
    if (sourceDate && isCountedScheduleState(normalized.scheduleState)) {
      const queue = countedBySourceDate.get(sourceDate) || [];
      queue.push(normalized);
      countedBySourceDate.set(sourceDate, queue);
    }

    if (
      normalized.billingId &&
      normalized.sessionNumber &&
      isCountedScheduleState(normalized.scheduleState)
    ) {
      const billingAndNumberKey = `${normalized.billingId}:${normalized.sessionNumber}`;
      const queue = countedByBillingAndNumber.get(billingAndNumberKey) || [];
      queue.push(normalized);
      countedByBillingAndNumber.set(billingAndNumberKey, queue);
    }

    if (normalized.date) {
      const queue = rawByDate.get(normalized.date) || [];
      queue.push(normalized);
      rawByDate.set(normalized.date, queue);
    }
  });

  return {
    byId,
    countedBySourceDate,
    countedByBillingAndNumber,
    rawByDate,
  };
}

function takeSessionFromQueue(queueMap, key, options = {}) {
  const queue = queueMap.get(key);
  if (!queue || queue.length === 0) {
    return null;
  }

  const { claimedSessionIds = null, predicate = null } = options || {};

  while (queue.length > 0) {
    const match = queue.shift() || null;
    if (!match) {
      continue;
    }
    if (claimedSessionIds && match.id && claimedSessionIds.has(match.id)) {
      continue;
    }
    if (predicate && !predicate(match)) {
      continue;
    }
    if (claimedSessionIds && match.id) {
      claimedSessionIds.add(match.id);
    }
    if (queue.length === 0) {
      queueMap.delete(key);
    }
    return match;
  }

  queueMap.delete(key);
  return null;
}

function cloneTextbookEntries(textbookEntries = [], textbooks = []) {
  return ensureTextbookEntries(textbooks, textbookEntries);
}

function createSessionPayload({
  source,
  countedSessions,
  existing,
  textbooks,
}) {
  const scheduleState = source.state;
  const textbookEntries = cloneTextbookEntries(
    existing?.textbookEntries,
    textbooks,
  );
  const progressStatus = getProgressStatusFromEntries(textbookEntries);

  return {
    id: existing?.id || buildDeterministicSessionId(source, countedSessions),
    sessionKey: existing?.sessionKey || "",
    billingId: source.billingId,
    billingLabel: source.billingLabel,
    billingColor: source.billingColor,
    date: source.date,
    scheduleState,
    state: scheduleState,
    memo: source.memo || existing?.memo || "",
    makeupDate: source.makeupDate || existing?.makeupDate || "",
    originalDate: source.originalDate || existing?.originalDate || "",
    isForced: Boolean(source.isForced),
    sessionNumber: countedSessions ? countedSessions : null,
    progressStatus,
    publicNote: existing?.publicNote || "",
    teacherNote: existing?.teacherNote || "",
    textbookEntries,
  };
}

function buildHistoryEntry(calculated) {
  const totalSessions = Array.isArray(calculated?.sessions)
    ? calculated.sessions.length
    : 0;
  const completedSessions = (calculated?.sessions || []).filter(
    (session) => session.progressStatus === "done",
  ).length;
  const totalTextbooks = Array.isArray(calculated?.textbooks)
    ? calculated.textbooks.length
    : 0;

  return {
    id: createPlannerId(),
    savedAt: new Date().toISOString(),
    summary: `${totalSessions}\uD68C\uCC28 / ${completedSessions}\uD68C \uC644\uB8CC / ${totalTextbooks}\uAD8C \uAD50\uC7AC`,
  };
}

function appendHistory(history = [], calculated) {
  const normalizedHistory = Array.isArray(history)
    ? history
        .map((entry) => ({
          id: String(entry?.id || "").trim() || createPlannerId(),
          savedAt: String(entry?.savedAt || "").trim(),
          summary: String(entry?.summary || "").trim(),
        }))
        .filter((entry) => entry.savedAt || entry.summary)
    : [];

  return [...normalizedHistory, buildHistoryEntry(calculated)].slice(-10);
}

export function normalizeSchedulePlan(rawPlan, defaults = {}) {
  const selectedDays = uniqueSortedDays(
    rawPlan?.selectedDays?.length
      ? rawPlan.selectedDays
      : deriveSelectedDaysFromSchedule(defaults.schedule || ""),
  );

  const globalSessionCount = getRecommendedSessionCount(selectedDays);
  const billingPeriods = createInitialBillingPeriods(
    rawPlan,
    defaults,
    selectedDays,
    globalSessionCount,
  );
  const sessionStates = normalizeSessionStates(rawPlan?.sessionStates);
  const sessionSchedules = normalizeSessionSchedules(rawPlan || {});
  const textbooks = normalizeTextbookCatalog(rawPlan, defaults);

  const normalized = {
    version: SCHEDULE_PLAN_VERSION,
    subject: normalizeSubject(rawPlan?.subject || defaults.subject),
    className: String(rawPlan?.className || defaults.className || "").trim(),
    selectedDays,
    globalSessionCount,
    billingPeriods,
    sessionStates,
    sessionSchedules,
    textbooks,
    sessions: Array.isArray(rawPlan?.sessions) ? rawPlan.sessions : [],
    history: Array.isArray(rawPlan?.history) ? rawPlan.history : [],
    generatedAt: rawPlan?.generatedAt || null,
  };

  const calculated = calculateSchedulePlan(normalized);
  return {
    ...normalized,
    billingPeriods: calculated.billingPeriods,
    sessions: calculated.sessions,
  };
}

export function calculateSchedulePlan(planInput) {
  const safePlanInput = planInput || {};
  const selectedDays = uniqueSortedDays(safePlanInput.selectedDays);
  const selectedDaySet = new Set(selectedDays);
  const globalSessionCount = getRecommendedSessionCount(selectedDays);
  const sessionStates = normalizeSessionStates(safePlanInput.sessionStates);
  const sessionSchedules = normalizeSessionSchedules(safePlanInput);
  const billingPeriods = ensureUniqueBillingPeriodIds(
    (safePlanInput.billingPeriods || []).map((period, index) =>
      createBillingPeriod(period, index, selectedDays, globalSessionCount),
    ),
  );
  const textbooks = normalizeTextbookCatalog(safePlanInput, safePlanInput);
  const requestMakeups = (safePlanInput.sessions || []).filter(isRequestMakeupSession);
  const requestCancelDates = new Set(requestMakeups.filter(session => session.makeupRequestRole === 'cancel' || session.id.startsWith('makeup-cancel:')).map(session => session.date));
  const ordinarySessions = (safePlanInput.sessions || []).filter(session => !isRequestMakeupSession(session));
  // Adoption keeps the existing date row. Regenerating that same row from its
  // old date map or weekly pattern would append a duplicate before preservation.
  // An independently stored ordinary lesson on the date still uses its normal
  // generation path; canonical request-created makeup slots are unchanged.
  const ordinaryDateSet = new Set();
  for (const session of ordinarySessions) {
    ordinaryDateSet.add(session.date);
  }
  const adoptedCountByDate = new Map();
  for (const session of requestMakeups) {
    if (session.makeupRequestRole === "makeup" && session.makeupAdoption) {
      adoptedCountByDate.set(session.date, (adoptedCountByDate.get(session.date) || 0) + 1);
    }
  }
  const adoptedDates = new Set();
  for (const [date, count] of adoptedCountByDate.entries()) {
    if (count === 1 && !ordinaryDateSet.has(date)) {
      adoptedDates.add(date);
    }
  }
  const existingMaps = buildExistingSessionMaps(
    ordinarySessions,
    textbooks,
  );

  const overlapIds = new Set();
  const periodMeta = billingPeriods
    .map((period, index) => {
      const startDateObj = parseDateValue(period.startDate);
      const endDateObj = parseDateValue(period.endDate);
      return {
        ...period,
        index,
        startDateObj,
        endDateObj,
      };
    })
    .filter(
      (period) =>
        period.startDateObj &&
        period.endDateObj &&
        period.startDateObj <= period.endDateObj,
    );

  periodMeta.forEach((left, leftIndex) => {
    periodMeta.slice(leftIndex + 1).forEach((right) => {
      if (
        left.startDateObj <= right.endDateObj &&
        right.startDateObj <= left.endDateObj
      ) {
        overlapIds.add(left.id);
        overlapIds.add(right.id);
      }
    });
  });

  const editorEntriesByPeriod = {};
  const sessions = [];
  const claimedExistingSessionIds = new Set();
  const materializedLinkedMakeups = new Set();
  let minDate = null;
  let maxDate = null;

  periodMeta.forEach((period) => {
    const baseEntries = [];
    let cursor = new Date(period.startDateObj);
    let protection = 0;

    while (cursor <= period.endDateObj && protection < 370) {
      const dateString = toDateString(cursor);
      const override = sessionStates[dateString];
      const overrideState = override?.state || "";
      const hasBaseSession = selectedDaySet.has(cursor.getDay());

      if (
        !requestCancelDates.has(dateString) && !adoptedDates.has(dateString) && (hasBaseSession ||
        overrideState === "force_active" ||
        overrideState === "exception" ||
        overrideState === "makeup" ||
        overrideState === "tbd" ||
        overrideState === "skipped")
      ) {
        baseEntries.push({
          billingId: period.id,
          billingLabel: period.label,
          billingColor: period.color,
          date: dateString,
          dateObj: new Date(cursor),
          state:
            overrideState === "force_active" || !overrideState
              ? "active"
              : overrideState,
          rawState:
            overrideState || (hasBaseSession ? "active" : "force_active"),
          memo: override?.memo || "",
          makeupDate: override?.makeupDate || "",
          originalDate: "",
          isForced:
            overrideState === "force_active" || overrideState === "makeup",
        });

        if (overrideState === "exception" && override?.makeupDate) {
          const makeupDateObj = parseDateValue(override.makeupDate);
          const makeupDateString = makeupDateObj
            ? toDateString(makeupDateObj)
            : "";
          const linkedMakeupKey = `${dateString}:${makeupDateString}`;
          if (
            makeupDateObj &&
            !materializedLinkedMakeups.has(linkedMakeupKey)
          ) {
            materializedLinkedMakeups.add(linkedMakeupKey);
            baseEntries.push({
              billingId: period.id,
              billingLabel: period.label,
              billingColor: period.color,
              date: makeupDateString,
              dateObj: makeupDateObj,
              state: "makeup",
              rawState: "makeup",
              memo: override?.makeupMemo || "",
              makeupDate: "",
              originalDate: dateString,
              isForced: false,
            });
          }
        }
      }

      cursor = addDays(cursor, 1);
      protection += 1;
    }

    baseEntries.sort((left, right) => {
      const diff = left.dateObj - right.dateObj;
      if (diff !== 0) return diff;
      return (
        (STATE_PRIORITY[left.rawState] || 0) -
        (STATE_PRIORITY[right.rawState] || 0)
      );
    });

    let countedSessions = 0;
    const editorEntries = [];
    // Reserve existing dates before sequence fallback can claim their identity.
    // Removed dates may still be reused when an operator reschedules a lesson.
    const retainedSourceDates = new Set(
      baseEntries.map((entry) => entry.originalDate || entry.date),
    );

    baseEntries.forEach((entry) => {
      const countsTowardTotal = isCountedScheduleState(entry.state);
      if (countsTowardTotal) {
        countedSessions += 1;
      }

      const sourceDate = entry.originalDate || entry.date;
      let existing = null;

      if (countsTowardTotal && sourceDate) {
        existing = takeSessionFromQueue(existingMaps.countedBySourceDate, sourceDate, {
          claimedSessionIds: claimedExistingSessionIds,
          predicate: (session) => canReuseSessionForBillingPeriod(session, entry.billingId),
        });
      }

      if (!existing) {
        existing = takeSessionFromQueue(existingMaps.rawByDate, entry.date, {
          claimedSessionIds: claimedExistingSessionIds,
          predicate: (session) => canReuseSessionForBillingPeriod(session, entry.billingId),
        });
      }

      if (!existing && countsTowardTotal) {
        existing = takeSessionFromQueue(
          existingMaps.countedByBillingAndNumber,
          `${entry.billingId}:${countedSessions}`,
          {
            claimedSessionIds: claimedExistingSessionIds,
            predicate: (session) => !retainedSourceDates.has(getSourceDateForSession(session)),
          },
        );
      }

      const session = createSessionPayload({
        source: entry,
        countedSessions: countsTowardTotal ? countedSessions : null,
        existing,
        textbooks,
      });
      Object.assign(session, sessionSchedules[entry.date] || {});

      sessions.push(session);

      if (!entry.originalDate) {
        editorEntries.push({
          ...session,
          rawState: entry.rawState,
          hasBaseSession: selectedDaySet.has(entry.dateObj.getDay()),
        });
      }

      const currentDate = entry.dateObj;
      if (!minDate || currentDate < minDate) {
        minDate = currentDate;
      }
      if (!maxDate || currentDate > maxDate) {
        maxDate = currentDate;
      }
    });

    editorEntriesByPeriod[period.id] = editorEntries;
    period.totalSessions = countedSessions;
  });

  const dateTimeByKey = new Map();
  const getCachedDateTime = (dateKey) => {
    let value = dateTimeByKey.get(dateKey);
    if (value === undefined) {
      value = getDateTime(dateKey);
      dateTimeByKey.set(dateKey, value);
    }
    return value;
  };

  sessions.sort((left, right) => {
    const diff = getCachedDateTime(left.date) - getCachedDateTime(right.date);
    if (diff !== 0) return diff;
    return (
      (STATE_PRIORITY[left.scheduleState] || 0) -
      (STATE_PRIORITY[right.scheduleState] || 0)
    );
  });

  // Request-owned makeup slots retain their individual identity and occupancy,
  // including multiple slots on one date and dates outside billing periods.
  const rangedSessions = [...applyTextbookSessionRanges(sessions, textbooks), ...requestMakeups]
    .sort((left, right) => getCachedDateTime(left.date) - getCachedDateTime(right.date));
  if (requestMakeups.length) {
    const countedByBillingId = new Map();
    for (const session of rangedSessions) {
      if (isCountedScheduleState(session.scheduleState)) {
        countedByBillingId.set(session.billingId, (countedByBillingId.get(session.billingId) || 0) + 1);
      }
    }
    for (const period of billingPeriods) {
      period.totalSessions = countedByBillingId.get(period.id) || 0;
    }
  }
  const rangedSessionById = new Map(
    rangedSessions.map((session) => [String(session?.id || "").trim(), session]),
  );

  Object.keys(editorEntriesByPeriod).forEach((periodId) => {
    editorEntriesByPeriod[periodId] = (editorEntriesByPeriod[periodId] || []).map(
      (session) => rangedSessionById.get(String(session?.id || "").trim()) || session,
    );
  });

  const months = [];
  if (minDate && maxDate) {
    let cursor = new Date(minDate.getFullYear(), minDate.getMonth(), 1);
    const limit = new Date(maxDate.getFullYear(), maxDate.getMonth(), 1);
    while (cursor <= limit) {
      months.push({ year: cursor.getFullYear(), month: cursor.getMonth() });
      cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
    }
  }

  return {
    billingPeriods,
    selectedDays,
    globalSessionCount,
    editorEntriesByPeriod,
    textbooks,
    sessions: rangedSessions,
    months,
    overlapIds: [...overlapIds],
    hasRenderableData: rangedSessions.length > 0,
    minDate,
    maxDate,
  };
}

function resolveTextbookEntryId(entry = {}, index = 0) {
  const explicitId = String(entry?.id || "").trim();
  if (explicitId) {
    return explicitId;
  }

  const textbookId = String(
    entry?.textbookId || entry?.textbook_id || entry?.id || "",
  ).trim();
  return `${textbookId || "textbook"}-${index}`;
}

function hasPlanRangeContent(range = {}) {
  return Boolean(
    String(range.start || "").trim() ||
      String(range.end || "").trim() ||
      String(range.label || "").trim() ||
      String(range.memo || "").trim(),
  );
}

function materializeSchedulePlanForTextbookEdit(planInput, defaults = {}) {
  return normalizeSchedulePlan(planInput || {}, defaults);
}

function updateTextbookPlanEntries(planInput, defaults, updater) {
  const materialized = materializeSchedulePlanForTextbookEdit(planInput, defaults);
  const sessions = materialized.sessions.map((session, sessionIndex) => {
    const textbookEntries = ensureTextbookEntries(
      materialized.textbooks,
      session.textbookEntries,
    ).map((entry, entryIndex) =>
      updater({
        entry,
        entryIndex,
        entryId: resolveTextbookEntryId(entry, entryIndex),
        session,
        sessionIndex,
      }),
    );

    return {
      ...session,
      progressStatus: getProgressStatusFromEntries(textbookEntries),
      textbookEntries,
    };
  });

  return normalizeSchedulePlan(
    {
      ...materialized,
      sessions,
    },
    defaults,
  );
}

export function applyTextbookPlanRange(planInput, defaults = {}, options = {}) {
  const sessionId = String(options?.sessionId || "").trim();
  const entryId = String(options?.entryId || "").trim();
  const range = normalizePlanRange(
    options?.range || options?.preset || options?.plan || {},
  );

  if (!sessionId || !entryId || !hasPlanRangeContent(range)) {
    return materializeSchedulePlanForTextbookEdit(planInput, defaults);
  }

  return updateTextbookPlanEntries(planInput, defaults, ({ entry, entryId: currentEntryId, session }) => {
    if (String(session?.id || "").trim() !== sessionId || currentEntryId !== entryId) {
      return entry;
    }

    return {
      ...entry,
      plan: normalizePlanRange({
        ...(entry.plan || {}),
        ...range,
      }),
    };
  });
}

export function applyTextbookPlanRangeField(planInput, defaults = {}, options = {}) {
  const sessionId = String(options?.sessionId || "").trim();
  const entryId = String(options?.entryId || "").trim();
  const field = String(options?.field || "").trim();
  const allowedFields = new Set(["start", "end", "label", "memo"]);

  if (!sessionId || !entryId || !allowedFields.has(field)) {
    return materializeSchedulePlanForTextbookEdit(planInput, defaults);
  }

  return updateTextbookPlanEntries(planInput, defaults, ({ entry, entryId: currentEntryId, session }) => {
    if (String(session?.id || "").trim() !== sessionId || currentEntryId !== entryId) {
      return entry;
    }

    return {
      ...entry,
      plan: normalizePlanRange({
        ...(entry.plan || {}),
        [field]: String(options?.value || ""),
      }),
    };
  });
}

export function autoFillTextbookPlanRanges(planInput, defaults = {}, options = {}) {
  const startSessionId = String(options?.startSessionId || options?.sessionId || "").trim();
  const entryId = String(options?.entryId || "").trim();
  const ranges = (Array.isArray(options?.ranges) ? options.ranges : options?.presets || [])
    .map((range) => normalizePlanRange(range))
    .filter(hasPlanRangeContent);

  if (!startSessionId || !entryId || ranges.length === 0) {
    return materializeSchedulePlanForTextbookEdit(planInput, defaults);
  }

  const materialized = materializeSchedulePlanForTextbookEdit(planInput, defaults);
  const startIndex = materialized.sessions.findIndex(
    (session) => String(session?.id || "").trim() === startSessionId,
  );

  if (startIndex < 0) {
    return materialized;
  }

  let rangeIndex = 0;
  return updateTextbookPlanEntries(materialized, defaults, ({ entry, entryId: currentEntryId, sessionIndex }) => {
    if (sessionIndex < startIndex || currentEntryId !== entryId) {
      return entry;
    }

    const range = ranges[rangeIndex % ranges.length];
    rangeIndex += 1;

    return {
      ...entry,
      plan: normalizePlanRange({
        ...(entry.plan || {}),
        ...range,
      }),
    };
  });
}

export function autoFillAllTextbookPlanRanges(planInput, defaults = {}, options = {}) {
  const startSessionId = String(options?.startSessionId || options?.sessionId || "").trim();
  const rangesByEntryId =
    options?.rangesByEntryId && typeof options.rangesByEntryId === "object" ? options.rangesByEntryId : {};

  let nextPlan = materializeSchedulePlanForTextbookEdit(planInput, defaults);
  Object.entries(rangesByEntryId).forEach(([entryId, ranges]) => {
    const normalizedEntryId = String(entryId || "").trim();
    if (!normalizedEntryId || !Array.isArray(ranges) || ranges.length === 0) {
      return;
    }

    nextPlan = autoFillTextbookPlanRanges(nextPlan, defaults, {
      startSessionId,
      entryId: normalizedEntryId,
      ranges,
    });
  });

  return nextPlan;
}

export function buildSchedulePlanForSave(plan, defaults = {}) {
  const normalized = normalizeSchedulePlan(plan, defaults);
  const calculated = calculateSchedulePlan(normalized);

  const payload = {
    version: SCHEDULE_PLAN_VERSION,
    subject: normalizeSubject(defaults.subject || normalized.subject),
    className: String(defaults.className || normalized.className || "").trim(),
    selectedDays: normalized.selectedDays,
    globalSessionCount: normalized.globalSessionCount,
    billingPeriods: calculated.billingPeriods.map((period) => ({
      id: period.id,
      month: period.month,
      label: period.label,
      startDate: period.startDate,
      endDate: period.endDate,
      totalSessions: period.totalSessions,
      color: period.color,
    })),
    sessionStates: normalized.sessionStates,
    sessionSchedules: normalized.sessionSchedules,
    textbooks: calculated.textbooks.map((textbook, index) => ({
      textbookId: textbook.textbookId,
      order: index,
      role:
        textbook.role === "supplement"
          ? "supplement"
          : index === 0
            ? "main"
            : textbook.role,
      alias: textbook.alias || "",
      area: textbook.area || "",
      subSubject: textbook.subSubject || "",
      startSessionId: textbook.startSessionId || "",
      endSessionId: textbook.endSessionId || "",
      rangePresets: normalizeTextbookRangePresets(textbook.rangePresets),
    })),
    sessions: calculated.sessions.map((session) => isRequestMakeupSession(session) ? { ...session } : ({
      ...sessionOccupancy(session),
      id: session.id,
      sessionKey: session.sessionKey || session.session_key || session.id,
      billingId: session.billingId,
      billingLabel: session.billingLabel,
      billingColor: session.billingColor,
      sessionNumber: session.sessionNumber,
      date: session.date,
      scheduleState: session.scheduleState,
      state: session.scheduleState,
      memo: session.memo || "",
      makeupDate: session.makeupDate || "",
      originalDate: session.originalDate || "",
      isForced: Boolean(session.isForced),
      progressStatus:
        session.progressStatus ||
        getProgressStatusFromEntries(session.textbookEntries),
      publicNote: session.publicNote || "",
      teacherNote: session.teacherNote || "",
      textbookEntries: (Array.isArray(session.textbookEntries)
        ? session.textbookEntries
        : []
      ).map((entry) => ({
        textbookId: entry.textbookId,
        order: entry.order,
        role: entry.role,
        alias: entry.alias || "",
        area: entry.area || "",
        subSubject: entry.subSubject || "",
        plan: normalizePlanRange(entry.plan || DEFAULT_PLAN_RANGE),
        actual: normalizeActualRange(entry.actual || DEFAULT_ACTUAL_RANGE),
      })),
    })),
    history: appendHistory(normalized.history, calculated),
    generatedAt: new Date().toISOString(),
  };

  return payload;
}

export function buildLessonContentPatch(plan = {}, options = {}) {
  const textbooks = Array.isArray(plan?.textbooks) ? plan.textbooks : [];
  const sessions = Array.isArray(plan?.sessions) ? plan.sessions : [];
  const allowedSessionKeys = Array.isArray(options?.sessionKeys)
    ? new Set(options.sessionKeys.map((value) => String(value || "").trim()).filter(Boolean))
    : null;

  return {
    textbooks,
    sessions: sessions
      .map((session) => ({
        sessionKey: String(session?.sessionKey || session?.session_key || "").trim(),
        textbookEntries: Array.isArray(session?.textbookEntries) ? session.textbookEntries : [],
      }))
      .filter((session) => session.sessionKey && (!allowedSessionKeys || allowedSessionKeys.has(session.sessionKey))),
  };
}

export function getStateBadgeLabel(state) {
  switch (state) {
    case "exception":
      return "\uD734\uAC15";
    case "tbd":
      return "\uBBF8\uC815";
    case "makeup":
      return "\uBCF4\uAC15";
    default:
      return "\uC815\uC0C1 \uC218\uC5C5";
  }
}

export function getStateTone(state) {
  switch (state) {
    case "exception":
      return {
        background: "rgba(239, 68, 68, 0.12)",
        color: "#b91c1c",
      };
    case "tbd":
      return {
        background: "rgba(245, 158, 11, 0.16)",
        color: "#b45309",
      };
    case "makeup":
      return {
        background: "rgba(16, 185, 129, 0.16)",
        color: "#047857",
      };
    default:
      return {
        background: "rgba(33, 110, 78, 0.12)",
        color: "var(--accent-color)",
      };
  }
}

export function formatPlannerDateLabel(dateString) {
  return getDateLabel(dateString);
}

export function getPeriodSummary(period) {
  const startLabel = period?.startDate || "-";
  const endLabel = period?.endDate || "-";
  return `${period?.label || "\uBBF8\uC815"} \u00B7 ${startLabel} ~ ${endLabel}`;
}

export function getProgressTone(progressStatus) {
  switch (progressStatus) {
    case "done":
      return {
        background: "rgba(37, 99, 235, 0.12)",
        color: "#1d4ed8",
      };
    case "partial":
      return {
        background: "rgba(245, 158, 11, 0.16)",
        color: "#b45309",
      };
    default:
      return {
        background: "rgba(148, 163, 184, 0.16)",
        color: "#475569",
      };
  }
}

export function getProgressBadgeLabel(progressStatus) {
  switch (progressStatus) {
    case "done":
      return "\uC644\uB8CC";
    case "partial":
      return "\uC9C4\uD589 \uC911";
    default:
      return "\uC608\uC815";
  }
}
