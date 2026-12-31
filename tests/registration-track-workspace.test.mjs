import * as visitAppointment from "../src/features/tasks/registration-visit-appointment.ts";
import { REGISTRATION_SYNTHETIC_PHONES } from "../src/features/tasks/registration-track-fixtures.ts";
import { registrationDefaultTextbookIds } from "../src/features/tasks/registration-class-options.ts"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import { createElement } from "react";
import { loadNotificationComponent } from "./helpers/notification-component-loader.mjs";
import { renderToStaticMarkup } from "react-dom/server";
import {
  getRegistrationApplicationAppointmentActionPlans,
  getRegistrationApplicationProgress,
  reconcileRegistrationEnrollmentDraft,
  resolveRegistrationWorkspaceWorkflowStatus,
} from "../src/features/tasks/registration-application-model.ts";
import { createRegistrationObservationAsyncOwnership } from "../src/features/tasks/registration-workspace-route.ts";
import * as registrationSaveFlow from "../src/features/tasks/registration-save-flow.ts";
import { getRegistrationResultLinkHref } from "../src/features/tasks/registration-appointment-draft.ts";
import * as registrationTrackModel from "../src/features/tasks/registration-track-model.js";
import { getSelectableRegistrationScheduleSessions } from "../src/features/tasks/registration-workflow.js";
import { getRegistrationWorkflowViewKey, getRegistrationWorkflowTabLabel } from "../src/features/tasks/registration-workflow-status.js";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { RegistrationSelect } = loadNotificationComponent("src/features/tasks/registration-select.tsx");
const { RegistrationObservationCompletion } = loadNotificationComponent(
  "src/features/tasks/registration-observation-completion.tsx",
  new Map([
    ["./registration-observation-service", {
      completeRegistrationObservation: () => assert.fail("the parent harness cannot write observation completion"),
    }],
    ["./registration-track-service", {
      createRegistrationMutationRequestKey: () => assert.fail("the parent harness cannot prepare an unowned completion"),
    }],
  ]),
);

const listUrl = new URL(
  "../src/features/tasks/registration-case-list.tsx",
  import.meta.url,
);

async function readListSource() {
  return readFile(listUrl, "utf8");
}

async function readWorkspaceSource() {
  return readFile(
    new URL("../src/features/tasks/ops-task-workspace.tsx", import.meta.url),
    "utf8",
  );
}

async function readRegistrationApplicationSource() {
  const [actions, application, subjectTabs, inquiry] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-subject-tabs.tsx", import.meta.url), "utf8").catch(() => ""),
    readFile(new URL("../src/features/tasks/registration-application-inquiry-section.tsx", import.meta.url), "utf8"),
  ])
  return `${actions}\n${application}\n${subjectTabs}\n${inquiry}`
}

function findRegistrationJsxElements(root, tagName) {
  const matches = []
  function visit(node) {
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText() === tagName) matches.push(node)
    ts.forEachChild(node, visit)
  }
  visit(root)
  return matches
}

function registrationJsxAttribute(element, name) {
  return element.attributes.properties.find((property) => ts.isJsxAttribute(property) && property.name.getText() === name)
}

function registrationDetailHeaderSlot(source) {
  const file = ts.createSourceFile("registration-detail.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const shells = findRegistrationJsxElements(file, "RegistrationApplicationShell").filter((element) => registrationJsxAttribute(element, "mode")?.initializer?.text === "detail")
  assert.equal(shells.length, 1, "saved registration has exactly one detail application shell")
  const history = registrationJsxAttribute(shells[0], "historyAction")?.initializer
  assert.ok(history && ts.isJsxExpression(history), "saved history actions belong to the shell header slot")
  return { file, history }
}

async function readRegistrationAppointmentEditorSource() {
  return readFile(new URL("../src/features/tasks/registration-appointment-editor.tsx", import.meta.url), "utf8")
}

async function readAdmissionProgressSource() {
  return readFile(new URL("../src/features/tasks/registration-admission-progress.tsx", import.meta.url), "utf8")
}

async function loadAdmissionProgressRuntime() {
  const fileName = new URL("../src/features/tasks/registration-admission-progress.tsx", import.meta.url)
  const source = await readFile(fileName, "utf8")
  const output = ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: fileName.pathname,
  }).outputText
  const runtimeModule = { exports: {} }
  const factory = vm.runInThisContext(`(function(require, module, exports) {${output}\n})`, {
    filename: fileName.pathname,
  })
  factory(require, runtimeModule, runtimeModule.exports)
  return runtimeModule.exports
}

function createControlledPromise() {
  let resolve
  let reject
  const promise = new Promise((onResolve, onReject) => {
    resolve = onResolve
    reject = onReject
  })
  return { promise, resolve, reject }
}

function createRegistrationEditorHookHarness() {
  const slots = []
  let cursor = 0
  let pendingEffects = []
  let pendingLayoutEffects = []

  function sameDependencies(left, right) {
    return Boolean(
      left
      && right
      && left.length === right.length
      && left.every((value, index) => Object.is(value, right[index])),
    )
  }

  function useState(initialValue) {
    const index = cursor++
    if (!slots[index]) {
      slots[index] = {
        kind: "state",
        value: typeof initialValue === "function" ? initialValue() : initialValue,
      }
    }
    const slot = slots[index]
    return [
      slot.value,
      (nextValue) => {
        slot.value = typeof nextValue === "function" ? nextValue(slot.value) : nextValue
      },
    ]
  }

  function useRef(initialValue) {
    const index = cursor++
    if (!slots[index]) slots[index] = { kind: "ref", value: { current: initialValue } }
    return slots[index].value
  }

  function memoHook(factory, dependencies) {
    const index = cursor++
    const slot = slots[index]
    if (!slot || !sameDependencies(slot.dependencies, dependencies)) {
      slots[index] = { kind: "memo", value: factory(), dependencies }
    }
    return slots[index].value
  }

  function queueEffect(kind, queue, effect, dependencies) {
    const index = cursor++
    const slot = slots[index]
    if (!slot || !sameDependencies(slot.dependencies, dependencies)) {
      queue.push({ effect, index })
      slots[index] = { kind, effect, cleanup: slot?.cleanup, dependencies }
    }
  }

  function flushEffectQueue(queue) {
    for (const {effect,index} of queue) {
      slots[index].cleanup?.()
      slots[index].cleanup = effect()
    }
  }

  return {
    react: {
      useCallback: (callback, dependencies) => memoHook(() => callback, dependencies),
      useEffect: (effect, dependencies) => queueEffect("effect",pendingEffects,effect,dependencies),
      useLayoutEffect: (effect, dependencies) => queueEffect("layout",pendingLayoutEffects,effect,dependencies),
      useMemo: memoHook,
      useRef,
      useState,
    },
    render(component, props) {
      assert.equal(pendingEffects.length + pendingLayoutEffects.length, 0, "flush editor effects before rendering again")
      cursor = 0
      return component(props)
    },
    flushEffects() {
      const effects = pendingEffects
      const layouts = pendingLayoutEffects
      pendingEffects = []
      pendingLayoutEffects = []
      flushEffectQueue(layouts)
      flushEffectQueue(effects)
    },
    cleanupLayoutEffects() {
      for (const slot of slots) {
        if (slot?.kind === "layout") {
          slot.cleanup?.()
          slot.cleanup = undefined
        }
      }
    },
    revealLayoutEffects() {
      for (const slot of slots) {
        if (slot?.kind === "layout") {
          assert.equal(slot.cleanup,undefined, "hide layout effects before revealing")
          slot.cleanup = slot.effect()
        }
      }
    },
    cleanup() {
      for (const slot of slots) slot?.cleanup?.()
      pendingEffects = []
      pendingLayoutEffects = []
    },
    remount() {
      for (const slot of slots) slot?.cleanup?.()
      slots.length = 0
      cursor = 0
      pendingEffects = []
      pendingLayoutEffects = []
    },
  }
}

function findMountedRegistrationElements(node, predicate, matches = []) {
  if (Array.isArray(node)) {
    for (const child of node) findMountedRegistrationElements(child, predicate, matches)
    return matches
  }
  if (!node || typeof node !== "object" || !("props" in node)) return matches
  if (predicate(node)) matches.push(node)
  findMountedRegistrationElements(node.props.children, predicate, matches)
  return matches
}

function findMountedRegistrationElement(node, predicate, description) {
  const matches = findMountedRegistrationElements(node, predicate)
  assert.equal(matches.length, 1, `expected one ${description}, received ${matches.length}`)
  return matches[0]
}

function collectMountedRegistrationText(node, output = []) {
  if (Array.isArray(node)) {
    for (const child of node) collectMountedRegistrationText(child, output)
  } else if (typeof node === "string" || typeof node === "number") {
    output.push(String(node))
  } else if (node && typeof node === "object" && "props" in node) {
    collectMountedRegistrationText(node.props.children, output)
  }
  return output
}

const { RegistrationApplicationSubjectTabs } = loadNotificationComponent("src/features/tasks/registration-application-subject-tabs.tsx")
function mountedRegistrationWorkflowReadout(subjectNavigation) {
  const tabs = findMountedRegistrationElement(subjectNavigation,
    node => Array.isArray(node.props.tracks) && typeof node.props.onValueChange === "function", "subject tabs")
  const rendered = RegistrationApplicationSubjectTabs(tabs.props)
  const selected = findMountedRegistrationElement(rendered,
    node => node.props.role === "tab" && node.props["aria-selected"], "active subject")
  assert.equal(findMountedRegistrationElements(rendered,
    node => Object.hasOwn(node.props, "data-registration-workflow-status")).length, 1)
  const panel = findMountedRegistrationElement(selected,
    (node) => Object.hasOwn(node.props, "data-registration-workflow-status"), "read-only workflow summary")
  assert.equal(findMountedRegistrationElements(rendered, (node) =>
    node.type === RegistrationSelect || ["select", "combobox"].includes(node.type)
      || node.props.role === "combobox").length, 0, "stage cannot be edited inside subject tabs")
  assert.equal(findMountedRegistrationElements(rendered, node => node.props.role === "status").length, 1)
  const status = findMountedRegistrationElement(rendered, (node) =>
    node.props.role === "status" && node.props["aria-live"] === "polite", "live workflow label")
  assert.equal(findMountedRegistrationElements(selected, node => node === status).length, 0)
  assert.equal(status.props.className, "sr-only")
  assert.equal(collectMountedRegistrationText(status).join(""), collectMountedRegistrationText(panel).join(""))
  return collectMountedRegistrationText(status).join("")
}

async function flushMountedRegistrationWork() {
  await new Promise((resolve) => setImmediate(resolve))
}

function registrationEditorPassthrough(tag = "div") {
  return function RegistrationEditorPassthrough({ children, className }) {
    return createElement(tag, { className }, children)
  }
}

async function loadMountedRegistrationEnrollmentEditor({
  hookHarness,
  loadObservation,
  loadClassDetails,
  saveEnrollmentDetails = async () => undefined,
  setAdmissionChecklist = async () => undefined,
  cancelEnrollment = async () => undefined,
  componentName = "RegistrationEnrollmentEditor",
}) {
  const fileName = new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url)
  const source = await readFile(fileName, "utf8")
  const output = ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: fileName.pathname,
  }).outputText

  const Wrapper = registrationEditorPassthrough()
  const Label = registrationEditorPassthrough("label")
  const Badge = registrationEditorPassthrough("span")
  const Icon = () => createElement("span", { "aria-hidden": "true" })
  const Button = registrationEditorPassthrough("button")
  const Textarea = registrationEditorPassthrough("textarea")
  const RegistrationSelect = registrationEditorPassthrough("select")
  const RegistrationSaveButton = registrationEditorPassthrough("button")
  const Calendar = Wrapper
  const runtimeModule = { exports: {} }
  let requestKeySequence = 0
  const registrationService = {
    advanceRegistrationAdmissionBatch: async () => undefined,
    cancelRegistrationAdmissionBatch: async () => undefined,
    cancelRegistrationEnrollment: cancelEnrollment,
    completeRegistrationAdmissionBatch: async () => undefined,
    createRegistrationMutationRequestKey(kind, entityId) {
      requestKeySequence += 1
      return `${kind}:${entityId}:mounted-${requestKeySequence}`
    },
    loadRegistrationEnrollmentStartObservation: loadObservation,
    saveRegistrationEnrollmentDetails: saveEnrollmentDetails,
    setRegistrationAdmissionChecklistItem: setAdmissionChecklist,
    setRegistrationEnrollmentMakeedu: async () => undefined,
    startRegistrationAdmissionBatch: async () => undefined,
  }
  const localModules = new Map([
    ["lucide-react", { CalendarDays: Icon, ChevronDown: Icon, Plus: Icon, RefreshCw: Icon, Trash2: Icon }],
    ["@/components/ui/alert", { Alert: Wrapper, AlertDescription: Wrapper, AlertTitle: Wrapper }],
    ["@/components/ui/badge", { Badge }],
    ["@/components/ui/button", { Button }],
    ["@/components/ui/calendar", { Calendar }],
    ["@/components/ui/collapsible", { Collapsible: Wrapper, CollapsibleContent: Wrapper, CollapsibleTrigger: Wrapper }],
    ["@/components/ui/label", { Label }],
    ["@/components/ui/popover", { Popover: Wrapper, PopoverContent: Wrapper, PopoverTrigger: Wrapper }],
    ["@/components/ui/textarea", { Textarea }],
    ["./registration-admission-progress", { RegistrationAdmissionChecklist: Wrapper }],
    ["./registration-select", { RegistrationSelect }],
    ["./registration-class-select", { RegistrationClassSelect: (props) => RegistrationSelect({ ...props, "aria-label": props.label }) }],
    ["./registration-class-options", { registrationDefaultTextbookIds }],
    ["./use-registration-textbooks", loadNotificationComponent("src/features/tasks/use-registration-textbooks.ts", new Map([["react", hookHarness.react]]))],
    ["./registration-textbook-select", { RegistrationTextbookSelect: Wrapper }],
    ["./registration-consultation-notification.js", {
      dispatchRegistrationSubjectNotificationSources: () => assert.fail("the enrollment harness cannot send notifications"),
    }],
    ["./registration-save-button", { RegistrationSaveButton }],
    ["./ops-task-service", { loadOpsRegistrationClassDetails: loadClassDetails }],
    ["./registration-track-model.js", registrationTrackModel],
    ["./registration-workflow", { getSelectableRegistrationScheduleSessions }],
    ["./registration-application-model", { reconcileRegistrationEnrollmentDraft }],
    ["./registration-track-service", registrationService],
  ])
  const runtimeRequire = (specifier) => {
    if (specifier === "react") return hookHarness.react
    if (specifier === "react/jsx-runtime") return require(specifier)
    const local = localModules.get(specifier)
    if (local) return local
    throw new Error(`unhandled registration editor runtime import: ${specifier}`)
  }
  const factory = vm.runInThisContext(`(function(require, module, exports) {${output}\n})`, {
    filename: fileName.pathname,
  })
  factory(runtimeRequire, runtimeModule, runtimeModule.exports)
  return runtimeModule.exports[componentName]
}

async function loadActualGuardedEnrollmentService(rpc) {
  const source = await readFile(new URL("../src/features/tasks/registration-track-service.ts", import.meta.url), "utf8")
  const start = source.indexOf("// registration-track-service-factory:start")
  const end = source.indexOf("// registration-track-service-factory:end")
  assert.ok(start >= 0 && end > start)
  const output = ts.transpileModule(`${source.slice(start, end)}\nmodule.exports = { createRegistrationTrackService };`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const importedModule = { exports: {} }
  vm.runInNewContext(output, { module: importedModule, exports: importedModule.exports, setTimeout, clearTimeout, AbortController, AbortSignal })
  return importedModule.exports.createRegistrationTrackService({ rpc }, {
    probeRuntime: async () => ({ mode: "ready", version: 1 }),
    probeIntakeRuntime: async () => ({ available: true, version: 2 }),
    invalidatePublicClassesCacheAfterMutation: async () => undefined,
  })
}

async function loadMountedRegistrationApplication({
  hookHarness,
  loadManagerDetail,
  loadFeedback,
  withdrawObservation = async () => ({ changed: false }),
  enterObservation = async () => ({ changed: false }),
  setWorkflowStatus = async () => undefined,
  isOpsStatus = () => true,
  workflowStatusOptions = () => [],
  canStartObservation = () => false,
  consultationMode = "phone",
  notificationReadiness = { ready: false, eventKey: null, missingFields: [] },
  notificationCalls = [],
}) {
  const fileName = new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url)
  const source = await readFile(fileName, "utf8")
  const output = ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: fileName.pathname,
  }).outputText
  const Passthrough = registrationEditorPassthrough()
  const Button = registrationEditorPassthrough("button")
  const Badge = registrationEditorPassthrough("span")
  const RegistrationApplicationShell = function MountedRegistrationApplicationShell(props) {
    return createElement("section", { "data-mounted-registration-shell": "" }, props.children)
  }
  const RegistrationObservationEditor = function MountedRegistrationObservationEditor(props) {
    return createElement("div", {
      "data-mounted-observation-editor": props.deepLinkedAttempt?.observationId || "",
      "data-has-customer-message-callback": String(typeof props.onOpenCustomerMessage === "function"),
    })
  }
  const RegistrationObservationFeedbackPanel = function MountedRegistrationObservationFeedbackPanel() {
    return createElement("div", { "data-mounted-observation-feedback": "" })
  }
  const RegistrationAppointmentEditor = function MountedRegistrationAppointmentEditor(props) {
    return createElement("div", {
      "data-mounted-registration-appointment": props.kind,
      "data-read-only": String(props.readOnly),
    })
  }
  const RegistrationAlimtalkPreviewDialog = function MountedRegistrationAlimtalkPreviewDialog(props) {
    return createElement("div", {
      "data-mounted-customer-message-dialog": String(props.open),
    })
  }
  // Notification actions are separately exercised with their real preview/confirm
  // consumers. Distinct types here preserve parent role, identity, and placement checks.
  const RegistrationManagementNotificationActions = function MountedManagementNotificationActions() {
    return createElement("button", { "data-mounted-management-notification": "" }, "관리팀 알림 미리보기")
  }
  const RegistrationCustomerMessageCaseHistory = function MountedCustomerMessageCaseHistory() {
    return createElement("button", { "data-mounted-customer-message-history": "" }, "알림톡 이력")
  }
  const RegistrationApplicationHistoryAction = function MountedApplicationHistoryAction() {
    return createElement("button", { "aria-label": "자동 이력 보기" })
  }
  const RegistrationVisitCancellationActions = function MountedVisitCancellationActions() {
    return createElement("button", { "data-mounted-visit-cancellation": "" }, "방문 취소 안내")
  }
  const sectionStates = Object.fromEntries([
    "inquiry",
    "level_test",
    "consultation",
    "waiting",
    "observation",
    "registration",
    "admission",
    "history",
  ].map((key) => [key, { current: true, editable: false, upcoming: false, lockReason: "" }]))
  const observationActions = {
    cancelRegistrationObservation: async () => ({ changed: false }),
    correctRegistrationObservationFeedback: async () => ({ changed: false }),
    decideRegistrationObservation: async () => ({ changed: false }),
    enterRegistrationObservation: (_client, input) => enterObservation(input),
    loadRegistrationObservationFeedback: loadFeedback,
    loadRegistrationObservationManagerDetail: loadManagerDetail,
    loadRegistrationObservationSessions: async () => [],
    recordRegistrationObservationAttendance: async () => ({ changed: false }),
    saveRegistrationObservationBooking: async () => ({ changed: false }),
    submitRegistrationObservationFeedback: async () => ({ changed: false }),
    withdrawRegistrationObservation: withdrawObservation,
  }
  const localModules = new Map([
    ["@/components/ui/badge", { Badge }],
    ["@/components/ui/button", { Button }],
    ["./registration-select", { RegistrationSelect }],
    ["@/features/notifications/notification-delivery-control", { GoogleChatDeliveryControl: Passthrough }],
    ["@/lib/supabase", { supabase: {} }],
    ["./registration-application-admission-section", { RegistrationApplicationAdmissionSection: Passthrough }],
    ["./registration-alimtalk-preview-dialog", { RegistrationAlimtalkPreviewDialog }],
    ["./registration-management-notification-actions", { RegistrationManagementNotificationActions }],
    ["./registration-customer-message-case-history", { RegistrationCustomerMessageCaseHistory }],
    ["./registration-visit-cancellation-actions", { RegistrationVisitCancellationActions }],
    ["./registration-application-consultation-section", { RegistrationApplicationConsultationSection: Passthrough }],
    ["./registration-application-inquiry-section", {
      RegistrationApplicationInquirySection: Passthrough,
      RegistrationInquiryEditor: Passthrough,
    }],
    ["./registration-application-level-test-section", { RegistrationApplicationLevelTestSection: Passthrough }],
    ["./registration-application-model", {
      canManageRegistrationObservationTrack: ({ viewerRole }) => (
        viewerRole === "admin" || viewerRole === "staff"
      ),
      getRegistrationApplicationProgress,
      getRegistrationApplicationAppointmentActionPlans,
      getRegistrationApplicationCaseEditableSections: () => [],
      getRegistrationEnrollmentDirtyKey: (trackId, scope) => `enrollment:${trackId}:${scope}`,
      getRegistrationApplicationSectionStates: () => sectionStates,
      getRegistrationApplicationTrackState: ({ track }) => ({ trackId: track.id }),
      getRegistrationConsultationModeDraft: () => ({ mode: consultationMode, savedMode: consultationMode, dirty: false, phoneDisabled: false }),
      getRegistrationObservationRefreshPlan: ({ savedTaskId, savedTrackId, activeTaskId, activeTrackId }) => ({
        loadManagerDetail: savedTaskId === activeTaskId && savedTrackId === activeTrackId,
        preferredTrackId: savedTaskId === activeTaskId && savedTrackId === activeTrackId ? savedTrackId : undefined,
      }),
      resolveRegistrationApplicationFocusPanelId: ({ focusTrackId, activeTrackId, observationFocusAvailable, genericFocusPanelId }) => (
        focusTrackId && focusTrackId === activeTrackId
          ? observationFocusAvailable ? "registration-application-observation" : genericFocusPanelId
          : null
      ),
      resolveRegistrationActiveTrackId: (tracks, focusTrackId) => (
        tracks.some((track) => track.id === focusTrackId) ? focusTrackId : tracks[0]?.id || null
      ),
      resolveRegistrationWorkspaceWorkflowStatus,
      settleRegistrationConflictComparison: () => null,
      updateRegistrationApplicationDirtyKeys: (current) => current,
    }],
    ["./registration-application-placement-section", { RegistrationApplicationPlacementSection: Passthrough }],
    ["./registration-application-history-action", { RegistrationApplicationHistoryAction }],
    ["./registration-application-progress-stepper", { RegistrationApplicationProgressStepper: Passthrough }],
    ["./registration-application-shell", { RegistrationApplicationShell }],
    ["./registration-application-subject-tabs", { RegistrationApplicationSubjectTabs: Passthrough }],
    ["./registration-observation-editor", {
      RegistrationObservationEditor,
      buildRegistrationObservationWithdrawalInput: (input) => ({
        trackId: input.trackId,
        expectedWorkflowRevision: input.workflowRevision,
        exitKind: input.exitKind,
        targetWorkflowStatus: input.targetWorkflowStatus,
        decisionObservationId: null,
        expectedDecisionObservationRevision: null,
        expectedDecisionFeedbackRevision: null,
        reason: input.reason,
        requestKey: input.requestKey,
      }),
      canLoadRegistrationObservationWorkspace: ({ runtimeAvailable, observationSummaryVisible }) => (
        runtimeAvailable && observationSummaryVisible
      ),
      canUseRegistrationObservationDetail: ({ activeTrackId, detailTrackId }) => Boolean(
        activeTrackId && activeTrackId === detailTrackId
      ),
      getRegistrationObservationManagerLoadKey: ({taskId,trackId,workflowStatus,workflowRevision}) => JSON.stringify([taskId,trackId,workflowStatus,workflowRevision]),
      getRegistrationObservationUiErrorMessage: (_error, fallback) => fallback,
    }],
    ["./registration-observation-feedback-panel", {
      RegistrationObservationFeedbackPanel,
      canKeepRegistrationObservationFeedbackHistoryMounted: ({ canManageCase, observationAttemptCount }) => (
        canManageCase && observationAttemptCount > 0
      ),
      getRegistrationObservationFeedbackMountPlan: ({ managerDetail, canManageObservation, canManageCase }) => {
        if (!canManageObservation || !managerDetail) return null
        if (managerDetail.currentObservation) {
          return { observationId: managerDetail.currentObservation.observationId, historyOnly: false }
        }
        if (canManageCase && managerDetail.latestDecisionObservation) {
          return { observationId: managerDetail.latestDecisionObservation.observationId, historyOnly: true }
        }
        return null
      },
      getRegistrationObservationFeedbackRefreshPlan: ({ requestedOwnershipKey, currentOwnershipKey }) => ({
        mutatePanelState: requestedOwnershipKey === currentOwnershipKey,
      }),
      loadRegistrationObservationFeedbackForOwnedPanel: ({ requestedOwnershipKey, currentOwnershipKey, load }) => (
        requestedOwnershipKey === currentOwnershipKey ? load() : Promise.resolve(null)
      ),
      shouldMountRegistrationObservationFeedbackOnly: ({ historyOnly, workflowActionable }) => (
        historyOnly && !workflowActionable
      ),
    }],
    ["./registration-application-track-actions", {
      REGISTRATION_DIRECTOR_VISIBLE_STATUSES: new Set(),
      REGISTRATION_TRACK_STATUS_LABELS: new Proxy({}, { get: () => "등록" }),
      RegistrationConsultationOutcomeEditor: Passthrough,
      RegistrationEnrollmentTrackEditor: Passthrough,
      RegistrationMigrationConflictNotice: Passthrough,
      RegistrationMigrationReviewEditor: Passthrough,
      RegistrationTrackDirectorSection: Passthrough,
      RegistrationWaitingDetailsEditor: Passthrough,
      canStartRegistrationObservation: canStartObservation,
      getRegistrationIdentityEditLock: () => false,
    }],
    ["./registration-appointment-editor", { RegistrationAppointmentEditor, RegistrationAppointmentFields: Passthrough }],
    ["./registration-visit-appointment", visitAppointment],
    ["./registration-observation-completion", { RegistrationObservationCompletion }],
    ["./registration-save-flow", registrationSaveFlow],
    ["./registration-appointment-draft", { getRegistrationResultLinkHref }],
    ["./registration-save-button", { RegistrationSaveButton: Button }],
    ["./registration-enrollment-editor", {
      clearRegistrationEnrollmentDrafts: () => undefined,
      RegistrationAdmissionPanel: Passthrough,
    }],
    ["./registration-observation-model", {
      getRegistrationObservationFeedbackErrorState: () => ({ message: "load failed", reloadRequired: true }),
    }],
    ["./registration-observation-service", {
      ...observationActions,
      withdrawRegistrationObservation: (_client, input) => withdrawObservation(input),
    }],
    ["../../lib/academic-subject-registry.ts", { ACADEMIC_SUBJECT_VALUES: ["영어", "수학", "과학"] }],
    ["./registration-track-model.js", {
      canManageRegistrationCase: (viewerRole) => viewerRole === "admin" || viewerRole === "staff",
      getRegistrationActionPermissions: () => ({ canManage: false, canCompleteConsultation: false, readOnly: true }),
      getRegistrationActiveConsultation: registrationTrackModel.getRegistrationActiveConsultation,
      shouldRenderRegistrationConsultationOutcome: registrationTrackModel.shouldRenderRegistrationConsultationOutcome,
      getRegistrationAdmissionApplicationState: () => ({
        targetTrackIds: [],
        canSend: false,
        syncNeeded: false,
      }),
      getRegistrationCurrentClassWaitClassId: () => null,
    }],
    ["./registration-track-service", {
      ensureRegistrationWorkflowNotificationSourceIds: async (...args) => { notificationCalls.push({ kind: "ensure", args }); return [] },
      saveRegistrationCaseInquiry: async () => undefined,
      saveRegistrationPhoneConsultation: async () => undefined,
      setRegistrationWorkflowStatus: setWorkflowStatus,
      isOpsRegistrationWorkflowStatus: isOpsStatus,
    }],
    ["./registration-workspace-route", { createRegistrationObservationAsyncOwnership }],
    ["./registration-consultation-notification.js", {
      dispatchRegistrationSubjectNotificationSources: async (...args) => { notificationCalls.push({ kind: "dispatch", args }); return { failedSourceEventIds: [], googleChatEventIds: [] } },
      getRegistrationManagementNotificationReadiness: () => notificationReadiness,
      isRegistrationManagementNotificationWorkflowStatus: () => false,
      sendRegistrationVisitNotificationTarget: async () => ({ ok: true }),
    }],
    ["./registration-workflow-status.js", {
      REGISTRATION_WORKFLOW_STATUS_LABELS: new Proxy({}, { get: () => "등록 신청" }),
      getRegistrationWorkflowViewKey,
      getRegistrationWorkflowTabLabel,
      getRegistrationWorkflowStatusOptions: workflowStatusOptions,
      getRegistrationInlineWorkflowStatusOptions: (input) => {
        const options = workflowStatusOptions(input)
        return options.some(({ value }) => value === input.currentStatus)
          ? options
          : [{ value: input.currentStatus, label: getRegistrationWorkflowTabLabel(input.currentStatus) }, ...options]
      },
      isRegistrationObservationWorkflowStatus: (status) => String(status).startsWith("observation_"),
    }],
    ["@/lib/utils", { cn: (...parts) => parts.filter(Boolean).join(" ") }],
    ["@/components/ui/control-styles", { selectionToggleClassName: (selected) => (selected ? "selected" : "idle") }],
  ])
  const runtimeModule = { exports: {} }
  const runtimeRequire = (specifier) => {
    if (specifier === "react") return { ...hookHarness.react, Children: require("react").Children }
    if (specifier === "react/jsx-runtime") return require(specifier)
    const local = localModules.get(specifier)
    if (local) return local
    throw new Error(`unhandled registration application runtime import: ${specifier}`)
  }
  const factory = vm.runInThisContext(`(function(require, module, exports) {${output}\n})`, {
    filename: fileName.pathname,
  })
  factory(runtimeRequire, runtimeModule, runtimeModule.exports)
  return {
    RegistrationApplication: runtimeModule.exports.RegistrationApplication,
    RegistrationApplicationShell,
    RegistrationAlimtalkPreviewDialog,
    RegistrationManagementNotificationActions,
    RegistrationCustomerMessageCaseHistory,
    RegistrationApplicationHistoryAction,
    RegistrationVisitCancellationActions,
    RegistrationAppointmentEditor,
    Button,
    RegistrationObservationEditor,
    RegistrationObservationFeedbackPanel,
    RegistrationObservationCompletion,
  }
}

const MOUNTED_REGISTRATION_TRACK_ID = "76000000-0000-4000-8000-000000000001"
const MOUNTED_REGISTRATION_TASK_ID = "76000000-0000-4000-8000-000000000002"
const MOUNTED_REGISTRATION_CLASS_ID = "76000000-0000-4000-8000-000000000003"
const MOUNTED_REGISTRATION_OBSERVATION_ID = "76000000-0000-4000-8000-000000000004"
const MOUNTED_REGISTRATION_OBSERVATION_LESSON_ID = "76000000-0000-4000-8000-000000000005"
const MOUNTED_REGISTRATION_FUTURE_LESSON_ID = "76000000-0000-4000-8000-000000000006"
const MOUNTED_REGISTRATION_FUTURE_SESSION_KEY = "normalized:2026-08-24:2"

const mountedRegistrationObservation = Object.freeze({
  observationId: MOUNTED_REGISTRATION_OBSERVATION_ID,
  taskId: MOUNTED_REGISTRATION_TASK_ID,
  trackId: MOUNTED_REGISTRATION_TRACK_ID,
  appointmentId: "76000000-0000-4000-8000-000000000007",
  studentName: "합성인물06",
  studentGrade: "중2",
  subject: "영어",
  classId: MOUNTED_REGISTRATION_CLASS_ID,
  className: "중2 영어 A반",
  sessionDate: "2026-08-17",
  startsAt: "2026-08-17T10:00:00.000Z",
  endsAt: "2026-08-17T11:30:00.000Z",
  classroomName: "101호",
  teacherName: "합성인물10",
  status: "completed",
  attendance: "attended",
  suitabilityResult: "fit",
  feedbackReason: "수업 참여가 안정적입니다.",
  proxySubmitted: false,
  feedbackSubmittedByName: "합성인물10",
  feedbackSubmittedAt: "2026-08-17T12:00:00.000Z",
  revision: 3,
  feedbackRevision: 2,
  appointmentNotificationRevision: 1,
  trackWorkflowRevision: 4,
  decisionKind: "enrollment",
  sessionAuthority: "normalized",
  sessionKey: "normalized:2026-08-17:1",
  classLessonSessionId: MOUNTED_REGISTRATION_OBSERVATION_LESSON_ID,
  legacySessionKey: null,
  sourceRevision: Object.freeze({
    authority: "normalized",
    sessionId: MOUNTED_REGISTRATION_OBSERVATION_LESSON_ID,
    revision: 7,
  }),
})

function mountedRegistrationEditorProps(overrides = {}) {
  return {
    taskId: MOUNTED_REGISTRATION_TASK_ID,
    viewerId: "76000000-0000-4000-8000-000000000008",
    track: {
      id: MOUNTED_REGISTRATION_TRACK_ID,
      taskId: MOUNTED_REGISTRATION_TASK_ID,
      subject: "영어",
      status: "enrollment_decided",
      workflowStatus: "consultation_completed",
      workflowRevision: 1,
      stageEnteredAt: "2026-08-18T00:00:00.000Z",
      observationFeedbackRevision: 2,
      enrollmentDetailRows: [],
    },
    enrollments: [],
    admissionBatches: [],
    classes: [{
      id: MOUNTED_REGISTRATION_CLASS_ID,
      label: "중2 영어 A반",
      subject: "영어",
      textbookIds: [],
    }],
    textbooks: [],
    permissions: { canManage: true },
    onReload: async () => undefined,
    onWarning: () => undefined,
    ...overrides,
  }
}

function mountedRegistrationClassDetails() {
  return {
    [MOUNTED_REGISTRATION_CLASS_ID]: {
      id: MOUNTED_REGISTRATION_CLASS_ID,
      textbookIds: [],
      schedulePlan: {
        sessions: [{
          id: MOUNTED_REGISTRATION_FUTURE_LESSON_ID,
          sessionKey: MOUNTED_REGISTRATION_FUTURE_SESSION_KEY,
          date: "2026-08-24",
          sessionNumber: 2,
          scheduleState: "active",
        }],
      },
    },
  }
}

function sourceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);

  assert.notEqual(start, -1, `missing ${startMarker}`);
  assert.ok(end > start, `missing ${endMarker}`);
  return source.slice(start + startMarker.length, end);
}

test("registration application shell separates waiting and registration in fixed process order", async () => {
  const shell = await readFile(new URL("../src/features/tasks/registration-application-shell.tsx", import.meta.url), "utf8")
  const inquiry = await readFile(new URL("../src/features/tasks/registration-application-inquiry-section.tsx", import.meta.url), "utf8")

  const sectionOrder = shell.match(/const APPLICATION_UI_SECTION_ORDER = \[([\s\S]*?)\] as const/)
  assert.ok(sectionOrder)
  const keys = Array.from(sectionOrder[1].matchAll(/"([a-zA-Z_]+)"/g), ([, key]) => key === "levelTest" ? "level_test" : key)
  assert.deepEqual(keys, ["inquiry", "level_test", "level_test_result", "consultation", "visit_booking", "consultation_result", "waiting", "waiting_current", "observation", "observation_result", "registration", "admission"])
  assert.match(shell, /const SECTION_TITLES: Record<[\s\S]*?\.\.\.Object\.fromEntries\(getRegistrationApplicationProgress\("inquiry"\)/)
  assert.match(shell, /aria-disabled/)
  assert.match(shell, /editable/)
  assert.match(shell, /isRegistrationApplicationSectionContentDisabled/)
  assert.match(shell, /CREATE_UI_SECTION_ORDER = \["inquiry"\]/)
  assert.match(shell, /props\.mode === "create"[\s\S]*?CREATE_UI_SECTION_ORDER[\s\S]*?APPLICATION_UI_SECTION_ORDER/)
  assert.match(shell, /<fieldset[\s\S]*disabled=\{contentDisabled\}/)
  assert.match(shell, /closeAction: ReactNode/)
  assert.match(shell, /\{props\.closeAction\}/)
  assert.doesNotMatch(shell, /자동 이력/)
  assert.doesNotMatch(shell, /\{props\.history\}/)
  assert.match(inquiry, /export type RegistrationInquiryDraft/)
  assert.match(inquiry, /subjects: RegistrationSubject\[\]/)
  assert.match(inquiry, /\{subjectSyncContent\}[\s\S]*\{commonInfoContent\}/)
  assert.match(inquiry, /exceptionContent/)
  assert.doesNotMatch(shell, /이전|다음|stage tabs|StageTabs/)
})

test("registration progress supports consultation to waiting to registration and direct registration", async () => {
  const model = await readFile(new URL("../src/features/tasks/registration-application-model.ts", import.meta.url), "utf8")
  assert.match(model, /"consultation",\s*"waiting",\s*"observation",\s*"registration",\s*"admission"/)
  assert.match(model, /waitingKind[\s\S]*?"skipped"/)
  assert.match(model, /workflowStatus\?\.startsWith\("observation_"\)[\s\S]*?"observation"/)
  assert.match(model, /consultation: getRegistrationWorkflowTabLabel\(effective === "consultation_completed"/)
  assert.match(model, /observation: getRegistrationWorkflowTabLabel\("observation_requested"\)/)
  assert.match(model, /waiting: getRegistrationWorkflowTabLabel\(effective === "waiting_current_class"/)
  assert.match(model, /registration: getRegistrationWorkflowTabLabel\(effective === "not_registered"/)
})

test("registration start schedule calendar keeps past lessons available for delayed enrollment notice", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")
  assert.match(source, /<Calendar/)
  assert.doesNotMatch(source, /afterDateKey: registrationDecisionDateKey/)
  assert.match(source, /수업 시작일 선택/)
  assert.doesNotMatch(source, /<select[\s\S]{0,500}수업일·회차 선택/)
})

test("waiting and registration summaries omit unexplained duplicate fields", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8")
  assert.doesNotMatch(source, /valueField\("입학 처리 시작 행동"/)
  assert.doesNotMatch(source, /valueField\("문의 요청 사항"/)
  assert.match(source, /placementMode === "waiting"/)
  assert.match(source, /placementMode === "registration"/)
})

test("saved registration announces fact-backed status and progress only navigates its sections", async () => {
  const detail = await readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8")
  const stepper = await readFile(new URL("../src/features/tasks/registration-application-progress-stepper.tsx", import.meta.url), "utf8")
  const tabs = await readFile(new URL("../src/features/tasks/registration-application-subject-tabs.tsx", import.meta.url), "utf8")
  const status = sourceBetween(tabs, 'data-registration-workflow-status=""', "</span>")
  assert.equal((tabs.match(/data-registration-workflow-status=/g) || []).length, 1)
  assert.doesNotMatch(detail, /data-registration-workflow-status=/)
  assert.match(detail, /statusLabel: track\.id === activeTrackId \? statusLabel : getRegistrationWorkflowTabLabel/)
  assert.match(status, />\{track\.statusLabel\}/)
  assert.doesNotMatch(status, /role="status"|aria-live/)
  assert.match(tabs, /\{tabList\}\s*<span role="status" aria-live="polite"[^>]*className="sr-only">\{selectedTrack\?\.statusLabel\}/)
  assert.doesNotMatch(status, /<RegistrationSelect|<select\b|onValueChange/)
  assert.doesNotMatch(detail, /changeObservationWorkflowStatus|registrationObservationActions\.(?:withdraw|enter)RegistrationObservation/)
  assert.match(detail, /expandRegistrationSaveFlow\(getRegistrationApplicationProgress\([\s\S]*?activeWorkflowStatus/)
  for (const fact of ["savedLevelBooking", "currentConsultation", "savedEnrollment", "decidedObservation"]) {
    assert.match(sourceBetween(detail, "const progressSteps =", "const currentStep ="), new RegExp(fact))
  }
  assert.match(detail, /<RegistrationApplicationProgressStepper[\s\S]*?subjectLabel=\{activeTrack\?\.subject\}[\s\S]*?steps=\{progressSteps\}/)
  assert.match(stepper, /aria-controls=\{enabled \? `registration-application-\$\{step\.key\}`/)
  assert.match(stepper, /onClick=\{enabled \? \(\) => moveToSection\(step\.key\)/)
  assert.match(stepper, /target\?\.scrollIntoView/)
  assert.doesNotMatch(stepper, /WorkflowStatus|dispatch|requestKey|\.rpc\(/)
})

test("new registration owns only the inquiry subject picker before subject journeys begin", async () => {
  const [create, detail, initialPlan] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-application-create.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-initial-plan-control.tsx", import.meta.url), "utf8"),
  ])
  assert.doesNotMatch(create, /<RegistrationInitialRouteFields/)
  assert.doesNotMatch(initialPlan, /과목별 다음 업무|다음 업무/)
  assert.match(initialPlan, /ProcessSubjectPicker/)
  assert.match(create, /RegistrationSubjectPicker/)
  assert.doesNotMatch(create, /RegistrationInitialLevelTestFields|RegistrationInitialConsultationFields/)
  assert.equal((detail.match(/<RegistrationApplicationSubjectTabs/g) || []).length, 1)
})

test("new registration saves inquiry basics only and starts every subject at registration inquiry", async () => {
  const [shell, create, workspace] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-application-shell.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-create.tsx", import.meta.url), "utf8"),
    readWorkspaceSource(),
  ])

  assert.match(shell, /CREATE_UI_SECTION_ORDER = \["inquiry"\]/)
  assert.doesNotMatch(create, /RegistrationInitialLevelTestFields|RegistrationInitialConsultationFields/)
  assert.doesNotMatch(create, /levelTest=|consultation=/)
  assert.match(workspace, /const normalizedFactOnlyWorkflow = normalizeRegistrationInitialWorkflow\([\s\S]*?createRegistrationInitialWorkflowDraft\(subjects\)/)
  assert.match(workspace, /const response = await createRegistrationCase\(\{/)
  assert.doesNotMatch(workspace, /createRegistrationCaseWithInitialWorkflow|persistenceMode: registrationPersistence\.mode/)
})

test("registration selects use the shared dashboard select and disabled gray treatment", async () => {
  const [select, initialPlan, shell, workspace, fieldStates] = await Promise.all([
    readFile(new URL("../src/components/ui/select.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-initial-plan-control.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-shell.tsx", import.meta.url), "utf8"),
    readWorkspaceSource(),
    readFile(new URL("../src/components/ui/control-styles.ts", import.meta.url), "utf8"),
  ])
  assert.match(select, /fieldStateClassName/)
  assert.match(fieldStates, /disabled:bg-muted/)
  assert.match(fieldStates, /disabled:opacity-100/)
  assert.match(initialPlan, /SelectTrigger/)
  assert.doesNotMatch(initialPlan, /<select/)
  assert.match(shell, /\[&_select:disabled\]:bg-muted/)
  assert.doesNotMatch(workspace, /adminProfileIds/)
  assert.match(workspace, /profileOptions/)
  assert.match(workspace, /profile\.role[\s\S]*?=== "admin"/)
})

test("top progress and actionable editors replace duplicate read-only detail fields", async () => {
  const [shell, detail, initialPlan] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-application-shell.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-initial-plan-control.tsx", import.meta.url), "utf8"),
  ])

  assert.doesNotMatch(shell, />진행 중</)
  assert.doesNotMatch(detail, /valueField\(/)
  assert.doesNotMatch(initialPlan, /ReadonlyInitialField label="진행상태"/)
  assert.doesNotMatch(detail, /RegistrationTrackSectionValues/)
  assert.doesNotMatch(detail, /RegistrationTrackStageEditor/)
  assert.match(detail, /RegistrationWaitingDetailsEditor/)
  assert.equal((detail.match(/<RegistrationAppointmentEditor/g) || []).length, 3)
  assert.match(detail, /levelTest=\{\([\s\S]*?<RegistrationAppointmentEditor[\s\S]*?levelTestPart="booking"/)
  assert.match(detail, /levelTestResult=\{\([\s\S]*?<RegistrationAppointmentEditor[\s\S]*?levelTestPart="result"/)
  assert.match(detail, /visitBooking=\{[\s\S]*?<RegistrationAppointmentEditor[\s\S]*?kind="visit_consultation"/)
  assert.match(detail, /RegistrationEnrollmentTrackEditor/)
  assert.doesNotMatch(initialPlan, /시험 시작·완료 상태|ReadonlyInitialField/)
  assert.doesNotMatch(initialPlan, /결과 링크|전화상담 대기 기준일시|상담 결과/)
})

test("saved detail exposes automatic history from a header clock popover only", async () => {
  const [shell, detail, create, action, timeline] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-application-shell.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-create.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-history-action.tsx", import.meta.url), "utf8").catch(() => ""),
    readFile(new URL("../src/features/tasks/registration-history-timeline.tsx", import.meta.url), "utf8"),
  ])

  assert.match(shell, /historyAction\?: ReactNode/)
  assert.match(shell, /\{props\.historyAction\}\s*\{props\.closeAction\}/)
  assert.doesNotMatch(shell, /history: ReactNode|history: "history"|history: "자동 이력"/)
  assert.match(action, /Clock3/)
  assert.match(action, /aria-label="자동 이력 보기"/)
  assert.match(action, /<Popover open=\{open\} onOpenChange=\{setOpen\}>/)
  assert.match(action, /<PopoverTrigger asChild>/)
  assert.match(action, /<PopoverContent/)
  assert.match(action, /useRef<HTMLButtonElement>\(null\)/)
  assert.match(action, /useRef\(false\)/)
  assert.match(action, /ref=\{historyTriggerRef\}/)
  assert.match(action, /onEscapeKeyDown=\{\(\) => \{[\s\S]*restoreHistoryTriggerFocusRef\.current = true/)
  assert.match(action, /onCloseAutoFocus=\{\(event\) => \{/)
  assert.match(action, /if \(!restoreHistoryTriggerFocusRef\.current\) return/)
  assert.match(
    action,
    /event\.preventDefault\(\)[\s\S]*historyTriggerRef\.current\?\.focus\(\{ preventScroll: true \}\)/,
  )
  assert.match(action, /<RegistrationHistoryTimeline[\s\S]*?embedded/)
  assert.doesNotMatch(action, /<Sheet|<Dialog/)
  assert.match(detail, /const genericDetail = useMemo<OpsRegistrationCaseDetail>/)
  const { file, history } = registrationDetailHeaderSlot(detail)
  const automaticHistory = findRegistrationJsxElements(history, "RegistrationApplicationHistoryAction")
  assert.equal(automaticHistory.length, 1, "the clock popover remains in the header even when another history action shares its slot")
  assert.equal(findRegistrationJsxElements(file, "RegistrationApplicationHistoryAction").length, 1, "automatic history is not duplicated in the detail body")
  assert.equal(registrationJsxAttribute(automaticHistory[0], "detail")?.initializer?.getText(), "{genericDetail}")
  assert.equal(registrationJsxAttribute(automaticHistory[0], "profiles")?.initializer?.getText(), "{profiles}")
  assert.equal(findRegistrationJsxElements(history, "RegistrationCustomerMessageCaseHistory").length, 1, "customer delivery history shares the header instead of adding a detail section")
  assert.match(history.getText(), /canManageCase && customerMessageClient \? <RegistrationCustomerMessageCaseHistory/)
  assert.equal(findRegistrationJsxElements(history, "RegistrationVisitCancellationActions").length, 0, "explicit cancellation stays separate from history")
  assert.doesNotMatch(detail, /history=\{|<RegistrationHistoryTimeline/)
  assert.doesNotMatch(create, /historyAction=|history=\{/)
  assert.match(timeline, /embedded\?: boolean/)
  assert.match(timeline, /embedded\s*\?[^:]+:[^}]+/)
  assert.doesNotMatch(timeline, /subjectFilter|stageFilter|과목 전체|단계 전체|<select/)
  assert.match(timeline, /누가 · 언제 · 무엇을 · 어떻게/)
})

test("create and detail share the approved subject-first inquiry controls", async () => {
  const fields = await readFile(new URL("../src/features/tasks/registration-application-inquiry-fields.tsx", import.meta.url), "utf8")
  const picker = await readFile(new URL("../src/features/tasks/registration-subject-picker.tsx", import.meta.url), "utf8")
  const create = await readFile(new URL("../src/features/tasks/registration-application-create.tsx", import.meta.url), "utf8")
  const inquiry = await readFile(new URL("../src/features/tasks/registration-application-inquiry-section.tsx", import.meta.url), "utf8")
  assert.match(create, /<RegistrationInquiryCommonFields/)
  assert.match(inquiry, /<RegistrationInquiryCommonFields/)
  assert.match(create, /<RegistrationSubjectPicker/)
  assert.match(inquiry, /<RegistrationSubjectPicker/)
  assert.match(fields, /학생명[\s\S]*학년[\s\S]*학교[\s\S]*학부모 전화[\s\S]*학생 전화[\s\S]*문의일시[\s\S]*요청 사항/)
  assert.match(picker, /const locked = Boolean\(props\.disabledSubjects\?\.has\(subject\)\)/)
  assert.match(picker, /variant=\{selected && locked \? "secondary" : selected \? "default" : "outline"\}/)
  assert.match(picker, /aria-pressed=\{selected\}/)
  assert.match(picker, /<Check/)
  assert.match(picker, /options: readonly RegistrationSubject\[\]/)
  assert.match(picker, /grade: string/)
  assert.match(picker, /disabledReasonBySubject/)
  assert.match(picker, /grid-cols-3/)
  assert.doesNotMatch(picker, /disabled:opacity-/)
  assert.doesNotMatch(picker, /\["영어", "수학"\]/)
  assert.match(create, /options=\{ACADEMIC_SUBJECT_VALUES\}/)
  assert.match(inquiry, /options=\{ACADEMIC_SUBJECT_VALUES\}/)
  assert.doesNotMatch(create, /getRegistrationSubjectPickerAvailability|reconcileRegistrationSubjectsForGrade/)
  assert.doesNotMatch(inquiry, /getRegistrationSubjectPickerAvailability|disabledSubjects=/)
  assert.match(fields, /data-common-field="school-name"/)
  assert.match(fields, /<RegistrationInquiryDateTimePicker[\s\S]*?onChange=\{\(value\) => onChange\("inquiryAt", value\)\}/)
  assert.match(fields, /<DateTimePickerControl[\s\S]*?ariaLabel="문의일시"[\s\S]*?onChange=\{onChange\}/)
  assert.doesNotMatch(fields, /type="datetime-local"/)
  assert.doesNotMatch(fields, /getRegistrationSchoolLevelFromGrade|schoolCatalogStatus|schoolChoices/)
  assert.match(inquiry, /sortAcademicSubjects/)
})

test("inquiry fact inputs stay editable without catalog, grade, identity, or completion gates", async () => {
  const [fields, create, inquiry] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-application-inquiry-fields.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-create.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-inquiry-section.tsx", import.meta.url), "utf8"),
  ])
  const createGradeChange = sourceBetween(
    create,
    'if (field === "schoolGrade") {',
    'if (field === "parentPhone" || field === "studentPhone")',
  )
  const submit = sourceBetween(inquiry, "async function submit()", "async function retryConflictRefresh")

  assert.match(fields, /data-common-field="school-name"[\s\S]*?value=\{values\.schoolName\}/)
  assert.match(fields, /data-common-field="inquiry-at"[\s\S]*?<RegistrationInquiryDateTimePicker\s+value=\{values\.inquiryAt\}[\s\S]*?disabled=\{disabled \|\| disabledFields\.inquiryAt\}/)
  assert.match(fields, /<DateTimePickerControl[\s\S]*?ariaLabel="문의일시"[\s\S]*?value=\{toRegistrationInquiryDateTimeLocal\(value\)\}/)
  assert.doesNotMatch(fields, /\brequired\b|aria-invalid|isValidRegistrationMobilePhone/)
  assert.doesNotMatch(fields, /schoolCatalog|getRegistrationSchool|RegistrationSchoolChoice/)
  assert.match(createGradeChange, /onRegistrationFieldChange\("schoolGrade", value\)/)
  assert.doesNotMatch(createGradeChange, /schoolName|reconcileRegistrationSubjectsForGrade|getRegistrationSchoolChoices/)
  assert.doesNotMatch(inquiry, /identityLocked|학생 연결 보정 필요/)
  assert.doesNotMatch(submit, /if \(!valid\)|필수 문의 정보|focusFirstInvalid|isValidRegistrationMobilePhone/)
  assert.match(submit, /const payloadDraft = \{[\s\S]*?inquiryAt: preserveUnchangedSeoulDateTime\(attemptedDraft\.inquiryAt, registration\.inquiryAt\)/)
  assert.match(submit, /const outcome = await onSave\(payloadDraft, requestKey\)/)
})

test("saved subject tabs and workflow status stay in a single inner scroll lane while root-subject controls stay dense", async () => {
  const [tabs, initialPlan, actions, application] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-application-subject-tabs.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-initial-plan-control.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
  ])
  assert.doesNotMatch(tabs, /overflow-x-auto/)
  assert.match(tabs, /inline-flex shrink-0 flex-nowrap/)
  assert.match(application, /data-registration-subject-toolbar="" className="[^"]*flex-nowrap[^"]*overflow-x-auto[^"]*overscroll-x-contain/)
  assert.doesNotMatch(application, /data-registration-workflow-status=/)
  assert.match(tabs, /selected \? \([\s\S]*?data-registration-workflow-status=""[^>]*whitespace-nowrap/)
  assert.match(tabs, /hidden [^"]*sm:inline/)
  assert.match(tabs, /aria-label=\{`\$\{track\.subject\} \$\{track\.statusLabel\}`\}/)
  assert.match(tabs, /border-primary/)
  assert.match(initialPlan, /sortAcademicSubjects/)
  assert.match(initialPlan, /grid-cols-1[^"]*sm:grid-cols-3/)
  assert.match(initialPlan, /md:grid-cols-3/)
  assert.doesNotMatch(initialPlan, /const SUBJECT_ORDER: RegistrationSubject\[\] = \["영어", "수학"\]/)
  assert.doesNotMatch(actions, /const SUBJECTS: RegistrationSubject\[\] = \["영어", "수학"\]/)
  assert.match(application, /ACADEMIC_SUBJECT_VALUES\.indexOf\(left\.subject\)/)
  assert.match(application, /ACADEMIC_SUBJECT_VALUES\.indexOf\(right\.subject\)/)
})

test("science director UI consumes only the configured capability profile and every teacher remains read-only", async () => {
  const [actions, application, model, workspace] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-track-model.js", import.meta.url), "utf8"),
    readWorkspaceSource(),
  ])
  assert.match(actions, /defaultDirectorProfileId/)
  assert.match(actions, /profile\.id === configuredProfileId/)
  assert.match(actions, /teacher\.subjects\?\.includes\("과학팀"\)/)
  assert.doesNotMatch(actions, /subject === "과학" \|\| subject === "과학팀"/)
  assert.match(workspace, /teacher\.subjects\?\.includes\("과학팀"\)/)
  assert.doesNotMatch(workspace, /subject === "과학" \|\| subject === "과학팀"/)
  assert.match(actions, /subjectCapabilities\.find\(\(item\) => item\.subject === "과학"/)
  assert.match(application, /subjectCapabilities=\{subjectCapabilities\}/)
  assert.doesNotMatch(model, /input\.viewerRole === "teacher"/)
  assert.match(model, /canManageRegistrationCase\(input\.viewerRole\)/)
  assert.match(model, /readOnly: !canManage/)

  const migrationReview = actions.slice(actions.indexOf("export function RegistrationMigrationReviewEditor"))
  assert.match(migrationReview, /aria-label=\{`\$\{track\.subject\} 대기 종류`\}[\s\S]*?disabled=\{Boolean\(conflictState\) \|\| reviewRefreshPending \|\| !permissions\.canManage \|\| saving\}/)
  assert.match(migrationReview, /<SubjectClassSelect[\s\S]*?disabled=\{Boolean\(conflictState\) \|\| reviewRefreshPending \|\| !permissions\.canManage \|\| saving\}/)
  assert.ok((migrationReview.match(/if \(!permissions\.canManage\) return/g) || []).length >= 2)
})

test("consultation outcomes do not load a separate class catalog", async () => {
  const application = await readFile(
    new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url),
    "utf8",
  )
  assert.doesNotMatch(application, /loadAssignedScienceConsultationClassOptions/)
  assert.doesNotMatch(application, /scienceConsultationClassOptions/)
  assert.doesNotMatch(application, /loadOpsTaskWorkspaceOptionData/)
})

test("registration create mounts the shared application with only actionable intake fields", async () => {
  const create = await readFile(new URL("../src/features/tasks/registration-application-create.tsx", import.meta.url), "utf8")
  const workspace = await readWorkspaceSource()

  assert.match(create, /import \{ RegistrationApplicationShell(?:, type RegistrationApplicationShellProps)? \} from "\.\/registration-application-shell"/)
  assert.match(create, /import \{ RegistrationApplicationInquirySection \} from "\.\/registration-application-inquiry-section"/)
  assert.match(create, /getRegistrationCreateSectionStates/)
  assert.match(create, /RegistrationSubjectPicker/)
  assert.doesNotMatch(create, /RegistrationInitialLevelTestFields|RegistrationInitialConsultationFields/)
  assert.doesNotMatch(create, /READY_INITIAL_ACTIONS|INQUIRY_ONLY_INITIAL_ACTIONS|reconcileRegistrationInitialWorkflowCapabilities/)
  assert.doesNotMatch(create, /<form\b/)
  assert.doesNotMatch(create, /useState\(|createRegistrationInitialWorkflowDraft/)

  assert.match(create, /mode="create"/)
  assert.match(create, /inquiryAt: registration\.inquiryAt \|\| ""/)
  assert.doesNotMatch(create + workspace, /문의 채널|문의채널|inquiryChannel/)

  assert.match(workspace, /const normalizedFactOnlyWorkflow = normalizeRegistrationInitialWorkflow\([\s\S]*?createRegistrationInitialWorkflowDraft\(subjects\)/)
  assert.doesNotMatch(create, /레벨테스트 예약일시|방문상담 예약일시|상담 책임자/)
  assert.doesNotMatch(create, /RegistrationApplicationPlacementSection|RegistrationApplicationAdmissionSection|대기 종류|수업 시작 일정/)
  assert.doesNotMatch(create, /첫 저장 후 자동 기록됩니다/)
  assert.doesNotMatch(create, /onSaveHistory|이력 추가|이력 수정|이력 삭제/)
})

test("saved appointments expose the two canonical places as direct choices", async () => {
  const [initialPlan, appointmentEditor] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-initial-plan-control.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-appointment-editor.tsx", import.meta.url), "utf8"),
  ])
  const initialLevelTest = sourceBetween(
    initialPlan,
    "export function RegistrationInitialLevelTestFields",
    "export function RegistrationInitialConsultationFields",
  )
  const initialConsultation = sourceBetween(
    initialPlan,
    "export function RegistrationInitialConsultationFields",
    "export function RegistrationInitialPlanControl",
  )

  assert.match(initialLevelTest, /data-registration-focus="levelTestPlace"[\s\S]*?<RegistrationSelect[\s\S]*?placeholder="장소 선택"[\s\S]*?REGISTRATION_LEVEL_TEST_PLACES\.map/)
  assert.match(initialConsultation, /data-registration-focus="visitConsultationPlace"[\s\S]*?<RegistrationSelect[\s\S]*?placeholder="장소 선택"[\s\S]*?REGISTRATION_LEVEL_TEST_PLACES\.map/)
  const appointmentPlace = sourceBetween(
    appointmentEditor,
    'data-appointment-field="place"',
    "{legacyPlace ?",
  )
  assert.doesNotMatch(appointmentPlace, /<RegistrationSelect/)
  assert.match(appointmentPlace, /REGISTRATION_LEVEL_TEST_PLACES\.map\(\(option\) =>/)
  assert.match(appointmentPlace, /aria-label=\{`\$\{label\} 예약 장소 \$\{option\}`\}/)
  assert.match(appointmentPlace, /aria-pressed=\{selectedPlace === option\}/)
  assert.match(appointmentEditor, /!selectedPlace[\s\S]*?\[data-appointment-field=place\] button/)
  assert.doesNotMatch(appointmentEditor, /placeholder="상담실"/)
  assert.match(appointmentEditor, /normalizeRegistrationLevelTestPlace\(place\) \?\? ""/)
  assert.match(appointmentEditor, /기존 저장 장소: \{legacyPlace\}/)
  assert.match(appointmentEditor, /<RegistrationAppointmentFields\s+label=\{appointmentParticipantSubjectLabel\}[\s\S]*?legacyPlace=\{legacyLevelTestPlace\}/)
})

test("registration detail keeps every workflow section visible in one continuous workspace", async () => {
  const [model, shell] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-application-model.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-shell.tsx", import.meta.url), "utf8"),
  ])

  assert.match(model, /upcoming: boolean/)
  assert.match(shell, /id=\{`registration-application-\$\{section\}`\}/)
  assert.match(shell, /<section[\s\S]*?<h3[\s\S]*?\{title\}[\s\S]*?<\/h3>[\s\S]*?\{children\}[\s\S]*?<\/section>/)
  assert.match(shell, /title=\{props.progressLabels\?\.\[section\] \|\| SECTION_TITLES\[section\]\}/)
  assert.match(shell, /lg:grid-cols-\[8\.5rem_minmax\(0,1fr\)\]/)
  assert.match(shell, /sticky -top-6/)
  assert.doesNotMatch(shell, /SECTION_INDEX|01|02|03|04|05|06/)
  assert.doesNotMatch(shell, /Collapsible|ChevronDown|data-\[state=closed\]:hidden|<details\b|<summary\b/)
})

test("registration detail owns a booking-only observation slot and guards generic workflow changes", async () => {
  const [editor, shell] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-shell.tsx", import.meta.url), "utf8"),
  ])

  assert.match(editor, /isRegistrationObservationWorkflowStatus\(activeTrack\.workflowStatus\)/)
  assert.match(editor, /<RegistrationObservationEditor/)
  assert.match(editor, /observationRuntime\.available/)
  assert.match(editor, /observationSummaryVisible/)
  assert.match(shell, /observation\?: ReactNode/)
  assert.match(shell, /observation: "observation"/)
})

test("registration detail uses a wide document surface with a compact subject and status header", async () => {
  const [workspace, subjectTabs, editor, inquiryFields] = await Promise.all([
    readFile(new URL("../src/features/tasks/ops-task-workspace.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-subject-tabs.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-inquiry-fields.tsx", import.meta.url), "utf8"),
  ])

  assert.match(workspace, /registrationApplicationHost\.kind === "detail"[\s\S]*?sm:max-w-\[min\(96vw,84rem\)\]/)
  assert.match(editor, /scroll-mt-52 lg:scroll-mt-40/)
  assert.match(subjectTabs, /border-b/)
  assert.match(subjectTabs, /border-primary/)
  assert.doesNotMatch(subjectTabs, /sm:grid-cols-3/)
  assert.match(subjectTabs, /data-registration-workflow-status=""/)
  assert.doesNotMatch(editor, /data-registration-workflow-status=/)
  assert.match(inquiryFields, /xl:grid-cols-3/)
})

test("empty saved sections show a quiet empty state instead of an outlined blank frame", async () => {
  const [editor, levelTestSection, consultationSection, placementSection] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-level-test-section.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-consultation-section.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-placement-section.tsx", import.meta.url), "utf8"),
  ])

  assert.match(editor, /Children\.toArray\(children\)/)
  assert.match(editor, /입력된 내용 없음/)
  assert.match(editor, /hasVisibleContent \? "grid gap-3" : "py-1"/)
  assert.doesNotMatch(editor, /border-primary\/60|bg-primary\/\[0\.025\]/)
  assert.doesNotMatch(editor, /return section === "inquiry"\s*\|\|/)
  for (const section of [levelTestSection, consultationSection, placementSection]) {
    assert.match(section, /Children\.toArray\(/)
    assert.match(section, /visibleContent\.length > 0/)
  }
})

test("registration create keeps actionable scheduling fields in approved order", async () => {
  const create = await readFile(new URL("../src/features/tasks/registration-application-create.tsx", import.meta.url), "utf8")
  const initialPlan = await readFile(new URL("../src/features/tasks/registration-initial-plan-control.tsx", import.meta.url), "utf8")
  const levelTest = sourceBetween(
    initialPlan,
    "export function RegistrationInitialLevelTestFields",
    "export function RegistrationInitialConsultationFields",
  )
  const assertOrdered = (source, labels) => {
    let cursor = -1
    for (const label of labels) {
      const next = source.indexOf(label, cursor + 1)
      assert.ok(next > cursor, `${label} follows the approved order`)
      cursor = next
    }
  }

  assertOrdered(levelTest, [
    "<span>레벨테스트 예약일시</span>",
    "<span>장소</span>",
  ])
  assert.doesNotMatch(levelTest, /결과 링크|시험 시작·완료 상태|시험지·결과지 링크|참여 과목|ParticipantBadges/)
  assert.doesNotMatch(create, /waiting=\{|registration=\{|admission=\{|ReadonlyCreateField/)
  assert.match(levelTest, /data-registration-focus="levelTestAt"/)
  assert.match(levelTest, /data-registration-focus="levelTestPlace"/)
  assert.match(initialPlan, /data-registration-focus=\{`counselor:\$\{subject\}`\}/)
  assert.match(initialPlan, /data-registration-focus="visitConsultationAt"/)
  assert.match(initialPlan, /data-registration-focus="visitConsultationPlace"/)
})

test("registration create owns one accurate inquiry lock reason without a duplicate runtime note", async () => {
  const create = await readFile(new URL("../src/features/tasks/registration-application-create.tsx", import.meta.url), "utf8")

  assert.match(create, /const inquiryLockReason = disabled[\s\S]*?저장 중입니다/)
  assert.match(create, /persistence\.mode\.startsWith\("blocked_"\)[\s\S]*?note/)
  assert.match(create, /inquiry: \{ \.\.\.base\.inquiry, lockReason: inquiryLockReason \}/)
  assert.match(create, /const showInquiryOnlyNote = persistence\.mode === "canonical_inquiry"[\s\S]*?legacy_inquiry/)
  assert.match(create, /exceptionContent=\{\([\s\S]*?showInquiryOnlyNote/)
  assert.doesNotMatch(create, /RegistrationInitialRouteFields/)
  assert.doesNotMatch(create, /exceptionContent=\{note \?/)
})

test("registration create keeps only actionable fields visible and controls dashboard selects for their full lifetime", async () => {
  const [shell, create, initialPlan, detail] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-application-shell.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-create.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-initial-plan-control.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
  ])

  assert.match(shell, /CREATE_UI_SECTION_ORDER = \["inquiry"\]/)
  assert.match(shell, /props\.mode === "create"\s*\? CREATE_UI_SECTION_ORDER/)
  assert.match(shell, /props\.mode === "detail" && props\.progress/)
  assert.doesNotMatch(shell, />펼치기</)

  assert.doesNotMatch(create, /waiting=\{|registration=\{|admission=\{/)
  assert.doesNotMatch(create, /ReadonlyCreateField|첫 저장 후 자동 기록됩니다/)
  assert.match(create, /inquiryAt: registration\.inquiryAt \|\| ""/)
  assert.doesNotMatch(create, /RegistrationApplicationProgressStepper|enabledKeys=|progress=\{/)

  assert.doesNotMatch(initialPlan, /결과 링크|전화상담 대기 기준일시|상담 결과/)
  assert.match(initialPlan, /<Select value=\{value\}/)
  assert.doesNotMatch(initialPlan, /value=\{value \|\| undefined\}/)
  assert.equal((detail.match(/<RegistrationApplicationSubjectTabs/g) || []).length, 1)
})

test("waiting and registration track panels keep unique ids under one subject switcher", async () => {
  const detail = await readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8")

  assert.match(detail, /const panelSection = consultationResult \? "consultation-result" : section === "placement" \? placementMode/)
  assert.match(detail, /id=\{`registration-\$\{panelSection\}-\$\{context\.track\.id\}`\}/)
  assert.match(detail, /panel: "waiting" as const, placementMode: "waiting"/)
  assert.match(detail, /panel: "waiting_current" as const, placementMode: "waiting_current"/)
  assert.match(detail, /panel: "consultation-result"/)
  assert.match(detail, /const panelSection = currentSection === "placement"[\s\S]*?return `registration-\$\{panelSection\}-\$\{track\.id\}`/)
  assert.match(detail, /panel: "registration"[\s\S]*?placementMode: "registration"/)
  assert.match(detail, /filter\(\(candidate\) => hasRegistrationTrackFrameContent/)
  assert.doesNotMatch(detail, /panel: "admission"/)
  assert.doesNotMatch(detail, /id=\{`registration-\$\{section\}-\$\{context\.track\.id\}`\}/)
})

async function loadCaseListModel() {
  return import("../src/features/tasks/registration-case-list-model.ts");
}

function fixtureTasks() {
  return [{
    id: "case-1",
    type: "registration",
    status: "requested",
    title: "등록: 합성인물02",
    studentName: "합성인물02",
    registrationTracks: [
      {
        id: "eng",
        subject: "영어",
        status: "consultation_waiting",
        directorProfileId: "director-1",
        directorName: "합성인물01",
        stageEnteredAt: "2026-07-10T00:00:00Z",
        phoneReadyAt: "2026-07-10T02:00:00Z",
        phoneReadySource: "inquiry",
        migrationReviewRequired: false,
      },
      {
        id: "math",
        subject: "수학",
        status: "level_test_scheduled",
        directorProfileId: "director-2",
        directorName: "합성인물12",
        stageEnteredAt: "2026-07-11T00:00:00Z",
        migrationReviewRequired: false,
      },
    ],
  }];
}

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

test("case list renders one keyed application row shared by responsive layouts", async () => {
  const source = await readListSource();

  assert.match(source, /export function RegistrationCaseList/);
  assert.match(source, /export function RegistrationCaseListRow/);
  assert.match(source, /data-testid="registration-case-desktop-list"/);
  assert.match(source, /data-testid="registration-case-mobile-list"/);
  assert.match(source, /key=\{item\.taskId\}/);
  assert.doesNotMatch(source, /RegistrationCaseTracks|item\.tracks\.map/);
  assert.match(source, /item\.matchingTracks\.map/);
});

test("case list makes the whole visible row a keyboard-accessible entry point", async () => {
  const source = await readListSource()

  assert.equal((source.match(/data-registration-case-row=""/g) || []).length, 1)
  assert.equal(
    (source.match(/const entryAvailable = canOpenItem\(item\)/g) || []).length,
    1,
    "the shared responsive row must retain base-detail interaction for concealed observation rows",
  )
  assert.equal((source.match(/tabIndex=\{entryAvailable \? 0 : undefined\}/g) || []).length, 1)
  assert.equal(
    (source.match(/onClick=\{entryAvailable \? \(event\) => openRegistrationCase\(item, event\.currentTarget\) : undefined\}/g) || []).length,
    1,
  )
  assert.equal(
    (source.match(/aria-label=\{`\$\{item\.studentName\} 등록 신청\$\{entryAvailable \? " 열기" : ""\}`\}/g) || []).length,
    1,
  )
  assert.match(source, /event\.key !== "Enter" && event\.key !== " "/)
  assert.match(
    source,
    /item\.matchingTracks\.find\(\(track\) => track\.observationSummaryVisible\)\s*\|\| item\.representativeTrack/,
    "a concealed observation row must fall back to the general case-detail track",
  )
  assert.doesNotMatch(source, /ArrowUpRight|TRACK_MANAGEMENT_LABELS/)
  assert.match(source, /const showActionColumn = items\.some\(canDelete\)/)
})

test("case projection retains canonical phone and visit dates", async () => {
  const { getRegistrationCaseTrackTimeValue } = await loadCaseListModel()
  assert.equal(getRegistrationCaseTrackTimeValue({ status: "consultation_waiting", stageEnteredAt: "stage", phoneReadyAt: "phone", visitScheduledAt: "visit" }), "phone")
  assert.equal(getRegistrationCaseTrackTimeValue({ status: "visit_consultation_scheduled", stageEnteredAt: "stage", phoneReadyAt: null, visitScheduledAt: "visit" }), "visit")
  assert.equal(getRegistrationCaseTrackTimeValue({ status: "consultation_completed", stageEnteredAt: "stage", phoneReadyAt: null, visitScheduledAt: "" }), "")
})

test("canonical registration deletion is admin-only and allowed only during registration inquiry", async () => {
  const { canDeleteRegistrationCase } = await loadCaseListModel()
  assert.equal(typeof canDeleteRegistrationCase, "function")

  const task = fixtureTasks()[0]
  task.registrationTracks = task.registrationTracks.map((track) => ({
    ...track,
    workflowStatus: "inquiry",
  }))
  assert.equal(canDeleteRegistrationCase(task, "admin"), true)
  assert.equal(canDeleteRegistrationCase(task, "staff"), false)

  const legacyAdvanced = {
    ...task,
    registrationTracks: task.registrationTracks.map((track, index) => index === 0
      ? { ...track, status: "consultation_completed" }
      : track),
  }
  assert.equal(canDeleteRegistrationCase(legacyAdvanced, "admin"), false)

  const enrollmentStarted = {
    ...task,
    registrationTracks: task.registrationTracks.map((track, index) => index === 0
      ? { ...track, enrollmentDetailRows: [{ classId: "class-1" }] }
      : track),
  }
  assert.equal(canDeleteRegistrationCase(enrollmentStarted, "admin"), false)

  for (const workflowStatus of ["level_test_requested", "consultation_requested", "consultation_completed", "waiting_current_class", "enrollment_requested", "payment_in_progress", "registered", "not_registered"]) {
    const advanced = {
      ...task,
      registrationTracks: task.registrationTracks.map((track, index) => index === 0 ? { ...track, workflowStatus } : track),
    }
    assert.equal(canDeleteRegistrationCase(advanced, "admin"), false, workflowStatus)
  }
})

test("one parent application remains one list item while retaining every subject", async () => {
  const { buildRegistrationCaseListItems } = await loadCaseListModel();
  const items = buildRegistrationCaseListItems(fixtureTasks());

  assert.equal(items.length, 1);
  assert.equal(items[0].taskId, "case-1");
  assert.deepEqual(items[0].tracks.map((item) => item.trackId), ["eng", "math"]);
});

test("one application can appear in different views without duplicating a view row", async () => {
  const {
    buildRegistrationCaseListItems,
    filterRegistrationCaseListItems,
  } = await loadCaseListModel();
  const items = buildRegistrationCaseListItems(fixtureTasks());

  assert.deepEqual(
    plain(filterRegistrationCaseListItems(items, "consulting").map((item) => item.taskId)),
    ["case-1"],
  );
  assert.deepEqual(
    plain(filterRegistrationCaseListItems(items, "level_test").map((item) => item.taskId)),
    ["case-1"],
  );
});

test("application search narrows the selected view by student, phone, subject, director, and place", async () => {
  const {
    buildRegistrationCaseListItems,
    filterRegistrationCaseListItems,
  } = await loadCaseListModel();
  const tasks = fixtureTasks();
  tasks[0].registration = {
    parentPhone: REGISTRATION_SYNTHETIC_PHONES.parentFormatted,
    studentPhone: REGISTRATION_SYNTHETIC_PHONES.searchStudentFormatted,
  };
  tasks.push({
    ...tasks[0],
    id: "case-visit",
    title: "등록: 합성인물08",
    studentName: "합성인물08",
    registration: {
      parentPhone: REGISTRATION_SYNTHETIC_PHONES.searchOtherParentFormatted,
      studentPhone: "",
    },
    registrationTracks: [{
      ...tasks[0].registrationTracks[0],
      id: "math-visit",
      subject: "수학",
      status: "visit_consultation_scheduled",
      directorName: "합성인물16",
      visitScheduledAt: "2026-07-20T09:00:00Z",
      visitPlace: "별관 상담실",
    }],
  });
  const items = buildRegistrationCaseListItems(tasks);

  for (const query of ["합성인물02", REGISTRATION_SYNTHETIC_PHONES.parentFormatted.split("-").slice(1).join("-"), "영어", "합성인물01"]) {
    assert.deepEqual(
      plain(filterRegistrationCaseListItems(items, "consulting", query).map((item) => item.taskId)),
      ["case-1"],
      `${query} should find only the matching application`,
    );
  }
  for (const query of ["합성인물08", REGISTRATION_SYNTHETIC_PHONES.searchOtherParentFormatted.split("-").slice(1).join("-"), "합성인물16", "별관 상담실"]) {
    assert.deepEqual(
      plain(filterRegistrationCaseListItems(items, "consulting", query).map((item) => item.taskId)),
      ["case-visit"],
      `${query} should find only the matching application`,
    );
  }
  assert.deepEqual(
    plain(filterRegistrationCaseListItems(items, "consulting", "수학").map((item) => item.taskId)),
    ["case-1", "case-visit"],
    "subject search should find every matching application in the current view",
  )
});

test("phone consultation applications are oldest-first without reordering other views", async () => {
  const {
    buildRegistrationCaseListItems,
    filterRegistrationCaseListItems,
  } = await loadCaseListModel();
  const tasks = fixtureTasks();
  const baseTask = tasks[0];
  tasks.unshift({
    ...baseTask,
    id: "case-2",
    studentName: "신규",
    registrationTracks: [{
      ...baseTask.registrationTracks[0],
      id: "eng-newer",
      taskId: "case-2",
      stageEnteredAt: "2026-07-12T00:00:00Z",
      phoneReadyAt: "2026-07-12T02:00:00Z",
    }],
  });
  tasks.push({
    ...baseTask,
    id: "case-3",
    studentName: "방문",
    registrationTracks: [{
      ...baseTask.registrationTracks[0],
      id: "eng-visit",
      status: "visit_consultation_scheduled",
      stageEnteredAt: "2026-07-09T00:00:00Z",
    }],
  });
  tasks.push({
    ...baseTask,
    id: "case-4",
    studentName: "수학 후속",
    registrationTracks: [{
      ...baseTask.registrationTracks[1],
      id: "math-second",
      stageEnteredAt: "2026-07-08T00:00:00Z",
    }],
  });

  const items = buildRegistrationCaseListItems(tasks);
  const originalItems = plain(items);
  assert.deepEqual(
    plain(filterRegistrationCaseListItems(items, "consulting").map((item) => item.taskId)),
    ["case-1", "case-2", "case-3"],
  );
  assert.deepEqual(
    plain(filterRegistrationCaseListItems(items, "level_test").map((item) => item.taskId)),
    ["case-1", "case-4"],
  );
  assert.deepEqual(plain(items), originalItems, "filtering must not mutate the shared track list");
});

test("case list renders application-scoped desktop and mobile rows", async () => {
  const source = await readListSource();

  assert.match(source, /export function RegistrationCaseList/);
  assert.match(source, /data-testid="registration-case-desktop-list"/);
  assert.match(source, /data-testid="registration-case-mobile-list"/);
  assert.match(source, /item\.studentName/);
  assert.match(source, /function RegistrationCaseStudentIdentity/);
  assert.match(source, /function RegistrationCasePill/);
  assert.match(source, /registration\?\.schoolGrade/);
  assert.match(source, /registration\?\.schoolName/);
  assert.match(source, /RegistrationCaseTrackValue/);
  assert.doesNotMatch(source, /RegistrationCaseTracks|item\.tracks\.map/);
  assert.match(source, /item\.matchingTracks\.map/);
  assert.match(source, /min-w-0/);
  assert.match(source, /overflow-hidden/);
  assert.match(source, /role="status"/);
  assert.match(source, /aria-live="polite"/);
  assert.match(source, /visitScheduledAt/);
  assert.match(source, /visitPlace/);
  assert.match(source, /phoneReadyAt/);
  assert.match(source, /className="grid w-full min-w-0 gap-2 overflow-hidden p-2 lg:block lg:p-0"/);
  assert.doesNotMatch(source, /data-registration-inline-editor|행 편집/);
  assert.match(source, /className=\{embedded \? "min-w-0" : DATA_TABLE_LAYOUT_CLASS_NAME\}/);
  assert.doesNotMatch(source, /md:hidden|md:block/);
  assert.match(source, /const targetTrack = getRegistrationListLayoutView\(item\.viewKey\) === "observation"[\s\S]*?item\.matchingTracks\.find\(\(track\) => track\.observationSummaryVisible\)[\s\S]*?: item\.representativeTrack/);
  assert.match(source, /if \(!targetTrack\) return/);
  assert.match(source, /onEdit\(item\.taskId, targetTrack\.trackId\)[\s\S]*?onOpen\(item\.taskId, targetTrack\.trackId\)/);
  assert.match(source, /break-words \[overflow-wrap:anywhere\]/);
  assert.match(source, /"과목 · 진행상태"/);
  assert.match(source, /"요청 사항"/);
  assert.match(source, /"레벨테스트 결과"/);
  assert.match(source, /"상담 방식"/);
  assert.match(source, /"대기 유형 · 수업"/);
  assert.match(source, /"입학신청서"/);
  assert.match(source, /"메이크에듀"/);
  assert.match(source, /"청구서"/);
  assert.match(source, /"수납"/);
  assert.match(source, /levelTestMaterialLink/);
  assert.match(source, /waitingDetailKind/);
  assert.match(source, /enrollmentDetailRows/);
  assert.match(source, /classLabelById\.get\(row\.classId\) \|\| "수업 정보 확인 필요"/);
  assert.match(source, /textbookLabelById\.get\(id\) \|\| "교재 정보 확인 필요"/);
});

test("level-test list uses only active canonical appointment values", async () => {
  const source = await readListSource();
  const levelTestCells = sourceBetween(
    source,
    'if (getRegistrationListLayoutView(item.viewKey) === "level_test")',
    'if (item.viewKey === "consultation_requested")',
  );

  assert.match(levelTestCells, /getRegistrationCaseLevelTestAppointments\(item\.matchingTracks\)/);
  const legacyFallback = sourceBetween(levelTestCells, "const levelDetail =", "const missingPlace");
  for (const guard of [/onlyTrack\?\.track\.legacy === true/, /onlyTrack\.track\.taskId === item\.taskId/,
    /onlyTrack\.trackId === `legacy:\$\{item\.taskId\}:\$\{onlyTrack\.subject\}`/,
    /item\.task\.subject\.trim\(\) === onlyTrack\.subject/, /onlyTrack\.workflowStatus === "level_test_requested"/,
    /!onlyTrack\.levelTestScheduledAt/, /!onlyTrack\.levelTestPlace/]) assert.match(legacyFallback, guard);
  assert.match(levelTestCells, /item\.tracks\.length === 1 \? item\.matchingTracks\[0\] : undefined/);
  assert.match(levelTestCells, /formatRegistrationCaseTime\(appointment\.scheduledAt\)/);
  assert.match(levelTestCells, /"미정"/);
  assert.doesNotMatch(levelTestCells, /registration\?\.levelTestAt|registration\?\.levelTestPlace|stageEnteredAt|workflowStatusEnteredAt/);
});

test("consultation-requested list uses only an active phone or visit reservation", async () => {
  const source = await readListSource();
  const consultationCells = sourceBetween(
    source,
    'if (item.viewKey === "consultation_requested")',
    'if (item.viewKey === "consultation_completed")',
  );

  assert.match(source, /getRegistrationCaseConsultationMode/);
  assert.match(consultationCells, /"전화상담"/);
  assert.match(consultationCells, /"방문상담"/);
  assert.match(consultationCells, /"미정"/);
  assert.doesNotMatch(consultationCells, /stageEnteredAt|status === "consultation_waiting"/);
});

test("waiting list shows the manual workflow entry time instead of the legacy pipeline time", async () => {
  const source = await readListSource();
  const waitingCells = sourceBetween(
    source,
    'if (getRegistrationListLayoutView(item.viewKey) === "waiting")',
    'if (item.viewKey === "enrollment")',
  );

  assert.match(waitingCells, /workflowStatusEnteredAt/);
  assert.doesNotMatch(waitingCells, /track\.stageEnteredAt/);
});

test("desktop application rows provide one table cell for each column while mobile cards stay shared", async () => {
  const source = await readListSource();
  const desktopSource = source.slice(source.indexOf('data-testid="registration-case-desktop-list"'));

  assert.match(desktopSource, /<RegistrationCaseListRow item=\{item\}[\s\S]*?cellRole="cell"/);
  assert.match(source, /role=\{cellRole\}/);
  assert.match(source, /<RegistrationCaseProcessCells[\s\S]*?item=\{item\}[\s\S]*?cellRole=\{cellRole\}/);
  assert.equal((source.match(/role=\{cellRole\}/g) || []).length, 2);
});

test("registration enrollment controls stay responsive without truncated labels", async () => {
  const enrollmentSource = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8");

  assert.doesNotMatch(enrollmentSource, /className="min-w-0 flex-1 truncate">\{classItem\?\.label/);
  assert.match(enrollmentSource, /sm:grid-cols-\[minmax\(0,1\.4fr\)_minmax\(0,1fr\)_minmax\(0,1\.25fr\)_auto\]/);
  assert.match(enrollmentSource, /<RegistrationClassSelect[\s\S]*?label=\{`\$\{track\.subject\} 수업 \$\{index \+ 1\} 선택`\}/);
});

test("selected visit consultation card shows the canonical appointment time and place", async () => {
  const source = await readRegistrationApplicationSource()
  assert.match(source, /visitAppointment/)
  assert.match(source, /visitConsultation\?\.appointmentId/)
  assert.match(source, /방문상담 일시/)
  assert.match(source, /방문상담 장소/)
  assert.match(source, /visitAppointment\.scheduledAt/)
  assert.match(source, /visitAppointment\.place/)
})

test("selected phone consultation card shows active readiness without a stage fallback", async () => {
  const source = await readRegistrationApplicationSource()
  const detail = await readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8")
  const phoneCard = sourceBetween(
    source,
    'if (track.status === "consultation_waiting")',
    'if (["level_test_scheduled", "level_test_in_progress"].includes(track.status))',
  )

  assert.match(phoneCard, /전화상담 대기 기준일시/)
  assert.match(phoneCard, /activeConsultation\?\.readyAt/)
  assert.match(phoneCard, /formatRegistrationDateTime/)
  assert.doesNotMatch(phoneCard, /stageEnteredAt/)
  assert.doesNotMatch(detail, /<RegistrationTrackStageEditor/)
  assert.match(detail, /RegistrationConsultationOutcomeEditor/)
})

test("unbatched enrollment drafts may omit a schedule without gating the admission checklist", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")
  const draftBlock = sourceBetween(source, "const blockers = useMemo", "function updateRow")
  const checklistBlock = source.slice(source.indexOf("export function RegistrationAdmissionPanel"))
  assert.match(draftBlock, /requireSchedule:\s*false/)
  assert.doesNotMatch(checklistBlock, /classStartSession|selectedEnrollmentsHaveCompleteSchedules|requireSchedule/)
  assert.doesNotMatch(checklistBlock, /먼저 완료|입학 처리 전에/)
})

test("case list displays subject-owned status and opens one contextual detail without direct workflow mutation", async () => {
  const source = await readListSource();
  const workspace = await readWorkspaceSource();
  const status = sourceBetween(source, "const status = (", 'if (item.viewKey === "inquiry"');
  const open = sourceBetween(source, "const openRegistrationCase =", "const handleRegistrationCaseKeyDown");
  const listProps = sourceBetween(workspace, "<RegistrationCaseList", "emptyAction=");
  assert.match(status, /item\.matchingTracks\.map/);
  assert.match(status, /data-registration-subject-anchor[\s\S]*?\{track\.subject\}/);
  assert.match(status, /<RegistrationTrackStatusBadge status=\{track\.workflowStatus\}/);
  assert.doesNotMatch(status, /<RegistrationSelect|<select\b|<button|on(?:Click|ValueChange)|getRegistrationInlineWorkflowStatusOptions/);
  assert.match(open, /if \(!canOpenItem\(item\)\) return/);
  assert.match(open, /getRegistrationSummaryActionPermissions\(\{\s*viewerId,\s*viewerRole,\s*track: targetTrack\.track/);
  assert.match(open, /if \(permissions\.canManage\) onEdit\(item\.taskId, targetTrack\.trackId\)\s*else onOpen\(item\.taskId, targetTrack\.trackId\)/);
  assert.doesNotMatch(source, /onStatusChange|setRegistrationWorkflowStatus|onAction|complete_consultation|전화상담 완료|\.consultations/);
  assert.match(listProps, /onEdit=\{\(taskId, trackId\) => void editRegistrationTrack\(taskId, trackId\)/);
  assert.match(listProps, /onOpen=\{\(taskId, trackId\) => void openRegistrationTrack\(taskId, trackId\)/);
  assert.doesNotMatch(listProps, /onStatusChange|setRegistrationWorkflowStatus/);
});

test("requested and historical observation rows show their own status without giving any role a status writer", async () => {
  const source = await readListSource();
  const open = sourceBetween(source, "const openRegistrationCase =", "const handleRegistrationCaseKeyDown");
  const badge = sourceBetween(source, "function RegistrationTrackStatusBadge", "function formatRegistrationCaseTime");
  const model = await import("../src/features/tasks/registration-case-list-model.ts");
  const statuses = ["observation_requested", "observation_feedback_pending", "observation_completed"];
  for (const viewerRole of ["admin", "staff", "teacher", "assistant", null]) {
    for (const workflowStatus of statuses) {
      const track = { trackId: "synthetic-track", subject: "영어", workflowStatus, directorProfileId: null };
      const access = registrationTrackModel.getRegistrationSummaryActionPermissions({ viewerRole, track });
      assert.equal(access.canManage, viewerRole === "admin" || viewerRole === "staff");
      assert.equal(access.canOpenConsultationCompletion, false);
      assert.equal(model.canOpenRegistrationCaseListItem({ viewKey: "observation", matchingTracks: [track] }), true);
      assert.equal(model.canOpenRegistrationCaseListItem({ viewKey: "observation", matchingTracks: [] }), false);
      assert.ok(getRegistrationWorkflowTabLabel(workflowStatus));
    }
  }
  assert.match(open, /getRegistrationListLayoutView\(item\.viewKey\) === "observation"[\s\S]*?item\.matchingTracks\.find\(\(track\) => track\.observationSummaryVisible\)/);
  assert.match(open, /if \(!targetTrack\) return/);
  assert.match(badge, /REGISTRATION_WORKFLOW_STATUS_LABELS\[status\]/);
  assert.doesNotMatch(badge, /<button|<select|onClick|onValueChange|onStatusChange/);
  assert.doesNotMatch(source, /getRegistrationInlineWorkflowStatusOptions|setRegistrationWorkflowStatus/);
})

test("workspace derives tab counts from application cases before filtering the selected view", async () => {
  const source = await readWorkspaceSource();

  assert.match(source, /buildRegistrationCaseListItems/);
  assert.match(source, /filterRegistrationCaseListItems/);
  assert.match(source, /getRegistrationCaseTabCounts/);
  assert.match(source, /const registrationCaseItems = useMemo/);
  assert.match(source, /getRegistrationCaseTabCounts\(registrationCaseItems\)/);
  assert.match(source, /const visibleRegistrationCaseItems = useMemo/);
  assert.match(
    source,
    /filterRegistrationCaseListItems\(\s*registrationCaseItems, registrationView, numberedServerPage \? "" : deferredQuery, \{\s*subject: registrationSubject,\s*ownerId: registrationOwnerId,\s*serverOrdered: numberedServerPage,/,
  );
  assert.match(source, /<RegistrationCaseList/);
  assert.match(source, /items=\{displayedRegistrationCaseItems\}/);
  assert.match(source, /viewerId=\{registrationViewerId\}/);
  assert.match(source, /viewerRole=\{registrationViewerRole\}/);
  assert.doesNotMatch(source, /\bregistrationPipeline\b/);
  assert.doesNotMatch(source, /isRegistrationPipelineInView/);
  assert.match(source, /const visibleWorkspaceItemCount = isRegistrationWorkspace[\s\S]*?visibleRegistrationCaseItems\.length/);
  assert.match(source, /shouldHideEmptySurface = !loading && visibleWorkspaceItemCount === 0/);
  assert.match(source, /const registrationEmptyLabel = hasQuery[\s\S]*?현재 단계에서 검색 결과가 없습니다\./);
  assert.match(source, /등록 업무가 없습니다\./);
  assert.match(source, /emptyLabel=\{registrationEmptyLabel\}/);
  assert.match(
    source,
    /registrationListReadPending = isRegistrationList\s*&& \(registrationScopeUnaccepted \? !registrationListReadError : listReadPending\)[\s\S]*?showRegistrationListSkeleton = registrationListReadPending && displayedRegistrationCaseItems\.length === 0[\s\S]*?showRegistrationListSkeleton \? <RegistrationListLoading \/>/,
  );
});

test("registration deep links preserve task, track, and appointment ids and clear them on close", async () => {
  const source = await readWorkspaceSource();
  const deepLinkEffect = sourceBetween(
    source,
    "  useEffect(() => {\n    if (deleteTarget) return",
    "\n  function handleDetailOpenChange",
  );
  const closeHandler = sourceBetween(
    source,
    "  function handleDetailOpenChange",
    "\n  function closeForm",
  );

  assert.match(source, /const \[selectedRegistrationTrackId, setSelectedRegistrationTrackId\] = useState/);
  assert.match(source, /searchParams\.set\("trackId", nextTrackId\)/);
  assert.match(source, /searchParams\.delete\("trackId"\)/);
  assert.match(source, /searchParams\.set\("appointmentId", nextAppointmentId\)/);
  assert.match(source, /searchParams\.delete\("appointmentId"\)/);
  assert.match(source, /syncTaskDeepLink\(taskId, trackId, null, "push"\)/);
  assert.match(deepLinkEffect, /const currentSearchParams = new URLSearchParams\(window\.location\.search\)/);
  assert.match(deepLinkEffect, /currentSearchParams\.get\("taskId"\)/);
  assert.match(deepLinkEffect, /currentSearchParams\.get\("trackId"\)/);
  assert.match(deepLinkEffect, /getRegistrationDirectDeepLinkTarget\(\{/);
  assert.match(deepLinkEffect, /workspaceReady: Boolean\(data && workspaceDataBelongsToCurrentViewer\)/);
  assert.match(deepLinkEffect, /\{ allowDirectLoad: true \}/);
  assert.doesNotMatch(deepLinkEffect, /(^|[^.\w])searchParams\.get\(/m);
  assert.match(deepLinkEffect, /setSelectedRegistrationTrackId\(deepLinkedTrackId\)/);
  assert.match(closeHandler, /setDetailOpen\(nextOpen\)/);
  assert.match(closeHandler, /setSelectedRegistrationTrackId\(null\)/);
  assert.match(closeHandler, /setRegistrationCaseDetail\(null\)/);
  assert.match(closeHandler, /syncTaskDeepLink\(null\)/);
  assert.match(source, /if \(isLegacyRegistrationTrackId\(trackId\)\)/);
  assert.match(source, /syncTaskDeepLink\(taskId, null\)/);
  assert.match(source, /deepLinkedTask\.type !== "registration" && \(deepLinkedTrackId \|\| deepLinkedAppointmentId\)[\s\S]*?syncTaskDeepLink\(deepLinkedTaskId, null\)/);
});

test("saving registration facts reloads canonical detail and list without an inline status mutation or a stale owner", async () => {
  const source = await readWorkspaceSource();
  const reload = sourceBetween(source, "const reloadRegistrationCaseDetail =", "const closeRegistrationApplicationHost");
  const list = sourceBetween(source, "<RegistrationCaseList", "emptyAction=");
  assert.match(source, /onReload=\{reloadRegistrationCaseDetail\}/);
  assert.match(reload, /preferredTrackId \|\| selectedRegistrationTrackIdRef\.current/);
  assert.match(reload, /const selectionKey = `\$\{taskId\}:\$\{currentTrackId\}`/);
  assert.match(reload, /await Promise\.all\(\[\s*loadRegistrationCaseForWorkspace\(taskId, true\),\s*reload\(true, false\),\s*\]\)[\s\S]*?if \(registrationTrackSelectionRef\.current !== selectionKey\) return[\s\S]*?setRegistrationCaseDetail\(detail\)/);
  assert.match(reload, /registrationObservationLoadOwnershipRef\.current\.owns\(/);
  assert.doesNotMatch(list, /onStatusChange|setRegistrationWorkflowStatus|RegistrationCaseListAction/);
  assert.doesNotMatch(source, /handleRegistrationWorkflowStatusChange|handleRegistrationTrackAction/);
});

test("track editor shows common information once and subject-scoped navigation", async () => {
  const [application, inquiry] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-inquiry-section.tsx", import.meta.url), "utf8"),
  ])
  const editorSource = sourceBetween(
    inquiry,
    "export function RegistrationInquiryEditor",
    "export type RegistrationApplicationInquirySectionProps",
  )
  assert.match(application, /<RegistrationInquiryEditor/)
  assert.match(application, /updateRegistrationCaseCommon/)
  assert.match(application, /syncRegistrationCaseSubjects/)
  assert.doesNotMatch(application, /saveRegistrationCaseInquiry/)
  assert.match(application, /expectedCommonRevision:\s*detail\.commonRevision/)
  assert.match(application, /const genericDetail = useMemo<OpsRegistrationCaseDetail>/)
  assert.doesNotMatch(editorSource, /identityLocked|getRegistrationIdentityEditLock/)
  assert.match(application, /activeTrackId/)
  assert.match(application, /track\.subject/)
  assert.match(application, /track\.status/)
  assert.match(inquiry, /canonicalDraftKey = `\$\{detail\.task\.id\}:\$\{detail\.commonRevision\}:\$\{canonicalSubjects\.join\("\|"\)\}`/)
  assert.match(inquiry, /payloadKey/)
  assert.doesNotMatch(editorSource, /DateTimePickerControl/)
  assert.match(
    editorSource,
    /inquiryAt: toRegistrationInquiryDateTimeLocal\(registration\.inquiryAt\)/,
    "a deliberately blank inquiryAt must stay blank instead of inheriting task creation time",
  )
  assert.doesNotMatch(editorSource, /registration\.inquiryAt \|\| detail\.task\.createdAt/)
  assert.match(editorSource, /campus: detail\.task\.campus \|\| "본관"/)
  assert.doesNotMatch(editorSource, /const valid = Boolean|isValidRegistrationMobilePhone|scienceGradeInvalid/)
  assert.match(editorSource, /if \(!canEdit \|\| saving \|\| refreshPending \|\| conflictAttempt \|\| inquiryPartial\) return/)
  assert.match(editorSource, /options=\{ACADEMIC_SUBJECT_VALUES\}/)
  assert.doesNotMatch(editorSource, /disabledSubjects=|draft\.subjects\.length === 1/)
  assert.doesNotMatch(editorSource, /requiredLabel\("캠퍼스"|aria-label="캠퍼스"/)
  assert.doesNotMatch(editorSource, /requiredLabel\("우선순위"/)
  assert.match(inquiry, /<RegistrationSaveButton[\s\S]*?dirty=\{dirty\}[\s\S]*?actionLabel="변경사항 저장"/)
})

test("canonical detail uses one progressively filled registration application", async () => {
  const source = await readRegistrationApplicationSource()

  assert.match(source, /import \{ RegistrationApplicationShell(?:, type RegistrationApplicationShellProps)? \} from "\.\/registration-application-shell"/)
  assert.match(source, /<RegistrationApplicationShell/)
  assert.match(source, /mode="detail"/)
  assert.match(source, /inquiry=\{/)
  assert.match(source, /levelTest=\{/)
  assert.match(source, /consultation=\{/)
  assert.match(source, /waiting=\{/)
  assert.match(source, /registration=\{/)
  assert.match(source, /admission=\{/)
  const { history } = registrationDetailHeaderSlot(source)
  assert.equal(findRegistrationJsxElements(history, "RegistrationApplicationHistoryAction").length, 1, "the single application includes its automatic history in the header")
  assert.doesNotMatch(source, /history=\{<RegistrationHistoryTimeline/)
  assert.match(source, /role="tablist"/)
  assert.match(source, /aria-label="과목별 등록 진행"/)
  assert.match(source, /role="tab"/)
  assert.match(source, /aria-selected=\{selected\}/)
  assert.match(source, /role="tabpanel"/)
  assert.match(source, /hidden=\{!selected\}/)
  assert.match(source, /trackStates\.filter\(\(state\) => state\.trackId === activeTrackId\)/)
})

test("one application keeps subject navigation and actionable stage controls without duplicate summaries", async () => {
  const source = await readRegistrationApplicationSource()

  assert.doesNotMatch(source, /function RegistrationSubjectProgress/)
  assert.match(source, /RegistrationApplicationSubjectTabs/)
  assert.match(source, /orderedTracks\.map\(\(track\) =>/)
  assert.match(source, /STATUS_LABELS\[track\.status\]/)
  assert.match(source, /RegistrationTrackStageEditor/)
  assert.match(source, /RegistrationTrackDirectorSection/)
  assert.match(source, /RegistrationConsultationOutcomeEditor/)
  assert.match(source, /RegistrationEnrollmentTrackEditor/)
  assert.doesNotMatch(source, /function Registration(?:LevelTest|Consultation|Placement)Summary/)
})

test("two tracks at different statuses expose both current sections and actions in one saved application", async () => {
  const [source, actions, applicationModel] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8"),
    import("../src/features/tasks/registration-application-model.ts"),
  ])
  const makeTrack = (id, subject, status) => ({
    id,
    taskId: "registration-case",
    subject,
    status,
    legacy: false,
    directorProfileId: "director-1",
    directorName: "담당 원장",
    directorAssignmentSource: "default",
    directorAssignmentRuleKey: "fixture",
    waitingKind: "",
    levelTestRetakeDecision: "",
    migrationReviewRequired: false,
    stageEnteredAt: "2026-07-20T00:00:00Z",
    phoneReadyAt: null,
    phoneReadySource: null,
  })
  const states = [
    applicationModel.getRegistrationApplicationTrackState({
      track: makeTrack("english-track", "영어", "level_test_scheduled"),
      canManage: true,
      canCompleteConsultation: false,
    }),
    applicationModel.getRegistrationApplicationTrackState({
      track: makeTrack("math-track", "수학", "consultation_waiting"),
      canManage: true,
      canCompleteConsultation: true,
    }),
  ]

  assert.deepEqual(states.map((state) => state.currentSection), ["level_test", "consultation"])
  assert.deepEqual(states[0].sections.level_test.actions, ["start_level_test", "record_level_test_result", "cancel_level_test"])
  assert.ok(states[1].sections.consultation.actions.includes("complete_phone_consultation"))
  assert.match(source, /orderedTracks\.map\(\(track\) => getRegistrationApplicationTrackState/)
  assert.match(source, /const trackContexts: TrackContext\[\] = genericTracks\.map/)
  assert.match(source, /return trackContexts[\s\S]*?\.filter\([\s\S]*?\.map\(\(context\) =>/)
  assert.match(source, /<RegistrationApplicationShell/)
  assert.doesNotMatch(source, /focusTrackId === context\.track\.id\) \? \(\s*<RegistrationConsultationOutcomeEditor/)
  assert.match(actions, /export function RegistrationTrackStageEditor/)
  assert.match(actions, /export function RegistrationEnrollmentTrackEditor/)
  assert.doesNotMatch(source, /selectedStageEditor|현재 업무/)
})

test("inquiry subject conflicts keep independent facts and submit the opened subject snapshot", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8");
  const body = sourceBetween(source, "async function saveInquiry", "function handleSubjectTabChange");
  const compiled = ts.transpileModule(`async function saveInquiry${body}\nmodule.exports = saveInquiry`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const writes = [];
  const runtime = { exports: {} };
  vm.runInNewContext(compiled, {
    module: runtime, canManageCase: true,
    detail: { task: { id: "case-1" }, commonRevision: 7, tracks: [{ subject: "영어" }] },
    updateRegistrationCaseCommon: async input => { writes.push(["facts", input]); return { commonRevision: 8 }; },
    syncRegistrationCaseSubjects: async input => {
      writes.push(["subjects", input]);
      throw new Error("registration_subjects_conflict");
    },
    errorMessage: error => error.message,
    onReload: () => assert.fail("the inquiry editor owns conflict refresh and draft comparison"),
    onWarning: () => assert.fail("a stale subject save must use the conflict result"),
  });
  const result = await runtime.exports({
    studentName: " 학생 ", schoolGrade: "중2", schoolName: "학교", parentPhone: REGISTRATION_SYNTHETIC_PHONES.inquiryParent,
    studentPhone: "", campus: "본관", inquiryAt: "2026-09-07T18:00", requestNote: "내 입력", priority: "normal",
    subjects: ["영어", "과학"],
  }, "same-request");
  assert.equal(result, "conflict");
  assert.equal(writes[0][0], "facts");
  assert.equal(writes[0][1].requestNote, "내 입력");
  assert.equal(writes[0][1].expectedCommonRevision, 7);
  assert.deepEqual(JSON.parse(JSON.stringify(writes[1])), ["subjects", {
    taskId: "case-1", subjects: ["영어", "과학"], expectedSubjects: ["영어"], requestKey: "same-request:subjects",
  }]);
});

test("Notion-style inquiry facts and subjects save independently without history or capability locks", async () => {
  const [application, inquiry] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-inquiry-section.tsx", import.meta.url), "utf8"),
  ])
  const saveInquiry = sourceBetween(application, "async function saveInquiry", "function handleSubjectTabChange")

  assert.match(application, /<RegistrationInquiryEditor[\s\S]*?canEdit=\{canManageCase\}/)
  assert.match(saveInquiry, /Promise\.allSettled\(\[/)
  assert.match(saveInquiry, /updateRegistrationCaseCommon\(\{/)
  assert.match(saveInquiry, /syncRegistrationCaseSubjects\(\{/)
  assert.match(saveInquiry, /requestKey: `\$\{requestKey\}:facts`/)
  assert.match(saveInquiry, /requestKey: `\$\{requestKey\}:subjects`/)
  assert.match(saveInquiry, /rejectedWrites\.some\([\s\S]*?registration_common_revision_conflict[\s\S]*?registration_subjects_conflict[\s\S]*?return "conflict"/)
  assert.match(saveInquiry, /rejectedWrites\.length === 2[\s\S]*?throw/)
  assert.match(saveInquiry, /onWarning\([\s\S]*?await onReload\(\)[\s\S]*?return "partial"/)
  assert.doesNotMatch(saveInquiry, /saveRegistrationCaseInquiry/)
  assert.doesNotMatch(inquiry, /registrationTrackCanBeRemoved|getRegistrationSubjectPickerAvailability|disabledSubjects=|registration_subject_removal_blocked/)
  assert.match(inquiry, /disabled=\{!canEdit \|\| saving \|\| refreshPending \|\| Boolean\(conflictAttempt\)\}/)
  assert.match(inquiry, /\{canEdit \? \([\s\S]*?<RegistrationSaveButton/)
})

test("all subjects share one case-level admission checklist without target badges", async () => {
  const application = await readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8")
  const admission = sourceBetween(application, "admission={(\n", "<RegistrationAlimtalkPreviewDialog")

  assert.equal((application.match(/<RegistrationAdmissionPanel/g) || []).length, 1)
  assert.match(application, /getRegistrationApplicationCaseEditableSections\(\{[\s\S]*?admissionBatches: detail\.admissionBatches/)
  assert.match(admission, /checklist=\{detail\.admissionChecklist\}/)
  assert.doesNotMatch(admission, /targetTrackIds|admissionTargetTracks|Badge|알림톡/)
})

test("saved and create applications share the intake shell while saved detail owns later stages", async () => {
  const [detail, create, actions, appointment, workspace] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-create.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-appointment-editor.tsx", import.meta.url), "utf8"),
    readWorkspaceSource(),
  ])

  for (const consumer of [detail, create]) {
    assert.match(consumer, /import \{ RegistrationApplicationShell(?:, type RegistrationApplicationShellProps)? \} from "\.\/registration-application-shell"/)
    assert.match(consumer, /RegistrationApplicationInquirySection/)
    assert.match(consumer, /from "\.\/registration-application-inquiry-section"/)
  }
  assert.match(detail, /RegistrationApplicationLevelTestSection/)
  assert.match(detail, /RegistrationApplicationConsultationSection/)
  assert.doesNotMatch(create, /RegistrationApplicationLevelTestSection|RegistrationApplicationConsultationSection/)
  assert.match(detail, /RegistrationApplicationPlacementSection/)
  assert.match(detail, /RegistrationApplicationAdmissionSection/)
  assert.doesNotMatch(create, /RegistrationApplicationPlacementSection|RegistrationApplicationAdmissionSection/)
  assert.match(detail, /closeAction=\{closeAction\}/)
  assert.equal(findRegistrationJsxElements(registrationDetailHeaderSlot(detail).history, "RegistrationApplicationHistoryAction").length, 1)
  assert.doesNotMatch(create, /historyAction=/)
  assert.match(workspace, /showCloseButton=\{!canonicalRegistrationApplicationRendered\}/)
  assert.match(workspace, /closeAction=\{registrationDetailCloseAction\}/)
  assert.match(appointment, /embedded\?: boolean/)
  assert.match(appointment, /embedded\s*\?/)
  const outcome = sourceBetween(
    actions,
    "export function RegistrationConsultationOutcomeEditor",
    "export function RegistrationMigrationReviewEditor",
  )
  assert.doesNotMatch(outcome, /<Dialog|<DialogContent/)
  assert.doesNotMatch(detail + create, /<Dialog[\s>]|<DialogContent/)
  assert.match(actions, /from "@\/components\/ui\/dialog"/)
  assert.match(actions, /<Dialog[\s>][\s\S]*?<DialogContent/)
})

test("saved application keeps exception actions in their owning sections", async () => {
  const source = await readRegistrationApplicationSource()
  const inquiry = sourceBetween(source, "inquiry={(\n", "levelTest={(\n")
  const waiting = sourceBetween(source, "waiting={<RegistrationApplicationPlacementSection", "observation={observationWorkspaceAvailable")
  const observation = sourceBetween(source, "observation={observationWorkspaceAvailable", "registration={registrationSection}")
  const registration = sourceBetween(source, "const registrationSection = (", "\n\n  return (")
  const admission = sourceBetween(source, "admission={(\n", "<RegistrationAlimtalkPreviewDialog")

  assert.match(source, /RegistrationMigrationReviewEditor/)
  assert.match(inquiry, /renderTrackFrames\("inquiry"\)/)
  assert.match(waiting, /renderTrackFrames\("placement", "waiting"\)/)
  assert.match(waiting, /waitingCurrent=\{<RegistrationApplicationPlacementSection[\s\S]*?renderTrackFrames\("placement", "waiting_current"\)/)
  assert.match(observation, /observationResult=\{observationWorkspaceAvailable[\s\S]*?<RegistrationObservationCompletion[\s\S]*?bookingDraftDirty=\{observationBookingDraftDirty\}/)
  assert.match(registration, /renderTrackFrames\("placement", "registration"\)/)
  assert.match(observation, /<RegistrationObservationEditor/)
  assert.doesNotMatch(observation, /RegistrationEnrollmentTrackEditor|RegistrationAdmissionPanel/)
  assert.match(source, /section === "placement"[\s\S]*?<RegistrationEnrollmentTrackEditor/)
  assert.match(admission, /RegistrationAdmissionPanel/)
  assert.match(admission, /checklist=\{detail\.admissionChecklist\}/)
  assert.doesNotMatch(admission, /cancelRegistrationAdmissionBatch|onSendAdmissionMessage/)
  assert.match(admission, /onOpenCustomerMessage=\{admissionEditable \? openCustomerMessage : undefined\}/)
})

test("registration application threads the exact deep-linked attempt into the real observation editor mount", async () => {
  // Production break caught: the workspace loads a bounded row but the actual
  // RegistrationApplication/RegistrationObservationEditor mount drops it or
  // lets the ordinary active attempt override the URL target.
  const detail = await readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8")
  assert.match(detail, /deepLinkedAttempt\?: RegistrationObservationAttempt \| null/)
  assert.match(detail, /deepLinkedAttempt = null/)
  assert.match(detail, /const activeDeepLinkedAttempt = deepLinkedAttempt[\s\S]*?deepLinkedAttempt\.trackId === activeTrack\?\.id/)
  assert.match(detail, /deepLinkedAttempt=\{activeDeepLinkedAttempt\}/)
  assert.match(detail, /activeFeedbackObservationId = activeDeepLinkedAttempt\?\.observationId/)
  assert.doesNotMatch(detail, /activeFeedbackTeacherProfileId/)
  assert.doesNotMatch(detail, /viewerId === activeDeepLinkedAttempt\?\.teacherProfileId/)
  assert.doesNotMatch(detail, /canRecordAttendance=|canDecide=|registrationObservationFeedbackActions|recordRegistrationObservationAttendance|decideRegistrationObservation/)
  assert.doesNotMatch(detail, /canEditFeedback=/)
})

test("mounted registration application accepts only its canonical observation booking target", async () => {
  const taskId = "76500000-0000-4000-8000-000000000001"
  const trackId = "76500000-0000-4000-8000-000000000002"
  const appointmentId = "76500000-0000-4000-8000-000000000003"
  const observationId = "76500000-0000-4000-8000-000000000004"
  const unknownObservationId = "76500000-0000-4000-8000-000000000005"
  const directorId = "76500000-0000-4000-8000-000000000006"
  const currentObservation = {
    observationId,
    taskId,
    trackId,
    appointmentId,
    status: "scheduled",
    appointmentStatus: "scheduled",
    revision: 3,
    appointmentNotificationRevision: 4,
    teacherProfileId: directorId,
  }
  const managerDetail = {
    track: {
      trackId,
      taskId,
      subject: "영어",
      workflowStatus: "observation_requested",
      workflowRevision: 9,
      observationReturnWorkflowStatus: null,
      directorProfileId: directorId,
    },
    currentObservation,
    latestEnrollmentDecisionObservationId: null,
    latestDecisionObservation: null,
    attempts: [currentObservation],
    classes: [],
  }
  const hookHarness = createRegistrationEditorHookHarness()
  const mounted = await loadMountedRegistrationApplication({
    hookHarness,
    loadManagerDetail: async () => managerDetail,
    loadFeedback: async () => null,
  })
  const props = {
    task: { id: taskId, title: "합성인물06 등록", studentName: "합성인물06", type: "registration" },
    detail: {
      task: { id: taskId, title: "합성인물06 등록", studentName: "합성인물06", registration: null },
      commonRevision: 1,
      tracks: [{
        id: trackId,
        taskId,
        subject: "영어",
        status: "observation_requested",
        workflowStatus: "observation_requested",
        workflowRevision: 9,
        directorProfileId: directorId,
        observationAttemptCount: 1,
        observationSummaryVisible: true,
        migrationReviewRequired: false,
        legacy: false,
        waitingKind: null,
      }],
      appointments: [{
        id: appointmentId,
        taskId,
        kind: "level_test",
        scheduledAt: "2026-09-10T09:00:00.000Z",
        place: "본관",
        status: "scheduled",
        notificationRevision: 2,
        createdAt: "2026-09-01T00:00:00.000Z",
        updatedAt: "2026-09-01T00:00:00.000Z",
      }],
      levelTests: [],
      consultations: [],
      enrollments: [],
      admissionBatches: [],
      admissionApplicationMessageStatus: "not_sent",
      admissionApplicationMessageClaimActive: false,
      admissionApplicationMessageId: null,
    },
    focusTrackId: trackId,
    viewerId: "76500000-0000-4000-8000-000000000007",
    viewerRole: "staff",
    onFocusTrack: () => undefined,
    onReload: async () => undefined,
    onWarning: () => undefined,
    subjectCapabilities: [],
    customerMessageClient: {},
    observationRuntime: { available: true, runtimeVersion: 1 },
    closeAction: null,
  }
  const originalWindow = globalThis.window
  const originalDocument = globalThis.document
  const originalHTMLElement = globalThis.HTMLElement
  globalThis.HTMLElement = class HTMLElement {}
  const sectionScrolls = []
  globalThis.window = { matchMedia: () => ({ matches: true }),
    requestAnimationFrame(callback) {
      callback()
      return 1
    },
    cancelAnimationFrame() {},
  }
  globalThis.document = {
    activeElement: null,
    getElementById() {
      return {
        closest(selector) {
          assert.equal(selector, "[data-registration-application-section]")
          return { scrollIntoView: (options) => sectionScrolls.push(options) }
        },
        scrollIntoView() { assert.fail("The fixed-offset track panel must not hide the section heading") },
      }
    },
  }

  try {
    let view = hookHarness.render(mounted.RegistrationApplication, props)
    hookHarness.flushEffects()
    await flushMountedRegistrationWork()
    view = hookHarness.render(mounted.RegistrationApplication, props)
    hookHarness.flushEffects()
    assert.deepEqual(sectionScrolls, [{ block: "start", behavior: "instant" }])
    const shell = findMountedRegistrationElement(
      view,
      (node) => node.type === mounted.RegistrationApplicationShell,
      "registration application shell",
    )
    const editor = findMountedRegistrationElement(
      shell.props.observation,
      (node) => node.type === mounted.RegistrationObservationEditor,
      "current observation editor",
    )

    editor.props.onOpenCustomerMessage({ messageKind: "observation_booking", sourceId: observationId })
    view = hookHarness.render(mounted.RegistrationApplication, props)
    hookHarness.flushEffects()
    let dialog = findMountedRegistrationElement(
      view,
      (node) => node.type === mounted.RegistrationAlimtalkPreviewDialog,
      "customer message dialog",
    )
    assert.equal(dialog.props.open, true)
    assert.deepEqual(dialog.props.target, { messageKind: "observation_booking", sourceId: observationId })

    editor.props.onOpenCustomerMessage({ messageKind: "observation_booking", sourceId: unknownObservationId })
    view = hookHarness.render(mounted.RegistrationApplication, props)
    hookHarness.flushEffects()
    dialog = findMountedRegistrationElement(
      view,
      (node) => node.type === mounted.RegistrationAlimtalkPreviewDialog,
      "fail-closed customer message dialog",
    )
    assert.equal(dialog.props.open, false)
    assert.equal(dialog.props.target, null)

    const appointmentEditor = findMountedRegistrationElement(
      shell.props.levelTest,
      (node) => node.type === mounted.RegistrationAppointmentEditor && node.props.kind === "level_test",
      "level-test appointment editor",
    )
    appointmentEditor.props.onOpenCustomerMessage({ messageKind: "level_test_booking", sourceId: appointmentId })
    view = hookHarness.render(mounted.RegistrationApplication, props)
    hookHarness.flushEffects()
    dialog = findMountedRegistrationElement(
      view,
      (node) => node.type === mounted.RegistrationAlimtalkPreviewDialog,
      "single appointment customer message dialog",
    )
    assert.equal(dialog.props.open, true)
    assert.deepEqual(dialog.props.target, { messageKind: "level_test_booking", sourceId: appointmentId })

    appointmentEditor.props.onOpenCustomerMessage({ messageKind: "visit_consultation_booking", sourceId: appointmentId })
    view = hookHarness.render(mounted.RegistrationApplication, props)
    hookHarness.flushEffects()
    dialog = findMountedRegistrationElement(
      view,
      (node) => node.type === mounted.RegistrationAlimtalkPreviewDialog,
      "appointment-kind mismatch customer message dialog",
    )
    assert.equal(dialog.props.open, false)
    assert.equal(dialog.props.target, null)
  } finally {
    hookHarness.cleanup()
    globalThis.window = originalWindow
    globalThis.document = originalDocument
    globalThis.HTMLElement = originalHTMLElement
  }
})

test("mounted observation status derives from the booked fact and cannot perform generic changes", async () => {
  const taskId = "76600000-0000-4000-8000-000000000001"
  const trackId = "76600000-0000-4000-8000-000000000002"
  const directorId = "76600000-0000-4000-8000-000000000003"
  const withdrawalCalls = []
  const genericStatusCalls = []
  const reloadCalls = []
  const managerDetail = {
    track: {
      trackId,
      taskId,
      subject: "영어",
      workflowStatus: "observation_requested",
      workflowRevision: 5,
      observationReturnWorkflowStatus: "waiting_current_class",
      directorProfileId: directorId,
    },
    currentObservation: { ...mountedRegistrationObservation, taskId, trackId },
    latestEnrollmentDecisionObservationId: null,
    latestDecisionObservation: null,
    attempts: [],
    classes: [],
  }
  const hookHarness = createRegistrationEditorHookHarness()
  const mounted = await loadMountedRegistrationApplication({
    hookHarness,
    loadManagerDetail: async () => managerDetail,
    loadFeedback: async () => null,
    withdrawObservation: async (input) => {
      withdrawalCalls.push(input)
      return { changed: true }
    },
    setWorkflowStatus: async (input) => {
      genericStatusCalls.push(input)
    },
    isOpsStatus: (status) => !String(status).startsWith("observation_"),
    workflowStatusOptions: () => [{ value: "waiting_current_class", label: "현재반 대기" }],
  })
  const props = {
    task: { id: taskId, title: "성다엘 등록", studentName: "성다엘", type: "registration" },
    detail: {
      task: { id: taskId, title: "성다엘 등록", studentName: "성다엘", registration: null },
      commonRevision: 1,
      tracks: [{
        id: trackId,
        taskId,
        subject: "영어",
        status: "observation_requested",
        workflowStatus: "observation_requested",
        workflowRevision: 5,
        observationReturnWorkflowStatus: "waiting_current_class",
        directorProfileId: directorId,
        observationAttemptCount: 0,
        observationCurrentId: null,
        observationSummaryVisible: true,
        migrationReviewRequired: false,
        legacy: false,
        waitingKind: null,
      }],
      appointments: [],
      levelTests: [],
      consultations: [],
      enrollments: [],
      admissionBatches: [],
      admissionApplicationMessageStatus: "not_sent",
      admissionApplicationMessageClaimActive: false,
      admissionApplicationMessageId: null,
    },
    focusTrackId: trackId,
    viewerId: directorId,
    viewerRole: "admin",
    onFocusTrack: () => undefined,
    onReload: async (preferredTrackId) => reloadCalls.push(preferredTrackId),
    onWarning: () => undefined,
    subjectCapabilities: [],
    customerMessageClient: {},
    observationRuntime: { available: true, runtimeVersion: 1 },
    closeAction: null,
  }
  const originalWindow = globalThis.window
  const originalDocument = globalThis.document
  const originalHTMLElement = globalThis.HTMLElement
  globalThis.HTMLElement = class HTMLElement {}
  globalThis.window = { matchMedia: () => ({ matches: false }),
    requestAnimationFrame(callback) {
      callback()
      return 1
    },
    cancelAnimationFrame() {},
  }
  globalThis.document = {
    activeElement: null,
    getElementById() {
      return { closest() { return null }, scrollIntoView() {} }
    },
  }

  try {
    let view = hookHarness.render(mounted.RegistrationApplication, props)
    let shell = findMountedRegistrationElement(
      view,
      (node) => node.type === mounted.RegistrationApplicationShell,
      "registration application shell before manager detail",
    )
    assert.equal(mountedRegistrationWorkflowReadout(shell.props.subjectNavigation), "이전 기록 · 정보 확인 필요")

    hookHarness.flushEffects()
    await flushMountedRegistrationWork()
    view = hookHarness.render(mounted.RegistrationApplication, props)
    shell = findMountedRegistrationElement(
      view,
      (node) => node.type === mounted.RegistrationApplicationShell,
      "registration application shell",
    )
    assert.equal(mountedRegistrationWorkflowReadout(shell.props.subjectNavigation), "청강 신청")
    const booking = findMountedRegistrationElement(shell.props.observation,
      (node) => node.type === mounted.RegistrationObservationEditor, "fact-owned observation booking")
    assert.equal(booking.props.trackId, trackId)
    assert.equal(booking.props.workflowRevision, 5)
    assert.equal(booking.props.detail.currentObservation.observationId, managerDetail.currentObservation.observationId)
    assert.deepEqual(withdrawalCalls, [])
    assert.deepEqual(genericStatusCalls, [])
    assert.deepEqual(reloadCalls, [])
  } finally {
    hookHarness.cleanup()
    globalThis.window = originalWindow
    globalThis.document = originalDocument
    globalThis.HTMLElement = originalHTMLElement
  }
})

test("mounted consultation result never starts an observation or sends without an explicit action", async () => {
  const taskId = "76700000-0000-4000-8000-000000000001"
  const trackId = "76700000-0000-4000-8000-000000000002"
  const directorId = "76700000-0000-4000-8000-000000000003"
  const enterCalls = []
  const genericStatusCalls = []
  const reloadCalls = []
  const notificationCalls = []
  const managerDetail = {
    track: {
      trackId,
      taskId,
      subject: "수학",
      workflowStatus: "consultation_completed",
      workflowRevision: 6,
      observationReturnWorkflowStatus: null,
      directorProfileId: directorId,
    },
    currentObservation: null,
    latestEnrollmentDecisionObservationId: null,
    latestDecisionObservation: null,
    attempts: [],
    classes: [],
  }
  const warnings = []
  const hookHarness = createRegistrationEditorHookHarness()
  const mounted = await loadMountedRegistrationApplication({
    hookHarness,
    loadManagerDetail: async () => managerDetail,
    loadFeedback: async () => null,
    enterObservation: async (input) => {
      enterCalls.push(input)
      return { changed: true }
    },
    setWorkflowStatus: async (input) => genericStatusCalls.push(input),
    workflowStatusOptions: () => [
      { value: "consultation_completed", label: "상담 완료" },
      { value: "waiting_next_opening", label: "다음 개강 알림" },
    ],
    canStartObservation: (track) => track.workflowStatus === "consultation_completed",
    notificationReadiness: { ready: true, eventKey: "registration.consultation_completed", missingFields: [] },
    notificationCalls,
  })
  const props = {
    task: { id: taskId, title: "수학 등록", studentName: "합성인물06", type: "registration" },
    detail: {
      task: { id: taskId, title: "수학 등록", studentName: "합성인물06", registration: null },
      commonRevision: 1,
      tracks: [{
        id: trackId,
        taskId,
        subject: "수학",
        status: "consultation_waiting",
        workflowStatus: "consultation_completed",
        workflowRevision: 6,
        directorProfileId: directorId,
        observationAttemptCount: 0,
        observationCurrentId: null,
        observationSummaryVisible: true,
        migrationReviewRequired: false,
        legacy: false,
        waitingKind: null,
      }],
      appointments: [],
      levelTests: [],
      consultations: [{
        id: "76700000-0000-4000-8000-000000000004",
        trackId, mode: "phone", status: "completed", directorProfileId: directorId,
        outcome: "undecided", note: "합성 상담 결과", createdAt: "2026-08-13T10:00:00Z",
      }],
      enrollments: [],
      admissionBatches: [],
      admissionApplicationMessageStatus: "not_sent",
      admissionApplicationMessageClaimActive: false,
      admissionApplicationMessageId: null,
    },
    focusTrackId: trackId,
    viewerId: directorId,
    viewerRole: "admin",
    onFocusTrack: () => undefined,
    onReload: async (preferredTrackId) => reloadCalls.push(preferredTrackId),
    onWarning: (message) => warnings.push(message),
    subjectCapabilities: [],
    customerMessageClient: {},
    observationRuntime: { available: true, runtimeVersion: 1 },
    notificationToken: "fixture-admin-token",
    closeAction: null,
  }
  const originalWindow = globalThis.window
  const originalDocument = globalThis.document
  const originalHTMLElement = globalThis.HTMLElement
  globalThis.HTMLElement = class HTMLElement {}
  globalThis.window = { matchMedia: () => ({ matches: false }), requestAnimationFrame(callback) { callback(); return 1 }, cancelAnimationFrame() {} }
  globalThis.document = { activeElement: null, getElementById() { return { closest() { return null }, scrollIntoView() {} } } }

  try {
    let view = hookHarness.render(mounted.RegistrationApplication, props)
    hookHarness.flushEffects()
    await flushMountedRegistrationWork()
    view = hookHarness.render(mounted.RegistrationApplication, props)
    const shell = findMountedRegistrationElement(view, (node) => node.type === mounted.RegistrationApplicationShell, "registration application shell")
    assert.equal(mountedRegistrationWorkflowReadout(shell.props.subjectNavigation), "상담 완료")
    assert.deepEqual(enterCalls, [], "displaying a completed consultation must not open an observation")
    assert.deepEqual(genericStatusCalls, [], "displaying a completed consultation must not write a generic stage")
    assert.deepEqual(reloadCalls, [])
    assert.deepEqual(warnings, [])
    assert.deepEqual(notificationCalls, [], "displaying saved facts neither prepares nor dispatches an alert")
    const management = findMountedRegistrationElement(shell.props.sectionActions.consultation_result, (node) => node.type === mounted.RegistrationManagementNotificationActions, "explicit management preview belongs to consultation result")
    assert.equal(findMountedRegistrationElements([shell.props.subjectNavigation, shell.props.sectionActions.consultation], (node) => node.type === mounted.RegistrationManagementNotificationActions).length, 0)
    assert.equal(findMountedRegistrationElements(shell.props.subjectNavigation, (node) => node.type === mounted.RegistrationVisitCancellationActions).length, 0)
    assert.equal(findMountedRegistrationElements(shell.props.sectionActions.consultation, (node) => node.type === mounted.RegistrationVisitCancellationActions).length, 1)
    assert.equal(management.props.trackId, trackId)
    assert.equal(management.props.workflowRevision, 6)
    assert.equal(management.props.viewerId, directorId)
    assert.equal(management.props.sessionToken, props.notificationToken)
  } finally {
    hookHarness.cleanup()
    globalThis.window = originalWindow
    globalThis.document = originalDocument
    globalThis.HTMLElement = originalHTMLElement
  }
})

test("mounted teacher registration detail keeps every mutation surface read-only", async () => {
  const taskId = "76750000-0000-4000-8000-000000000001"
  const trackId = "76750000-0000-4000-8000-000000000002"
  const teacherId = "76750000-0000-4000-8000-000000000003"
  const statusCalls = []
  const reloadCalls = []
  const hookHarness = createRegistrationEditorHookHarness()
  const mounted = await loadMountedRegistrationApplication({
    hookHarness,
    setWorkflowStatus: async (input) => statusCalls.push(input),
    notificationReadiness: { ready: true, eventKey: "registration.case_created", missingFields: [] },
    workflowStatusOptions: () => [
      { value: "consultation_requested", label: "상담 신청" },
      { value: "waiting_next_opening", label: "다음 개강 알림 요청" },
    ],
  })
  const props = {
    task: { id: taskId, title: "교사 읽기 전용 등록", studentName: "합성인물06", type: "registration" },
    detail: {
      task: {
        id: taskId,
        title: "교사 읽기 전용 등록",
        studentName: "합성인물06",
        registration: { schoolGrade: "중2", inquiryAt: "2026-09-01T10:00:00+09:00" },
      },
      commonRevision: 1,
      tracks: [{
        id: trackId,
        taskId,
        subject: "영어",
        status: "consultation_waiting",
        workflowStatus: "consultation_requested",
        workflowRevision: 2,
        directorProfileId: teacherId,
        observationAttemptCount: 0,
        observationCurrentId: null,
        observationSummaryVisible: false,
        migrationReviewRequired: false,
        legacy: false,
        waitingKind: null,
      }],
      appointments: [],
      levelTests: [],
      consultations: [],
      enrollments: [],
      admissionBatches: [],
      admissionApplicationMessageStatus: "not_sent",
      admissionApplicationMessageClaimActive: false,
      admissionApplicationMessageId: null,
    },
    focusTrackId: trackId,
    viewerId: teacherId,
    viewerRole: "teacher",
    onFocusTrack: () => undefined,
    onReload: async (preferredTrackId) => reloadCalls.push(preferredTrackId),
    onWarning: () => undefined,
    subjectCapabilities: [],
    customerMessageClient: {},
    observationRuntime: { available: true, runtimeVersion: 1 },
    notificationToken: "teacher-must-not-send",
    closeAction: null,
  }
  const originalWindow = globalThis.window
  const originalDocument = globalThis.document
  const originalHTMLElement = globalThis.HTMLElement
  globalThis.HTMLElement = class HTMLElement {}
  globalThis.window = { matchMedia: () => ({ matches: false }), requestAnimationFrame(callback) { callback(); return 1 }, cancelAnimationFrame() {} }
  globalThis.document = { activeElement: null, getElementById() { return { closest() { return null }, scrollIntoView() {} } } }

  try {
    const view = hookHarness.render(mounted.RegistrationApplication, props)
    const shell = findMountedRegistrationElement(
      view,
      (node) => node.type === mounted.RegistrationApplicationShell,
      "teacher read-only registration application shell",
    )
    assert.equal(mountedRegistrationWorkflowReadout(shell.props.subjectNavigation), "이전 기록 · 정보 확인 필요")
    for (const section of ["inquiry", "level_test", "consultation", "waiting", "observation", "registration", "admission"]) {
      assert.equal(shell.props.sectionStates[section].editable, false, `${section} must be read-only`)
    }
    assert.equal(findMountedRegistrationElements([shell.props.subjectNavigation, ...Object.values(shell.props.sectionActions || {})], (node) => node.type === mounted.RegistrationManagementNotificationActions).length, 0)
    assert.equal(findMountedRegistrationElements([shell.props.subjectNavigation, ...Object.values(shell.props.sectionActions || {})], (node) => node.type === mounted.RegistrationVisitCancellationActions).length, 0)
    assert.equal(findMountedRegistrationElements(shell.props.historyAction, (node) => node.type === mounted.RegistrationCustomerMessageCaseHistory).length, 0)

    await flushMountedRegistrationWork()
    assert.deepEqual(statusCalls, [])
    assert.deepEqual(reloadCalls, [])
  } finally {
    hookHarness.cleanup()
    globalThis.window = originalWindow
    globalThis.document = originalDocument
    globalThis.HTMLElement = originalHTMLElement
  }
})

test("mounted pre-observation detail exposes an empty booking table independently of status", async () => {
  const taskId = "76800000-0000-4000-8000-000000000001"
  const trackId = "76800000-0000-4000-8000-000000000002"
  const directorId = "76800000-0000-4000-8000-000000000003"
  const managerDetail = {
    track: {
      trackId,
      taskId,
      subject: "영어",
      workflowStatus: "consultation_requested",
      workflowRevision: 1,
      observationReturnWorkflowStatus: null,
      directorProfileId: directorId,
    },
    currentObservation: null,
    latestEnrollmentDecisionObservationId: null,
    latestDecisionObservation: null,
    attempts: [],
    classes: [],
  }
  const hookHarness = createRegistrationEditorHookHarness()
  const mounted = await loadMountedRegistrationApplication({
    hookHarness,
    loadManagerDetail: async () => managerDetail,
    loadFeedback: async () => null,
  })
  const props = {
    task: { id: taskId, title: "영어 등록", studentName: "합성인물06", type: "registration" },
    detail: {
      tracks: [{
        id: trackId,
        taskId,
        subject: "영어",
        status: "consultation_waiting",
        workflowStatus: "consultation_requested",
        workflowRevision: 1,
        directorProfileId: directorId,
        observationAttemptCount: 0,
        observationSummaryVisible: true,
        migrationReviewRequired: false,
        legacy: false,
        waitingKind: null,
      }],
      task: { id: taskId, title: "영어 등록", studentName: "합성인물06", registration: null },
      commonRevision: 1,
      appointments: [],
      levelTests: [],
      consultations: [],
      enrollments: [],
      admissionBatches: [],
      admissionApplicationMessageStatus: "not_sent",
      admissionApplicationMessageClaimActive: false,
      admissionApplicationMessageId: null,
    },
    focusTrackId: trackId,
    viewerId: directorId,
    viewerRole: "admin",
    onFocusTrack: () => undefined,
    onReload: async () => undefined,
    onWarning: () => undefined,
    subjectCapabilities: [],
    customerMessageClient: {},
    observationRuntime: { available: true, runtimeVersion: 1 },
    closeAction: null,
  }
  const originalWindow = globalThis.window
  const originalDocument = globalThis.document
  const originalHTMLElement = globalThis.HTMLElement
  globalThis.HTMLElement = class HTMLElement {}
  globalThis.window = { matchMedia: () => ({ matches: false }), requestAnimationFrame(callback) { callback(); return 1 }, cancelAnimationFrame() {} }
  globalThis.document = { activeElement: null, getElementById() { return { closest() { return null }, scrollIntoView() {} } } }

  try {
    let view = hookHarness.render(mounted.RegistrationApplication, props)
    hookHarness.flushEffects()
    await flushMountedRegistrationWork()
    view = hookHarness.render(mounted.RegistrationApplication, props)
    const shell = findMountedRegistrationElement(view, (node) => node.type === mounted.RegistrationApplicationShell, "pre-observation application shell")
    assert.notEqual(shell.props.observation, undefined)
    const editor = findMountedRegistrationElement(
      shell.props.observation,
      (node) => node.type === mounted.RegistrationObservationEditor,
      "status-independent observation editor",
    )
    assert.equal(editor.props.detail, managerDetail)
  } finally {
    hookHarness.cleanup()
    globalThis.window = originalWindow
    globalThis.document = originalDocument
    globalThis.HTMLElement = originalHTMLElement
  }
})

test("mounted terminal deep links preserve exact feedback role and status rules", async (t) => {
  const taskId = "77000000-0000-4000-8000-000000000001"
  const trackId = "77000000-0000-4000-8000-000000000002"
  const directorId = "77000000-0000-4000-8000-000000000003"
  const teacherId = "77000000-0000-4000-8000-000000000013"
  const baseAttempt = {
    observationId: "77000000-0000-4000-8000-000000000004",
    taskId,
    trackId,
    appointmentId: "77000000-0000-4000-8000-000000000005",
    appointmentStatus: "completed",
    classId: "77000000-0000-4000-8000-000000000006",
    subject: "영어",
    className: "영어 심화반",
    scheduleState: "active",
    sessionDate: "2026-08-10",
    startsAt: "2026-08-10T10:00:00.000Z",
    endsAt: "2026-08-10T11:30:00.000Z",
    teacherCatalogId: "77000000-0000-4000-8000-000000000007",
    teacherProfileId: teacherId,
    teacherName: "합성인물04",
    classroomCatalogId: "77000000-0000-4000-8000-000000000008",
    classroomName: "301호",
    campus: "본관",
    textbooks: [],
    progress: "",
    bookingFactHash: "b".repeat(64),
    attendance: "attended",
    suitabilityResult: "fit",
    decisionKind: "enrollment",
    revision: 3,
    feedbackRevision: 2,
    appointmentNotificationRevision: 4,
    createdAt: "2026-08-10T00:00:00.000Z",
    updatedAt: "2026-08-10T12:00:00.000Z",
    sessionAuthority: "normalized",
    classLessonSessionId: "77000000-0000-4000-8000-000000000009",
    legacySessionKey: null,
    sessionKey: "normalized:history",
    sessionSourceRevision: 1,
    legacySessionSourceHash: null,
    sourceRevision: {
      authority: "normalized",
      sessionId: "77000000-0000-4000-8000-000000000009",
      revision: 1,
    },
  }
  const roleCases = [
    { label: "admin", viewerRole: "admin", viewerId: "77000000-0000-4000-8000-000000000010", canManageCase: true },
    { label: "staff", viewerRole: "staff", viewerId: "77000000-0000-4000-8000-000000000011", canManageCase: true },
    { label: "director", viewerRole: "teacher", viewerId: directorId, canManageCase: false },
  ]
  const originalWindow = globalThis.window
  const originalDocument = globalThis.document
  const scrolledPanelIds = []
  globalThis.window = { matchMedia: () => ({ matches: false }),
    requestAnimationFrame(callback) {
      callback()
      return 1
    },
    cancelAnimationFrame() {},
  }
  globalThis.document = {
    getElementById(id) {
      return { closest() { return null }, scrollIntoView: () => scrolledPanelIds.push(id) }
    },
  }

  async function mountTerminalHistory({ status, decisionKind, roleCase }) {
    const deepLinkedAttempt = {
      ...baseAttempt,
      status,
      appointmentStatus: status === "canceled" ? "canceled" : "completed",
      attendance: status === "canceled" ? null : status === "no_show" ? "no_show" : "attended",
      suitabilityResult: status === "canceled" || status === "no_show" ? null : "fit",
      decisionKind,
    }
    const managerDetail = {
      track: {
        trackId,
        taskId,
        subject: "영어",
        workflowStatus: "enrollment_requested",
        workflowRevision: 12,
        observationReturnWorkflowStatus: null,
        directorProfileId: directorId,
      },
      currentObservation: null,
      latestEnrollmentDecisionObservationId: null,
      latestDecisionObservation: null,
      attempts: [],
      classes: [],
    }
    let managerLoads = 0
    let feedbackLoads = 0
    const hookHarness = createRegistrationEditorHookHarness()
    const mounted = await loadMountedRegistrationApplication({
      hookHarness,
      loadManagerDetail: async () => {
        managerLoads += 1
        return managerDetail
      },
      loadFeedback: async () => {
        feedbackLoads += 1
        return {
          observationId: deepLinkedAttempt.observationId,
          status,
          decisionKind,
        }
      },
    })
    const props = {
      task: { id: taskId, title: "합성인물06 등록", studentName: "합성인물06", type: "registration" },
      detail: {
        task: { id: taskId, title: "합성인물06 등록", studentName: "합성인물06", registration: null },
        commonRevision: 1,
        tracks: [{
          id: trackId,
          taskId,
          subject: "영어",
          status: "enrollment_requested",
          workflowStatus: "enrollment_requested",
          workflowRevision: 12,
          directorProfileId: directorId,
          observationAttemptCount: 0,
          observationSummaryVisible: false,
          migrationReviewRequired: false,
          legacy: false,
          waitingKind: null,
        }],
        appointments: [],
        levelTests: [],
        consultations: [],
        enrollments: [],
        admissionBatches: [],
        admissionApplicationMessageStatus: "not_sent",
        admissionApplicationMessageClaimActive: false,
        admissionApplicationMessageId: null,
      },
      focusTrackId: trackId,
      viewerId: roleCase.viewerId,
      viewerRole: roleCase.viewerRole,
      onFocusTrack: () => undefined,
      onReload: async () => undefined,
      onWarning: () => undefined,
      subjectCapabilities: [],
      customerMessageClient: {},
      observationRuntime: { available: true, runtimeVersion: 1 },
      deepLinkedAttempt,
      closeAction: null,
    }
    try {
      let view = hookHarness.render(mounted.RegistrationApplication, props)
      hookHarness.flushEffects()
      await flushMountedRegistrationWork()
      view = hookHarness.render(mounted.RegistrationApplication, props)
      const shell = findMountedRegistrationElement(
        view,
        (node) => node.type === mounted.RegistrationApplicationShell,
        "registration application shell",
      )
      assert.notEqual(shell.props.observation, undefined, `${roleCase.label}:${status} keeps the observation section mounted`)
      if (!roleCase.canManageCase) {
        assert.equal(shell.props.observation, null)
        assert.match(shell.props.sectionStates.observation.lockReason, /권한/u)
        assert.equal(managerLoads, 0)
        assert.equal(feedbackLoads, 0)
        return null
      }
      const editor = findMountedRegistrationElement(
        shell.props.observation,
        (node) => node.type === mounted.RegistrationObservationEditor,
        "historical observation editor",
      )
      assert.equal(editor.props.deepLinkedAttempt, deepLinkedAttempt)
      assert.equal(
        typeof editor.props.onOpenCustomerMessage,
        roleCase.canManageCase ? "function" : "undefined",
        `${roleCase.label}:${status} observation customer-message ownership`,
      )
      const feedbackPanel = findMountedRegistrationElement(
        shell.props.observationResult,
        (node) => node.type === mounted.RegistrationObservationFeedbackPanel,
        "historical feedback in its result section",
      )
      assert.equal(findMountedRegistrationElements([shell.props.observation, shell.props.observationResult],
        (node) => node.type === mounted.RegistrationObservationCompletion).length, 0,
        "historical targets cannot mount a live completion writer")
      assert.equal(managerLoads, 1)
      assert.equal(feedbackLoads, 1)
      return feedbackPanel.props
    } finally {
      hookHarness.cleanup()
    }
  }

  try {
    await t.test("completed decisions keep read-only history without reopening feedback input", async () => {
      for (const roleCase of roleCases) {
        const feedback = await mountTerminalHistory({ status: "completed", decisionKind: "enrollment", roleCase })
        if (!roleCase.canManageCase) {
          assert.equal(feedback, null)
          continue
        }
        assert.equal("canRecordAttendance" in feedback, false)
        assert.equal("canEditFeedback" in feedback, false, roleCase.label)
        assert.equal("canDecide" in feedback, false, roleCase.label)
      }
    })

    await t.test("undecided completed and no-show attempts preserve history with no confirmation mutations", async () => {
      for (const status of ["completed", "no_show"]) {
        for (const roleCase of roleCases) {
          const feedback = await mountTerminalHistory({ status, decisionKind: null, roleCase })
          if (!roleCase.canManageCase) {
            assert.equal(feedback, null)
            continue
          }
          assert.equal("canRecordAttendance" in feedback, false)
          assert.equal("canEditFeedback" in feedback, false, `${roleCase.label}:${status}`)
          assert.equal("canDecide" in feedback, false, `${roleCase.label}:${status}`)
          assert.equal("actions" in feedback, false)
          assert.equal("onSaved" in feedback, false)
        }
      }
    })

    await t.test("canceled attempts keep every feedback action closed", async () => {
      for (const roleCase of roleCases) {
        const feedback = await mountTerminalHistory({ status: "canceled", decisionKind: null, roleCase })
        if (!roleCase.canManageCase) {
          assert.equal(feedback, null)
          continue
        }
        assert.equal("canRecordAttendance" in feedback, false)
        assert.equal("canEditFeedback" in feedback, false, roleCase.label)
        assert.equal("canDecide" in feedback, false, roleCase.label)
      }
    })
  } finally {
    globalThis.window = originalWindow
    globalThis.document = originalDocument
  }
})

test("mounted observation child loads reject A-B-A and passive overwrites", async (t) => {
  const taskId = "78000000-0000-4000-8000-000000000001"
  const trackA = "78000000-0000-4000-8000-000000000002"
  const trackB = "78000000-0000-4000-8000-000000000003"
  const observationId = "78000000-0000-4000-8000-000000000004"
  const directorId = "78000000-0000-4000-8000-000000000005"
  const originalWindow = globalThis.window
  const originalDocument = globalThis.document
  globalThis.window = { matchMedia: () => ({ matches: false }),
    requestAnimationFrame(callback) {
      callback()
      return 1
    },
    cancelAnimationFrame() {},
  }
  globalThis.document = {
    getElementById() {
      return { closest() { return null }, scrollIntoView() {} }
    },
  }

  const track = (id, subject) => ({
    id,
    taskId,
    subject,
    status: "observation_completed",
    workflowStatus: "observation_completed",
    workflowRevision: 12,
    directorProfileId: directorId,
    observationAttemptCount: 1,
    observationSummaryVisible: true,
    migrationReviewRequired: false,
    legacy: false,
    waitingKind: null,
  })
  const tracks = [track(trackA, "영어"), track(trackB, "수학")]
  const applicationProps = (focusTrackId, observationRuntime = { available: true, runtimeVersion: 1 }) => ({
    task: { id: taskId, title: "합성인물06 등록", studentName: "합성인물06", type: "registration" },
    detail: {
      task: { id: taskId, title: "합성인물06 등록", studentName: "합성인물06", registration: null },
      commonRevision: 1,
      tracks,
      appointments: [],
      levelTests: [],
      consultations: [],
      enrollments: [],
      admissionBatches: [],
      admissionApplicationMessageStatus: "not_sent",
      admissionApplicationMessageClaimActive: false,
      admissionApplicationMessageId: null,
    },
    focusTrackId,
    viewerId: "78000000-0000-4000-8000-000000000006",
    viewerRole: "admin",
    onFocusTrack: () => undefined,
    onReload: async () => undefined,
    onWarning: () => undefined,
    subjectCapabilities: [],
    customerMessageClient: {},
    observationRuntime,
    deepLinkedAttempt: null,
    closeAction: null,
  })
  const managerDetail = (trackId, marker, currentObservation = null) => ({
    marker,
    track: {
      trackId,
      taskId,
      subject: trackId === trackA ? "영어" : "수학",
      workflowStatus: "observation_completed",
      workflowRevision: 12,
      observationReturnWorkflowStatus: null,
      directorProfileId: directorId,
    },
    currentObservation,
    latestEnrollmentDecisionObservationId: null,
    latestDecisionObservation: null,
    attempts: currentObservation ? [currentObservation] : [],
    classes: [],
  })
  const currentObservation = {
    observationId,
    taskId,
    trackId: trackA,
    teacherProfileId: "78000000-0000-4000-8000-000000000007",
    status: "completed",
    decisionKind: null,
  }
  const findEditor = (view, mounted) => {
    const shell = findMountedRegistrationElement(
      view,
      (node) => node.type === mounted.RegistrationApplicationShell,
      "registration application shell",
    )
    return findMountedRegistrationElement(
      shell.props.observation,
      (node) => node.type === mounted.RegistrationObservationEditor,
      "observation editor",
    )
  }
  const findFeedback = (view, mounted) => {
    const shell = findMountedRegistrationElement(view,
      (node) => node.type === mounted.RegistrationApplicationShell, "registration application shell")
    return findMountedRegistrationElement(
      shell.props.observationResult,
      (node) => node.type === mounted.RegistrationObservationFeedbackPanel,
      "observation feedback panel",
    )
  }

  try {
    await t.test("manager detail commits only the newest A-B-A request", async () => {
      const managerRequests = []
      const hookHarness = createRegistrationEditorHookHarness()
      const mounted = await loadMountedRegistrationApplication({
        hookHarness,
        loadManagerDetail: (_client, { trackId }) => {
          const deferred = createControlledPromise()
          managerRequests.push({ trackId, deferred })
          return deferred.promise
        },
        loadFeedback: async () => {
          throw new Error("feedback should stay unmounted without an observation")
        },
      })
      try {
        for (const focusTrackId of [trackA, trackB, trackA]) {
          hookHarness.render(mounted.RegistrationApplication, applicationProps(focusTrackId))
          hookHarness.flushEffects()
        }
        assert.deepEqual(managerRequests.map((request) => request.trackId), [trackA, trackB, trackA])
        managerRequests[2].deferred.resolve(managerDetail(trackA, "A-newest"))
        await flushMountedRegistrationWork()
        let view = hookHarness.render(mounted.RegistrationApplication, applicationProps(trackA))
        hookHarness.flushEffects()
        assert.equal(findEditor(view, mounted).props.detail.marker, "A-newest")

        managerRequests[0].deferred.resolve(managerDetail(trackA, "A-stale"))
        managerRequests[1].deferred.resolve(managerDetail(trackB, "B-stale"))
        await flushMountedRegistrationWork()
        view = hookHarness.render(mounted.RegistrationApplication, applicationProps(trackA))
        hookHarness.flushEffects()
        assert.equal(findEditor(view, mounted).props.detail.marker, "A-newest")
      } finally {
        hookHarness.cleanup()
      }
    })

    await t.test("late first-visit mutation cannot take the manager read after A-B-A with the same revision", async () => {
      const requests = []
      const hookHarness = createRegistrationEditorHookHarness()
      const mounted = await loadMountedRegistrationApplication({
        hookHarness,
        loadManagerDetail: (_client, {trackId}) => {
          const deferred = createControlledPromise()
          requests.push({trackId,deferred})
          return deferred.promise
        },
        loadFeedback: async () => {throw new Error("unexpected feedback request")},
      })
      const render = (trackId) => {
        const view = hookHarness.render(mounted.RegistrationApplication, applicationProps(trackId))
        hookHarness.flushEffects()
        return view
      }
      try {
        render(trackA)
        requests[0].deferred.resolve(managerDetail(trackA,"first A"))
        await flushMountedRegistrationWork()
        const completeFirstA = findEditor(render(trackA),mounted).props.onSaved

        render(trackB)
        render(trackA)
        assert.deepEqual(requests.map(request => request.trackId),[trackA,trackB,trackA])
        const late = completeFirstA({operation:"cancel",workflowStatus:"observation_completed",workflowRevision:12})
        assert.equal(requests.length,3,"first A must not displace the second A's manager read")
        await late

        requests[2].deferred.resolve(managerDetail(trackA,"second A"))
        requests[1].deferred.resolve(managerDetail(trackB,"late B"))
        await flushMountedRegistrationWork()
        const currentEditor = findEditor(render(trackA),mounted)
        assert.equal(currentEditor.props.detail.marker,"second A")
        assert.equal(currentEditor.props.detail.track.workflowRevision,12)

        hookHarness.cleanupLayoutEffects()
        let afterUnmount
        await Promise.resolve().then(() => {
          afterUnmount = currentEditor.props.onSaved({operation:"cancel",workflowStatus:"observation_completed",workflowRevision:12})
        })
        assert.equal(requests.length,3,"unmount retires the editor's mutation completion scope")
        await afterUnmount
      } finally {
        hookHarness.cleanup()
      }
    })

    await t.test("uncommitted track render does not retire the visible editor", async () => {
      const requests = []
      const hookHarness = createRegistrationEditorHookHarness()
      const mounted = await loadMountedRegistrationApplication({
        hookHarness,
        loadManagerDetail: async (_client,{trackId}) => {
          requests.push(trackId)
          return managerDetail(trackId,"committed")
        },
        loadFeedback: async () => {throw new Error("unexpected feedback request")},
      })
      try {
        hookHarness.render(mounted.RegistrationApplication,applicationProps(trackA))
        hookHarness.flushEffects()
        await flushMountedRegistrationWork()
        const visibleA = findEditor(hookHarness.render(mounted.RegistrationApplication,applicationProps(trackA)),mounted)
        hookHarness.flushEffects()

        // Like a suspended render, B renders but never runs its commit effects.
        hookHarness.render(mounted.RegistrationApplication,applicationProps(trackB))
        await visibleA.props.onSaved({operation:"cancel",workflowStatus:"observation_completed",workflowRevision:12})
        assert.deepEqual(requests,[trackA,trackA])
      } finally {
        hookHarness.cleanup()
      }
    })

    await t.test("revealing the same case revision restarts a hidden manager read", async () => {
      const requests = []
      const hookHarness = createRegistrationEditorHookHarness()
      const mounted = await loadMountedRegistrationApplication({
        hookHarness,
        loadManagerDetail: (_client,{trackId}) => {
          const deferred = createControlledPromise()
          requests.push({trackId,deferred})
          return deferred.promise
        },
        loadFeedback: async () => {throw new Error("unexpected feedback request")},
      })
      const render = () => {
        const view = hookHarness.render(mounted.RegistrationApplication,applicationProps(trackA))
        hookHarness.flushEffects()
        return view
      }
      try {
        render()
        assert.equal(requests.length,1)
        hookHarness.cleanupLayoutEffects()
        // Suspense reconnects layout effects without dependency changes;
        // passive effects are still mounted and must not be restarted here.
        hookHarness.revealLayoutEffects()
        assert.deepEqual(requests.map(request=>request.trackId),[trackA,trackA])
        requests[0].deferred.resolve(managerDetail(trackA,"before it was hidden"))
        await flushMountedRegistrationWork()
        assert.throws(()=>findEditor(render(),mounted),/observation editor/)
        requests[1].deferred.resolve(managerDetail(trackA,"after reveal"))
        await flushMountedRegistrationWork()
        assert.equal(findEditor(render(),mounted).props.detail.marker,"after reveal")
        assert.equal(requests.length,2)
      } finally {
        hookHarness.cleanup()
      }
    })

    await t.test("same-track consultation promotion refreshes manager detail without reopening", async () => {
      const requests = []
      const reloads = []
      const hookHarness = createRegistrationEditorHookHarness()
      const mounted = await loadMountedRegistrationApplication({
        hookHarness,
        loadManagerDetail: (_client, {trackId}) => {
          const deferred = createControlledPromise()
          requests.push({trackId, deferred})
          return deferred.promise
        },
        loadFeedback: async () => {throw new Error("unexpected feedback request")},
      })
      const props = (workflowStatus, workflowRevision) => {
        const mount = applicationProps(trackA)
        return {...mount, detail:{...mount.detail, tracks:[{...tracks[0],workflowStatus,workflowRevision}]},
          onReload: async (id) => { reloads.push(id) }}
      }
      const detail = (workflowStatus, workflowRevision) => {
        const data = managerDetail(trackA, workflowStatus)
        return {...data, track:{...data.track, workflowStatus, workflowRevision}}
      }
      const render = (workflowStatus, workflowRevision) => {
        const view = hookHarness.render(mounted.RegistrationApplication, props(workflowStatus, workflowRevision))
        hookHarness.flushEffects()
        return view
      }
      try {
        render("consultation_completed",5)
        assert.equal(requests.length,1)
        requests[0].deferred.resolve(detail("consultation_completed",5))
        await flushMountedRegistrationWork()
        let view = render("consultation_completed",5)
        assert.equal(findEditor(view,mounted).props.detail.track.workflowRevision,5)
        const onOldCancellation = findEditor(view,mounted).props.onSaved

        view = render("observation_booking_pending",6)
        assert.equal(requests.length,2)
        const stale = findEditor(view,mounted).props
        assert.equal(stale.workflowRevision,6)
        assert.equal(stale.detail.track.workflowRevision,5)

        const delayedCancellation = onOldCancellation({operation:"cancel",workflowStatus:"consultation_completed",workflowRevision:5})
        assert.equal(requests.length,2, "late cancellation must not start a manager read or replace its owner")
        await delayedCancellation
        assert.deepEqual(reloads,[])
        requests[1].deferred.resolve(detail("observation_booking_pending",6))
        await flushMountedRegistrationWork()
        view = render("observation_booking_pending",6)
        assert.equal(findEditor(view,mounted).props.detail.track.workflowRevision,6)
        assert.equal(requests.length,2)
        await findEditor(view,mounted).props.onSaved({operation:"book",workflowStatus:"observation_requested",workflowRevision:7})
        assert.deepEqual(reloads,[trackA])
        assert.equal(requests.length,2)
        render("observation_requested",7)
        assert.equal(requests.length,3)
      } finally {
        hookHarness.cleanup()
      }
    })

    await t.test("historic feedback commits only the newest A-B-A read and exposes no write callbacks", async () => {
      const requests = []
      const hookHarness = createRegistrationEditorHookHarness()
      const mounted = await loadMountedRegistrationApplication({
        hookHarness,
        loadManagerDetail: async (_client, { trackId }) => managerDetail(trackId, trackId, { ...currentObservation, trackId }),
        loadFeedback: (_client, requestedObservationId) => {
          const deferred = createControlledPromise()
          requests.push({ observationId: requestedObservationId, deferred })
          return deferred.promise
        },
      })
      try {
        for (const focusTrackId of [trackA, trackB, trackA]) {
          hookHarness.render(mounted.RegistrationApplication, applicationProps(focusTrackId))
          hookHarness.flushEffects()
          await flushMountedRegistrationWork()
          hookHarness.render(mounted.RegistrationApplication, applicationProps(focusTrackId))
          hookHarness.flushEffects()
        }
        assert.equal(requests.length, 3)
        requests[2].deferred.resolve({ observationId, status: "completed", marker: "latest-history" })
        await flushMountedRegistrationWork()
        let view = hookHarness.render(mounted.RegistrationApplication, applicationProps(trackA))
        hookHarness.flushEffects()
        assert.equal(findFeedback(view, mounted).props.detail.marker, "latest-history")
        assert.deepEqual(Object.keys(findFeedback(view, mounted).props), ["detail"])
        requests[0].deferred.resolve({ observationId, status: "completed", marker: "stale-A-history" })
        requests[1].deferred.resolve({ observationId, status: "completed", marker: "stale-B-history" })
        await flushMountedRegistrationWork()
        view = hookHarness.render(mounted.RegistrationApplication, applicationProps(trackA))
        hookHarness.flushEffects()
        assert.equal(findFeedback(view, mounted).props.detail.marker, "latest-history")
      } finally {
        hookHarness.cleanup()
      }
    })
  } finally {
    globalThis.window = originalWindow
    globalThis.document = originalDocument
  }
})

test("canonical consultation persists only an explicit eligible director under the opened subject and revision", async () => {
  const editor = await readRegistrationApplicationSource()
  const workspace = await readWorkspaceSource()
  const director = sourceBetween(editor, "export const RegistrationTrackDirectorSection", "const REGISTRATION_HISTORY_DATE_FORMATTER")
  const manualSave = sourceBetween(director, "async function saveApplication", "useImperativeHandle(ref")

  assert.doesNotMatch(director, /resolveRegistrationTrackDirectorDefaults/)
  assert.match(editor, /permissions\.canManage/)
  assert.match(director, /const canEdit = permissions\.canManage && !applicationLocked/)
  assert.match(director, /const selectedDirectorIsAvailable = Boolean\(directorProfileId\)[\s\S]*?availableDirectors\.some\(\(profile\) => profile\.id === directorProfileId\)/)
  assert.match(director, /const ready = canEdit && selectedDirectorIsAvailable && !manualDirectorConflictAttempt && !refreshPending/)
  assert.match(manualSave, /if \(!ready \|\| savingManual \|\| \(consultation && consultation\.trackId !== track\.id\)\) return false/)
  assert.match(manualSave, /trackId: track\.id, mode, directorProfileId,\s*\.\.\.\(visit \? \{ visit \} : \{\}\),\s*expectedWorkflowRevision: track\.workflowRevision,\s*expectedDirectorProfileId: track\.directorProfileId,\s*expectedConsultationId: consultation\?\.id \?\? null,\s*expectedConsultationUpdatedAt: consultation\?\.updatedAt \?\? null/)
  assert.match(manualSave, /saveRegistrationConsultationApplication\(\{ \.\.\.request, requestKey \}\)/)
  assert.doesNotMatch(manualSave, /assignRegistrationTrackDirector|directorProfileId \|\| null|setRegistrationWorkflowStatus/)
  assert.match(director, /\{ value: "", label: "미지정" \}/)
  assert.doesNotMatch(director, /applyAutomaticDefaults|automaticActions|automaticSaving|clear_default/)
  assert.match(workspace, /directorCatalogStatus=/)
  assert.match(workspace, /registrationOptionsLoading\s*\?\s*"loading"/)
  assert.match(workspace, /teacherOptions=\{data\?\.teachers/)
  assert.match(workspace, /selectedRegistrationTrackIdRef\.current = selectedRegistrationTrackId/)
  assert.match(workspace, /preferredTrackId \|\| selectedRegistrationTrackIdRef\.current/)

  assert.doesNotMatch(editor, /advanceRegistrationAutomaticSavingGeneration|shouldSettleRegistrationAutomaticSavingGeneration/)
  assert.match(workspace, /registrationOptionsLoadGenerationRef\.current !== loadGeneration[\s\S]*?return false/)
  assert.match(workspace, /setRegistrationOptionsLoading\(false\)[\s\S]*?return enrichmentData\.directorCatalogStatus === "authoritative"/)
})

test("common information conflicts retain the attempted draft when latest-data reload fails", async () => {
  const [application, inquiry] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-inquiry-section.tsx", import.meta.url), "utf8"),
  ])
  const editor = sourceBetween(inquiry, "export function RegistrationInquiryEditor", "export type RegistrationApplicationInquirySectionProps")
  const saveInquiry = sourceBetween(application, "async function saveInquiry", "function handleSubjectTabChange")
  const conflict = sourceBetween(editor, 'outcome === "conflict"', '} else if (outcome === "saved") {')
  const retry = sourceBetween(editor, "async function retryConflictRefresh", "async function retryRefresh")

  assert.match(inquiry, /type RegistrationInquirySaveOutcome|Promise<RegistrationInquirySaveOutcome>/)
  assert.match(editor, /const outcome = await onSave\(payloadDraft, requestKey\)[\s\S]*?requestKeysRef\.current\.delete/)
  assert.ok(conflict.indexOf("beginRegistrationConflictComparison") < conflict.indexOf("await onReload"))
  assert.match(conflict, /setConflictAttempt\(comparison\)/)
  assert.match(conflict, /settleRegistrationConflictComparison\(comparison, \{ succeeded: false/)
  assert.match(editor, /conflictAttempt\.latestReady/)
  assert.match(retry, /await onReload\(\)/)
  assert.doesNotMatch(retry, /onSave/)
  assert.match(saveInquiry, /registration_common_revision_conflict[\s\S]*?registration_subjects_conflict[\s\S]*?return "conflict"/)
  assert.match(saveInquiry, /return "conflict"[\s\S]*?rejectedWrites\.length === 2[\s\S]*?await onReload\(\)[\s\S]*?return "partial"/)
})

test("canonical registration mutation closures fail closed outside management roles", async () => {
  const [application, managementActions] = await Promise.all([
    readRegistrationApplicationSource(),
    readFile(new URL("../src/features/tasks/registration-management-notification-actions.tsx", import.meta.url), "utf8"),
  ])
  const consultationSave = sourceBetween(application, "async function saveConsultationApplication", "async function confirmVisitToPhoneSwitch")
  const managementNotification = sourceBetween(managementActions, "async function send()", "  return <div")
  const managementPreview = sourceBetween(managementActions, "async function loadPreview()", "async function send()")
  const saveInquiry = sourceBetween(application, "async function saveInquiry", "function handleSubjectTabChange")

  const workflowStatusChange = sourceBetween(application, "async function changeWorkflowStatus", "const subjectPanelIdsByTrackId")
  assert.match(workflowStatusChange, /if \(!canManageCase\) return/)
  assert.match(application, /const canManageAppointments = canManageCase && scheduledAppointmentWindowComplete/)
  assert.match(application, /const applicationEditable = canManageAppointments && !resultInProgress/)
  assert.match(application, /const applicationReady = applicationEditable && Boolean\(activeTrackId && consultationReadyByTrackId\[activeTrackId\]\)/)
  assert.match(consultationSave, /if \(!applicationReady \|\| !applicationDirty[\s\S]*?\) return/)
  assert.doesNotMatch(consultationSave, /ensureRegistrationWorkflowNotification|dispatchRegistrationManagement|previewService\.confirm|\bsend\(/)
  assert.doesNotMatch(saveInquiry, /ensureRegistrationWorkflowNotification|dispatchRegistrationManagement|previewService\.confirm|\bsend\(/)
  assert.match(application, /canManageCase && activeGenericTrack && notificationReadiness\.eventKey \? \([\s\S]*?<RegistrationManagementNotificationActions/)
  assert.match(managementNotification, /if \(!preview\?\.canSend \|\| inFlight\.current \|\| currentGuards\.current\.disabled\) return/)
  assert.match(managementNotification, /currentGuards\.current\.hasUnsavedChanges\(\)[\s\S]*?return[\s\S]*?inFlight\.current = true/)
  assert.match(managementNotification, /requestKeys\.current\.get\(preview\.previewChecksum\)[\s\S]*?requestKeys\.current\.set/)
  assert.match(managementNotification, /await previewService\.confirm\(preview, requestKey\)[\s\S]*?if \(!mounted\.current\) return[\s\S]*?currentGuards\.current\.disabled \|\| currentGuards\.current\.hasUnsavedChanges\(\)[\s\S]*?return[\s\S]*?await dispatch\(sourceEventIds, sessionToken\)/)
  assert.match(managementActions, /key=\{`\$\{props\.trackId\}:\$\{props\.workflowRevision\}:\$\{props\.viewerId\}:\$\{props\.sessionToken\}`\}/)
  assert.match(managementActions, /onClick=\{\(\) => void send\(\)\}/)
  assert.doesNotMatch(managementPreview, /previewService\.confirm|\bdispatch\(/)
  assert.match(saveInquiry, /if \(!canManageCase\) throw new Error\("등록 정보를 수정할 권한이 없습니다\."\)/)
})

test("bounded execution windows leave inquiry facts editable and lock only incomplete process collections", async () => {
  const application = await readRegistrationApplicationSource()
  const subjectNavigation = sourceBetween(
    application,
    "subjectNavigation={(\n",
    "      progress={activeGenericTrack",
  )
  const enrollmentAction = sourceBetween(
    application,
    'if (section === "placement" && placementMode === "registration") {',
    "    return null",
  )

  assert.match(application, /const scheduledAppointmentWindowComplete = !detail\.collectionWindows\s*\|\| detail\.collectionWindows\.scheduledAppointments\.overflow === false/)
  assert.match(application, /const currentEnrollmentWindowComplete = !detail\.collectionWindows\s*\|\| detail\.collectionWindows\.currentEnrollments\.overflow === false/)
  assert.match(application, /const canManageAppointments = canManageCase && scheduledAppointmentWindowComplete/)
  assert.match(application, /const admissionEditable = canManageCase && currentEnrollmentWindowComplete/)
  assert.match(subjectNavigation, /해당 실행 영역만 잠기며 기본정보는 계속 수정할 수 있습니다/)
  assert.match(enrollmentAction, /permissions=\{currentEnrollmentWindowComplete[\s\S]*?readOnly: true/)
  assert.equal((application.match(/readOnly=\{!canManageAppointments\}/g) || []).length, 2)
  assert.equal((application.match(/canOpenCustomerMessage=\{canManageAppointments\}/g) || []).length, 2)
  assert.match(application, /permissions=\{\{ canManage: admissionEditable, readOnly: !admissionEditable \}\}/)
  assert.match(application, /visitBooking=\{[\s\S]*?readOnly=\{resultInProgress \|\| !canManageAppointments \|\| activeConsultationDirectorDirty \|\| consultationSharedSaving\}/)
  assert.match(application, /const applicationEditable = canManageAppointments && !resultInProgress/)
  assert.match(subjectNavigation, /<RegistrationApplicationSubjectTabs[\s\S]*?statusLabel: track\.id === activeTrackId \? statusLabel/)
  assert.doesNotMatch(subjectNavigation, /data-registration-workflow-status=/)
  assert.match(subjectNavigation, /data-registration-workflow-status-control=""[\s\S]*?<RegistrationSelect[\s\S]*?changeWorkflowStatus\(value\)/)
  assert.match(application, /<RegistrationInquiryEditor[\s\S]*?canEdit=\{canManageCase\}/)
})

test("mounted incomplete execution windows lock only their process sections", async () => {
  const taskId = "7b000000-0000-4000-8000-000000000001"
  const trackId = "7b000000-0000-4000-8000-000000000002"
  const hookHarness = createRegistrationEditorHookHarness()
  const mounted = await loadMountedRegistrationApplication({
    hookHarness,
    loadManagerDetail: async () => null,
    loadFeedback: async () => null,
    consultationMode: "visit",
    workflowStatusOptions: () => [{ value: "waiting_new_class", label: "신규반 대기" }],
  })
  try {
    const view = hookHarness.render(mounted.RegistrationApplication, {
      task: { id: taskId, title: "합성인물06 등록", studentName: "합성인물06" },
      detail: {
        task: { id: taskId, title: "합성인물06 등록", studentName: "합성인물06", registration: null },
        commonRevision: 1,
        tracks: [{
          id: trackId,
          taskId,
          subject: "영어",
          status: "consultation_waiting",
          workflowStatus: "consultation_requested",
          workflowRevision: 1,
          directorProfileId: "7b000000-0000-4000-8000-000000000003",
          observationAttemptCount: 0,
          observationSummaryVisible: false,
          migrationReviewRequired: false,
          legacy: false,
          waitingKind: null,
        }],
        appointments: [],
        levelTests: [],
        consultations: [],
        enrollments: [],
        admissionBatches: [],
        collectionWindows: {
          scheduledAppointments: { loadedCount: 30, totalCount: 31, overflow: true },
          currentEnrollments: { loadedCount: 30, totalCount: null, overflow: null },
        },
        admissionApplicationMessageStatus: "not_sent",
        admissionApplicationMessageClaimActive: false,
        admissionApplicationMessageId: null,
      },
      focusTrackId: trackId,
      viewerId: "viewer-admin",
      viewerRole: "admin",
      onFocusTrack: () => undefined,
      onReload: async () => undefined,
      onWarning: () => undefined,
      subjectCapabilities: [],
      customerMessageClient: {},
      closeAction: null,
    })
    const shell = findMountedRegistrationElement(
      view,
      (node) => node.type === mounted.RegistrationApplicationShell,
      "overflow registration shell",
    )
    assert.equal(mountedRegistrationWorkflowReadout(shell.props.subjectNavigation), "이전 기록 · 정보 확인 필요")
    assert.match(collectMountedRegistrationText(shell.props.subjectNavigation).join(""), /해당 실행 영역만 잠기며 기본정보는 계속 수정/)
    assert.equal(shell.props.sectionStates.inquiry.editable, true)
    assert.equal(shell.props.sectionStates.level_test.editable, false)
    assert.equal(shell.props.waitingState.editable, true)
    assert.equal(shell.props.registrationState.editable, false)
  } finally {
    hookHarness.cleanup()
  }
})

test("level-test and consultation editors pass the manager-only lock into every mutation boundary", async () => {
  const [application, appointment] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
    readRegistrationAppointmentEditorSource(),
  ])
  const selectMode = sourceBetween(application, "function selectConsultationMode", "const applicationDirty")
  const saveApplication = sourceBetween(application, "async function saveConsultationApplication", "async function confirmVisitToPhoneSwitch")
  const switchToPhone = sourceBetween(application, "async function confirmVisitToPhoneSwitch", "async function confirmConsultationCancellation")
  const cancelPhone = sourceBetween(application, "async function confirmConsultationCancellation", "const activeObservationFeedbackPanel")
  const director = await readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8")
  const saveDirector = sourceBetween(director, "async function saveApplication", "useImperativeHandle(ref")
  const modeControls = sourceBetween(application, '<fieldset className="m-0 grid min-w-0 gap-1.5 border-0 p-0">', "</fieldset>")
  const saveAppointment = sourceBetween(appointment, "async function saveAppointment", "async function performSaveAppointment")
  const performAppointmentSave = sourceBetween(appointment, "async function performSaveAppointment", "function dismissAppointmentConfirmation")
  const cancelAppointment = sourceBetween(appointment, "async function confirmAppointmentCancellation", "async function completeAttempt")
  const saveLevelTestResult = sourceBetween(appointment, "async function completeAttempt", "return (")

  assert.match(application, /canManageRegistrationCase\(viewerRole\)/)
  assert.equal((application.match(/readOnly=\{!canManageAppointments\}/g) || []).length, 2)
  assert.equal((modeControls.match(/disabled=\{!applicationEditable \|\| consultationSharedSaving\}/g) || []).length, 2)
  assert.match(application, /const canManageAppointments = canManageCase && scheduledAppointmentWindowComplete/)
  assert.match(application, /const applicationEditable = canManageAppointments && !resultInProgress/)
  assert.match(application, /const applicationReady = applicationEditable && Boolean\(activeTrackId && consultationReadyByTrackId\[activeTrackId\]\)/)
  assert.match(application, /blocked=\{!applicationReady \|\| consultationSwitchPending \|\| consultationCancelPending\}/)
  assert.match(application, /readOnly=\{resultInProgress \|\| !canManageAppointments \|\| activeConsultationDirectorDirty \|\| consultationSharedSaving\}/)
  assert.match(director, /const canEdit = permissions\.canManage && !applicationLocked/)
  assert.match(director, /const ready = canEdit && selectedDirectorIsAvailable/)
  assert.match(saveDirector, /if \(!ready \|\| savingManual \|\| \(consultation && consultation\.trackId !== track\.id\)\)/)
  assert.match(saveApplication, /if \(!applicationReady \|\| !applicationDirty/)
  assert.match(selectMode, /if \(!applicationEditable/)
  assert.match(switchToPhone, /if \(!canManageAppointments \|\| resultInProgress[\s\S]*?\|\| !consultationSwitchPending/)
  assert.match(cancelPhone, /if \(!canManageCase \|\| resultInProgress[\s\S]*?\|\| !consultationCancelPending/)

  assert.match(appointment, /readOnly\?: boolean/)
  assert.match(appointment, /readOnly = false/)
  for (const handler of [saveAppointment, performAppointmentSave, cancelAppointment, saveLevelTestResult]) {
    assert.match(handler, /if \(readOnly/)
  }
  assert.match(appointment, /disabled=\{readOnly \|\| saving \|\| confirmationPending \|\| mutationLocked\}/)
  assert.match(appointment, /disabled=\{readOnly \|\| trackRefreshPending \|\| activitySavingId === activity\.id\}/)
  assert.match(appointment, /blocked=\{readOnly \|\| trackRefreshPending \|\| !resultLinkHref\}/)
  assert.match(saveLevelTestResult, /!visibleResultActivities\.some\(\(item\) => item\.id === activity\.id\)/)
  assert.match(saveLevelTestResult, /if \(expectedResultWriteRevision == null\)[\s\S]*?return/)
})

test("mounted registration detail makes level-test, visit-consultation, and mode controls read-only for teachers and assistants", async () => {
  const taskId = "7a000000-0000-4000-8000-000000000001"
  const trackId = "7a000000-0000-4000-8000-000000000002"
  const baseDetail = {
    task: { id: taskId, title: "합성인물06 등록", studentName: "합성인물06", registration: null },
    commonRevision: 1,
    events: [{
      id: "history-event", trackId, eventType: "case_created", subject: "영어",
      actorId: "history-actor", actorKind: "user", payloadVersion: 2,
      occurredAt: "2026-09-09T03:00:00Z", metadata: {},
    }],
    tracks: [{
      id: trackId,
      taskId,
      subject: "영어",
      status: "consultation_waiting",
      workflowStatus: "consultation_requested",
      workflowRevision: 1,
      directorProfileId: "7a000000-0000-4000-8000-000000000003",
      observationAttemptCount: 0,
      observationSummaryVisible: false,
      migrationReviewRequired: false,
      legacy: false,
      waitingKind: null,
    }],
    appointments: [{
      id: "appointment-english", taskId, kind: "visit_consultation", status: "scheduled",
      scheduledAt: "2026-12-17T15:47:00Z", place: "본관", notificationRevision: 1,
    }],
    levelTests: [],
    consultations: [{
      id: "7a000000-0000-4000-8000-000000000004", trackId, appointmentId: "appointment-english",
      mode: "visit", status: "scheduled", directorProfileId: "7a000000-0000-4000-8000-000000000003",
    }],
    enrollments: [],
    admissionBatches: [],
    admissionApplicationMessageStatus: "not_sent",
    admissionApplicationMessageClaimActive: false,
    admissionApplicationMessageId: null,
  }
  const roleCases = [
    { role: "admin", readOnly: false },
    { role: "staff", readOnly: false },
    { role: "teacher", readOnly: true },
    { role: "assistant", readOnly: true },
  ]
  const profiles = [{ id: "history-actor", label: "이력 담당자" }]

  for (const roleCase of roleCases) {
    const hookHarness = createRegistrationEditorHookHarness()
    const customerMessageClient = {}
    const mounted = await loadMountedRegistrationApplication({
      hookHarness,
      loadManagerDetail: async () => null,
      loadFeedback: async () => null,
      consultationMode: "visit",
      notificationReadiness: { ready: true, eventKey: "registration.case_created", missingFields: [] },
    })
    try {
      const view = hookHarness.render(mounted.RegistrationApplication, {
        task: baseDetail.task,
        detail: baseDetail,
        focusTrackId: trackId,
        viewerId: `viewer-${roleCase.role}`,
        viewerRole: roleCase.role,
        onFocusTrack: () => undefined,
        onReload: async () => undefined,
        onWarning: () => undefined,
        subjectCapabilities: [],
        profiles,
        customerMessageClient,
        notificationToken: `fixture-token-${roleCase.role}`,
        closeAction: null,
      })
      const shell = findMountedRegistrationElement(
        view,
        (node) => node.type === mounted.RegistrationApplicationShell,
        `${roleCase.role} registration shell`,
      )
      const appointmentEditors = [shell.props.levelTest, shell.props.levelTestResult, shell.props.visitBooking].flatMap((content) => (
        findMountedRegistrationElements(content, (node) => node.type === mounted.RegistrationAppointmentEditor)
      ))
      assert.deepEqual(appointmentEditors.map(({ props }) => [props.kind, props.levelTestPart]), [
        ["level_test", "booking"], ["level_test", "result"], ["visit_consultation", undefined],
      ], roleCase.role)
      assert.deepEqual(
        appointmentEditors.map((editor) => editor.props.readOnly),
        [roleCase.readOnly, roleCase.readOnly, roleCase.readOnly],
        roleCase.role,
      )
      const modeButtons = findMountedRegistrationElements(shell.props.consultation, (node) => (
        node.type === mounted.Button
        && ["전화상담", "방문상담"].includes(collectMountedRegistrationText(node).join(""))
      ))
      assert.equal(modeButtons.length, 2, roleCase.role)
      assert.deepEqual(modeButtons.map((button) => button.props.disabled), [roleCase.readOnly, roleCase.readOnly], roleCase.role)
      const managementActions = findMountedRegistrationElements([shell.props.subjectNavigation, ...Object.values(shell.props.sectionActions || {})], (node) => node.type === mounted.RegistrationManagementNotificationActions)
      const cancellationActions = findMountedRegistrationElements([shell.props.subjectNavigation, ...Object.values(shell.props.sectionActions || {})], (node) => node.type === mounted.RegistrationVisitCancellationActions)
      const customerHistory = findMountedRegistrationElements(shell.props.historyAction, (node) => node.type === mounted.RegistrationCustomerMessageCaseHistory)
      const automaticHistory = findMountedRegistrationElements(shell.props.historyAction, (node) => node.type === mounted.RegistrationApplicationHistoryAction)
      assert.equal(automaticHistory.length, 1, `${roleCase.role}: automatic history remains available exactly once`)
      assert.equal(automaticHistory[0].props.profiles, profiles)
      assert.deepEqual(automaticHistory[0].props.detail, baseDetail, "history receives the complete canonical case, independent of customer-message access")
      for (const [name, nodes] of [["management preview", managementActions], ["visit cancellation", cancellationActions], ["customer history", customerHistory]]) {
        assert.equal(nodes.length, roleCase.readOnly ? 0 : 1, `${roleCase.role}: ${name} requires management access even with ready data`)
      }
      if (!roleCase.readOnly) {
        assert.equal(managementActions[0].props.trackId, trackId)
        assert.equal(managementActions[0].props.workflowRevision, baseDetail.tracks[0].workflowRevision)
        assert.equal(managementActions[0].props.viewerId, `viewer-${roleCase.role}`)
        assert.equal(managementActions[0].props.sessionToken, `fixture-token-${roleCase.role}`)
        assert.equal(typeof managementActions[0].props.hasUnsavedChanges, "function")
        assert.equal(cancellationActions[0].props.taskId, taskId)
        assert.equal(cancellationActions[0].props.sessionToken, `fixture-token-${roleCase.role}`)
        assert.equal(customerHistory[0].props.taskId, taskId)
        assert.equal(customerHistory[0].props.client, customerMessageClient)
        assert.equal(customerHistory[0].props.viewerKey, `viewer-${roleCase.role}:${roleCase.role}`)
      }
    } finally {
      hookHarness.cleanup()
    }
  }
})

test("ordinary tracks expose director assignment in inquiry with standalone save and consultation application handle", async () => {
  const source = await readRegistrationApplicationSource()
  const director = sourceBetween(source, "export const RegistrationTrackDirectorSection", "const REGISTRATION_HISTORY_DATE_FORMATTER")
  const save = sourceBetween(director, "async function saveApplication", "useImperativeHandle(ref")
  const standaloneSave = sourceBetween(director, "async function saveDirector", "async function saveApplication")
  assert.match(source, /RegistrationTrackDirectorSection/)
  assert.match(director, /aria-label=\{`\$\{track\.subject\} 상담 책임자 선택`\}/)
  assert.match(director, /aria-label=\{`\$\{track\.subject\} 상담 책임자 저장`\}/)
  assert.match(director, /\{ value: "", label: "미지정" \}/)
  assert.match(director, /const canEdit = permissions\.canManage && !applicationLocked/)
  assert.match(director, /const selectedDirectorIsAvailable = Boolean\(directorProfileId\)[\s\S]*?availableDirectors\.some\(\(profile\) => profile\.id === directorProfileId\)/)
  assert.match(director, /const ready = canEdit && selectedDirectorIsAvailable && !manualDirectorConflictAttempt && !refreshPending/)
  assert.match(director, /directorDraft\.trackId === track\.id\s*&& directorDraft\.baselineProfileId === serverDirectorProfileId/)
  assert.match(director, /activeDirectorProfileIds/)
  assert.match(director, /isSelectableRegistrationDirectorName/)
  assert.match(standaloneSave, /assignRegistrationTrackDirector\(\{ \.\.\.request, requestKey \}\)/)
  assert.match(standaloneSave, /track\.workflowStatus === "consultation_requested"[\s\S]*?saveApplication/)
  assert.match(save, /expectedDirectorProfileId: track\.directorProfileId/)
  assert.match(save, /registration_visit_reassign_requires_reschedule[\s\S]*?onOpenVisit\(track\.id\)[\s\S]*?방문상담 예약에서 담당 원장을 다시 확인하세요/)
  assert.match(save, /requestKeysRef\.current\.delete\(logicalKey\)/)
  assert.match(source, /const activeVisitAppointment = activeVisitPlan/)
  assert.match(source, /onOpenVisit=\{handleSubjectTabChange\}/)
  assert.match(source, /inquiry=\{\([\s\S]*?<RegistrationTrackDirectorSection[\s\S]*?ref=\{activeConsultationDirectorRef\}/)
  assert.match(source, /activeConsultationDirectorRef\.current\?\.saveApplication\(activeConsultationMode\.mode, openConsultation, isVisit && visit \? visit : undefined\)/)
  assert.doesNotMatch(director, /REGISTRATION_DIRECTOR_EDITABLE_STATUSES|setRegistrationWorkflowStatus\(/)
  assert.doesNotMatch(source, /REGISTRATION_DIRECTOR_VISIBLE_STATUSES\.has\(context\.track\.status\)/)
})

test("consultation editor restores phone and visit choice with one shared save action", async () => {
  const source = await readRegistrationApplicationSource()

  assert.match(source, /getRegistrationConsultationModeDraft/)
  assert.match(source, /focusedContext\?\.latestConsultation\?\.mode === "visit" && focusedContext\.latestConsultation\.status !== "canceled"/)
  assert.match(source, /aria-label=\{`\$\{activeGenericTrack\.subject\} 상담 방식`\}/)
  assert.match(source, />전화상담</)
  assert.match(source, />방문상담</)
  assert.match(source, /activeConsultationDirectorRef\.current\?\.saveApplication\(activeConsultationMode\.mode, openConsultation, isVisit && visit \? visit : undefined\)/)
  assert.match(source, /actionLabel="상담 정보 저장"/)
  assert.match(source, /aria-label=\{`\$\{activeGenericTrack\.subject\} 상담 정보 저장`\}/)
  assert.match(source, /const applicationDirty = Boolean\(activeConsultationDirectorDirty \|\| activeConsultationMode\?\.dirty/)
  assert.match(source, /dirty=\{applicationDirty\}[\s\S]*?blocked=\{!applicationReady \|\| consultationSwitchPending \|\| consultationCancelPending\}/)
  assert.match(source, /if \(saved && outcomeNavigationOwner\.current\.taskId === detail\.task\.id\) clearSavedMode\(activeGenericTrack\.id\)/)
  assert.doesNotMatch(source, /saveRegistrationPhoneConsultation\(|onBeforeSave=\{saveActiveConsultationDirector\}/)
  assert.match(source, /studentName=\{detail\.task\.studentName\}/)
  assert.doesNotMatch(source, />\s*담당 저장\s*</)
})

test("consultation applications require saved director facts, and visit cancellation never writes a phone application", async () => {
  const [application, director] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8"),
  ])
  const save = sourceBetween(application, "async function saveConsultationApplication", "async function confirmVisitToPhoneSwitch")
  const switchToPhone = sourceBetween(application, "async function confirmVisitToPhoneSwitch", "async function confirmConsultationCancellation")
  const directorSave = sourceBetween(director, "async function saveApplication", "useImperativeHandle(ref")
  const visitBooking = sourceBetween(application, "visitBooking={", "consultationResult={(")
  assert.match(director, /const ready = canEdit && selectedDirectorIsAvailable && !manualDirectorConflictAttempt && !refreshPending/)
  assert.match(directorSave, /if \(!ready \|\| savingManual \|\| \(consultation && consultation\.trackId !== track\.id\)\) return false/)
  assert.match(directorSave, /await saveRegistrationConsultationApplication\(\{ \.\.\.request, requestKey \}\)/)
  assert.match(save, /if \(!applicationReady \|\| !applicationDirty/)
  assert.match(save, /if \(activeVisitAppointment && activeConsultationMode\.mode === "phone"\) \{\s*setConsultationSwitchTarget\([\s\S]*?\)\s*return/)
  assert.match(save, /await activeConsultationDirectorRef\.current\?\.saveApplication\(activeConsultationMode\.mode, openConsultation, isVisit && visit \? visit : undefined\)/)
  assert.match(switchToPhone, /if \(!canManageAppointments \|\| resultInProgress[\s\S]*?!consultationSwitchPending/)
  assert.match(switchToPhone, /await cancelRegistrationAppointment\(\{\s*appointmentId: activeVisitAppointment\.id,\s*expectedNotificationRevision: activeVisitAppointment\.notificationRevision/)
  assert.match(switchToPhone, /setConsultationSwitchTarget\(null\)[\s\S]*?await handleAppointmentSaved\(saved\)/)
  assert.doesNotMatch(switchToPhone, /saveRegistration(?:PhoneConsultation|ConsultationApplication)|notificationTargets|sendRegistrationVisitNotificationTarget/)
  assert.match(application, /const consultationSwitchPending = Boolean\(consultationSwitchTarget[\s\S]*?taskId === detail\.task\.id[\s\S]*?trackId === activeTrackId[\s\S]*?appointmentId === activeVisitAppointment\?\.id[\s\S]*?revision === activeVisitAppointment\?\.notificationRevision/)
  assert.match(application, /예약 취소 후 전화상담 신청을 다시 저장해 주세요\. 알림은 자동으로 전송되지 않습니다\./)
  assert.match(application, /visitBooking=\{[\s\S]*?readOnly=\{resultInProgress \|\| !canManageAppointments \|\| activeConsultationDirectorDirty \|\| consultationSharedSaving\}/)
  assert.match(visitBooking, /activeGenericTrack && activeConsultationMode\?\.mode === "visit"\s*&& activeVisitAppointment && openConsultation\?\.appointmentId === activeVisitAppointment.id/)
  assert.match(application, /needsVisitBooking \? \(\s*<RegistrationAppointmentFields/)
  assert.match(application, /const applicationReady =[\s\S]*?&& \(!isVisit \|\| Boolean\(visit\)\)/)
  assert.match(visitBooking, /subjectScoped\s+visibleTrackId=\{activeGenericTrack.id\}/)
  assert.doesNotMatch(application, /기존 방문상담 예약과 예정된 리마인드가 취소됩니다/)
})

test("consultation outcome editor saves facts without admission or workflow execution", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8")
  const outcome = sourceBetween(
    source,
    "export function RegistrationConsultationOutcomeEditor",
    "export function RegistrationMigrationReviewEditor",
  )
  const submit = sourceBetween(outcome, "async function submit", "async function retryRefresh")

  assert.match(submit, /saveRegistrationConsultationResult\(\{/)
  assert.doesNotMatch(submit, /setRegistrationWorkflowStatus|saveRegistrationEnrollment|startRegistrationAdmission|dispatchRegistration/)
  assert.doesNotMatch(outcome, /입학 실행|등록 실행|상태를 먼저 변경/)
})

test("registration section state keeps the workflow model's current and upcoming steps", async () => {
  const source = await readRegistrationApplicationSource()
  const sectionStateProjection = source.slice(source.indexOf("const openSectionStates"), source.indexOf("const splitPlacementState"))

  assert.match(sectionStateProjection, /current: state\.current/)
  assert.match(sectionStateProjection, /upcoming: state\.upcoming/)
  assert.doesNotMatch(sectionStateProjection, /current: section !== "history"/)
})

test("case managers can correct an existing consultation outcome", async () => {
  const source = await readRegistrationApplicationSource()
  const outcomeEditor = source.slice(source.indexOf("<RegistrationConsultationOutcomeEditor"), source.indexOf("/>\n          ) : null", source.indexOf("<RegistrationConsultationOutcomeEditor")))

  assert.match(outcomeEditor, /editable=\{Boolean\(context\.permissions\.canManage \|\| context\.permissions\.canCompleteConsultation \|\| context\.permissions\.canEditConsultationResult\)\}/)
})

test("레벨테스트 결과는 안전한 URL만 새 탭 링크로 연다", async () => {
  const source = await readRegistrationAppointmentEditorSource()

  assert.match(source, /getRegistrationResultLinkHref\(materialLink\)/)
  assert.match(source, /aria-label=\{`\$\{track\?\.subject \|\| "과목"\} 레벨테스트 결과 링크 열기`\}/)
  assert.match(source, /target="_blank"/)
  assert.match(source, /rel="noopener noreferrer"/)
  assert.match(source, />\s*결과 열기\s*</)
})

test("operational detail omits the internal subject event log", async () => {
  const source = await readRegistrationApplicationSource()
  assert.doesNotMatch(source, /function RegistrationSubjectHistory/)
  assert.doesNotMatch(source, /<RegistrationSubjectHistory/)
  assert.doesNotMatch(source, /과목별 진행 이력/)
})

test("대기 상세은 저장한 값이 없으면 비어 있는 입력 상태로 연다", async () => {
  const source = await readRegistrationApplicationSource()
  const waiting = sourceBetween(source, "export function RegistrationWaitingDetailsEditor", "function TerminalStageEditor")
  assert.match(waiting, /getRegistrationWaitingDetailsDraft\(track\)/)
  assert.doesNotMatch(waiting, /\|\| "current_term_opening"/)
  assert.doesNotMatch(waiting, /\|\| "not_required"/)
  assert.match(waiting, /const matchesSaved = saved\.waitingKind === waitingKind/)
  assert.match(waiting, /const initialClassId = currentClass && matchesSaved \? saved\.classId : ""/)
  assert.match(waiting, /const \[draft, setDraft\] = useState<[^\n]+>\(null\)/)
  assert.match(waiting, /const classId = draft\?\.classId \?\? initialClassId/)
  assert.match(waiting, /const ready = !currentClass \|\| activeClasses\.some\(\(item\) => item\.id === classId\)/)
  assert.match(waiting, /blocked=\{!ready \|\| staleDraft\}/)
  assert.match(waiting, /onClick=\{\(\) => void saveWaitingDetails\(\)\}/)
  assert.doesNotMatch(waiting, /useEffect\([^\n]*saveWaitingDetails/)
})

test("migration review remains an attribution tool without blocking ordinary fact editors", async () => {
  const source = await readRegistrationApplicationSource()
  const frameGate = sourceBetween(source, "function hasRegistrationTrackFrameContent", "function getRegistrationTrackFocusPanelId")
  const trackActions = sourceBetween(source, "function renderTrackActions", "function setConsultationDirectorDirty")
  const director = sourceBetween(source, "export const RegistrationTrackDirectorSection", "const REGISTRATION_HISTORY_DATE_FORMATTER")
  assert.match(source, /과목 분리 확인 필요/)
  assert.match(source, /기존 공통 기록의 귀속만 확인합니다\. 등록 정보와 진행상태는 계속 입력할 수 있습니다\./)
  assert.doesNotMatch(source, /귀속하거나 공통 이력으로 남겨야 다음 업무를 진행할 수 있습니다/)
  assert.match(source, /RegistrationMigrationReviewEditor/)
  assert.match(source, /migrationReviewRequired/)
  assert.match(source, /resolveRegistrationMigrationReview/)
  assert.match(source, /상담 책임자/)
  assert.match(source, /assignRegistrationTrackDirector/)
  assert.match(source, /consultation_waiting/)
  assert.match(source, /visit_consultation_scheduled/)
  assert.match(source, /directorProfileId/)
  assert.match(source, /const requiresExplicitAssignments = reviewTracks\.length > 1/)
  assert.match(source, /migrationDirectorEntityKey/)
  assert.match(source, /migrationReviewEntityKey/)
  assert.match(source, /활성 담당자 다시 선택/)
  assert.match(source, /availableDirectors\.some\(\(profile\) => profile\.id === directorProfileId\)/)
  assert.match(source, /RegistrationMigrationReviewEditor[\s\S]*?onRetryDirectorCatalog/)
  assert.match(source, /saveDirector[\s\S]*?isRegistrationDirectorCatalogRefreshError\(message\)[\s\S]*?setCatalogRefreshRequired\(true\)/)
  assert.match(source, /retryDirectorCatalog[\s\S]*?await onRetryDirectorCatalog\(\)[\s\S]*?담당자 정보 다시 불러오기/)
  assert.match(source, /requiresExplicitAssignments\s*\?\s*groups\.map/)
  assert.match(source, /classOptions\.some\(\(option\) => option\.id === detail\.migrationLegacy\?\.classId && option\.subject === track\.subject\)/)
  assert.match(source, /\{ classId: detail\.migrationLegacy\?\.classId \|\| "" \}/)
  assert.doesNotMatch(frameGate, /if \(track\.migrationReviewRequired\)/)
  assert.doesNotMatch(trackActions, /if \(track\.migrationReviewRequired\) return null/)
  assert.doesNotMatch(director, /permissions\.canManage && !track\.migrationReviewRequired/)
  assert.match(frameGate, /return \(section === "consultation" && consultationResult\)/)
  assert.match(source, /inquiry=\{\([\s\S]*?<RegistrationTrackDirectorSection/)
  assert.match(source, /<RegistrationInquiryEditor[\s\S]*?canEdit=\{canManageCase\}/)
})

test("subject removal is routed through the history-aware RPC", async () => {
  const service = await readFile(new URL("../src/features/tasks/registration-track-service.ts", import.meta.url), "utf8")
  assert.match(service, /sync_registration_case_subjects/)
  assert.match(service, /p_subjects/)
})

test("migration resolution keeps typed inputs separate and sends one canonical JSON payload", async () => {
  const service = await readFile(new URL("../src/features/tasks/registration-track-service.ts", import.meta.url), "utf8")
  assert.match(service, /trackStates/)
  assert.match(service, /p_assignments:\s*\{\s*assignments:\s*input\.assignments,\s*trackStates:\s*input\.trackStates,?\s*\}/)
  assert.doesNotMatch(service, /p_track_states/)
})

test("inquiry decisions are subject-scoped and never fake a phone reservation", async () => {
  const source = await readRegistrationApplicationSource()
  assert.match(source, /레벨테스트 예약/)
  assert.match(source, /바로 상담/)
  assert.match(source, /문의만 완료/)
  assert.match(source, /routeRegistrationInquiry/)
  assert.doesNotMatch(source, /phoneConsultationAt/)
})

test("waiting details save separately from the status selector", async () => {
  const source = await readRegistrationApplicationSource()
  const waiting = sourceBetween(source, "export function RegistrationWaitingDetailsEditor", "function TerminalStageEditor")
  assert.match(waiting, /const currentClass = target \? target === "waiting_current"/)
  assert.match(waiting, /const waitingKind = currentClass \? "current_class"[\s\S]*?"next_term_opening" : "current_term_opening"/)
  assert.match(waiting, /const allowed = permissions\.canManage && !track\.migrationReviewRequired && !bookingActive/)
  assert.match(waiting, /const activeClasses = classOptions\.filter\(\(item\) => item\.subject === track\.subject && registrationClassStatusLabel\(item\.status\) === "개강"\)/)
  assert.doesNotMatch(waiting, /레벨테스트 재응시 여부|WAITING_RETAKE_OPTIONS|레벨테스트 예약/)
  assert.match(waiting, /async function saveWaitingDetails\(clear = false\) \{\s*if \(saving \|\| refreshPending \|\| staleDraft \|\| !allowed\) return/)
  assert.match(waiting, /trackId: track\.id,\s*waitingKind: clear \? "" as const : waitingKind,\s*classId: clear \? "" : classId,\s*retakeDecision: clear \? "" as const : saved\.retakeDecision,\s*expectedWorkflowRevision: draft\?\.revision \?\? track\.workflowRevision/)
  assert.match(waiting, /await saveRegistrationWaitingDetails\(\{ \.\.\.request, requestKey \}\)/)
  assert.match(waiting, /onClick=\{\(\) => waitingDirty \? setDraft\(null\) : void saveWaitingDetails\(true\)\}>\s*\{waitingDirty \? "변경 취소" : "대기 취소"\}/)
  assert.match(waiting, /className="flex flex-wrap justify-end gap-2"[\s\S]*?<RegistrationSaveButton[\s\S]*?dirty=\{waitingDirty \|\| !savedWaitingComplete\}[\s\S]*?blocked=\{!ready \|\| staleDraft\}[\s\S]*?aria-label=\{`\$\{track\.subject\} \$\{label\} 저장`\}/)
  assert.doesNotMatch(waiting, /setRegistrationWorkflowStatus|routeRegistrationInquiry/)
  assert.doesNotMatch(source, /대기 상태 변경/)
  assert.doesNotMatch(source, /대기 종료 · 미등록/)
})

test("level-test result saves separately from the status selector", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-appointment-editor.tsx", import.meta.url), "utf8")
  assert.match(source, /saveRegistrationLevelTestResult/)
  assert.doesNotMatch(source, /completeRegistrationLevelTestAttempt/)
})

test("terminal subject outcomes can be deliberately reopened from the same application", async () => {
  const source = await readRegistrationApplicationSource()

  assert.match(source, /reopenRegistrationTrack/)
  assert.match(source, /function TerminalStageEditor/)
  assert.match(source, /문의로 다시 열기/)
  assert.match(source, /전화상담으로 다시 열기/)
  assert.match(source, /재개 사유/)
})

test("new appointments start with the active subject selected", async () => {
  const editor = await readFile(new URL("../src/features/tasks/registration-appointment-editor.tsx", import.meta.url), "utf8")
  const workspace = await readRegistrationApplicationSource()

  assert.match(editor, /initialTrackId\?: string/)
  assert.match(editor, /selectableTracks\.some\(\(track\) => track\.id === initialTrackId\)/)
  assert.doesNotMatch(editor, /:\s*selectableTracks\.map\(\(track\) => track\.id\)/)
  assert.match(workspace, /initialTrackId=\{activeGenericTrack\.id\}/)
  assert.match(workspace, /eligibleTracks=\{genericTracks\}/)
})

test("subject removal is a plain editable fact without a history-block UI", async () => {
  const source = await readRegistrationApplicationSource()
  assert.doesNotMatch(source, /registration_subject_removal_blocked|registration_subject_has_history/)
  assert.doesNotMatch(source, /disabledSubjects=/)
})

test("workspace preloads the unified editor while canonical subject detail data loads", async () => {
  const source = await readWorkspaceSource()
  assert.match(source, /import \{\s*preloadRegistrationApplication,\s*RegistrationApplication,\s*\} from "\.\/registration-application-lazy"/)
  assert.equal(source.match(/const editorReady = preloadRegistrationApplication\(\)/g)?.length, 3)
  const trackOpen = sourceBetween(source, "const openRegistrationTrack = useCallback", "const openRegistrationCase = useCallback")
  assert.match(trackOpen, /const scope = options\.allowDirectLoad \? undefined : completedLevelTestScope\(taskId, trackId\)/)
  assert.match(trackOpen, /Promise\.all\(\[\s*loadRegistrationCaseForWorkspace\(taskId, false, levelTestRead\),\s*editorReady,\s*\]\)/)
  for (const [start, end] of [
    ["const openRegistrationCase = useCallback", "const editRegistrationTrack"],
    ["const openRegistrationAppointment = useCallback", "const openRegistrationCalendarItem"],
  ]) {
    assert.match(sourceBetween(source, start, end),
      /Promise\.all\(\[\s*loadRegistrationCaseForWorkspace\(taskId\),\s*editorReady,\s*\]\)/)
  }
  assert.match(source, /const \[registrationCaseDetail, setRegistrationCaseDetail\] = useState/)
  assert.match(source, /setRegistrationCaseDetail\(detail\)/)
  assert.match(source, /registrationCaseDetail && isCanonicalRegistrationTrackDetail/)
  assert.match(source, /<RegistrationApplication/)
  assert.match(source, /detail=\{registrationCaseDetail\}/)
  assert.match(source, /focusTrackId=\{registrationApplicationHost\.focusTrackId\}/)
  assert.match(source, /onFocusTrack=\{handleSelectRegistrationTrack\}/)
  assert.match(source, /customerMessageClient=/)
})

test("canonical detail renders before option catalogs begin loading", async () => {
  const source = await readWorkspaceSource()
  const blocks = [
    source.slice(
      source.indexOf("const openRegistrationTrack = useCallback"),
      source.indexOf("\n  const openRegistrationCase"),
    ),
    source.slice(
      source.indexOf("const openRegistrationCase = useCallback"),
      source.indexOf("\n  const editRegistrationTrack"),
    ),
    source.slice(
      source.indexOf("const openRegistrationAppointment = useCallback"),
      source.indexOf("\n  const openRegistrationCalendarItem"),
    ),
  ]

  for (const [index, block] of blocks.entries()) {
    const detailLoad = index === 0
      ? /loadRegistrationCaseForWorkspace\(taskId, false, levelTestRead\),\s*editorReady,/
      : /loadRegistrationCaseForWorkspace\(taskId\),\s*editorReady,/
    const awaitedLoads = block.match(
      /const \[detail\] = await Promise\.all\(\[([\s\S]*?)\]\)/,
    )?.[1] || ""
    assert.match(awaitedLoads, detailLoad)
    assert.doesNotMatch(awaitedLoads, /ensureRegistrationOptions/)
    assert.match(block, /registrationTrackSelectionRef\.current !== selectionKey[\s\S]*?latestWorkspaceViewerIdRef\.current !== currentUserId/)
    const detailHostAt = block.lastIndexOf('kind: "detail"')
    const optionsAt = block.indexOf("void ensureRegistrationOptions(true)", detailHostAt)
    assert.ok(detailHostAt >= 0, "canonical detail host must be committed")
    assert.ok(optionsAt > detailHostAt, "option catalogs must start after the detail host is committed")
  }
})

test("new registration always creates one fact-only row without runtime, workflow, or notification gates", async () => {
  const source = await readWorkspaceSource()
  const submit = sourceBetween(source, "const submitForm = async", "function focusRegistrationFormSection")
  const registrationCreate = sourceBetween(
    submit,
    'if (createPayload.type === "registration") {',
    'const receipt = createPayload.type === "transfer"',
  )
  const canSubmit = sourceBetween(source, "function canSubmitOpsTaskForm", "function isRegistrationPipelineComplete")

  assert.match(registrationCreate, /createRegistrationCase\(\{/)
  assert.match(source, /const subjects = parseRegistrationSubjects\(createPayload\.subject\)/)
  assert.match(source, /createRegistrationCreateAttempt\([\s\S]*?subjects,/)
  assert.match(source, /registrationCreateAttemptRef/)
  assert.match(registrationCreate, /persistenceMode: "canonical_inquiry"/)
  assert.match(registrationCreate, /createInquiryAt: \(\) => ""/)
  assert.doesNotMatch(registrationCreate, /createRegistrationCaseWithInitialWorkflow|dispatchRegistrationVisitNotificationTargets|probeRegistrationInitialPersistence/)
  assert.doesNotMatch(registrationCreate, /blocked_maintenance|blocked_mismatch|blocked_indeterminate|writer ===/)
  assert.doesNotMatch(submit, /getRegistrationCreateBlockers|getRegistrationCreateErrorMessage/)
  assert.match(canSubmit, /input\.type === "registration"[\s\S]*?return true/)
  assert.match(source, /submissionForm\.type === "registration" \? "등록 신청"/)
})

test("registration director options resolve science as its own subject", async () => {
  const source = await readWorkspaceSource()
  assert.match(source, /const configuredScienceProfileId = scienceCapability\?\.defaultDirectorProfileId \|\| ""/)
  assert.match(source, /teacher\.profileId === configuredScienceProfileId/)
  assert.match(source, /과학: configuredScienceProfileId && configuredScienceTeacher && configuredScienceProfile/)
  assert.doesNotMatch(source, /과학:\s*optionsFor\("(?:영어|수학)"\)/)
  assert.doesNotMatch(source, /과학:\s*optionsFor\("과학"\)/)
  assert.match(source, /ACADEMIC_SUBJECT_VALUES\.indexOf\(left\.subject\)/)
  assert.match(source, /ACADEMIC_SUBJECT_VALUES\.indexOf\(right\.subject\)/)
  assert.doesNotMatch(source, /left\.subject === "영어" \? 0 : 1/)
})

test("appointment editor keeps one simple level-test result link action per subject", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-appointment-editor.tsx", import.meta.url), "utf8")
  assert.match(source, /DateTimePickerControl/)
  assert.match(source, /REGISTRATION_TIME_OPTIONS/)
  assert.match(source, /timeOptions=\{REGISTRATION_TIME_OPTIONS\}/)
  assert.doesNotMatch(source, /<legend[^>]*>적용 과목/)
  const visible = sourceBetween(source, "const visibleResultActivities =", "const appointmentDraft:")
  assert.match(visible, /matchingActivities\.filter\(\(activity\) => "attemptNumber" in activity/)
  assert.match(visible, /\(!visibleTrackId \|\| activity\.trackId === visibleTrackId\)/)
  assert.match(visible, /displayActivityIds\.has\(activity\.id\)[\s\S]*?latestLevelTestActivityIds\.has\(activity\.id\)/)
  assert.match(visible, /activity\.status !== "canceled" && activity\.status !== "absent"/)
  assert.match(source, /visibleResultActivities\.map\(\(activity\) =>/)
  assert.match(source, />레벨테스트 결과</)
  assert.match(source, /\$\{track\?\.subject \|\| "과목"\} 레벨테스트 결과 링크/)
  assert.match(source, /placeholder="https:\/\/chat\.google\.com\/\.\.\."/)
  assert.match(source, /actionLabel="결과 저장"/)
  assert.match(source, /saveRegistrationLevelTestResult/)
  assert.doesNotMatch(source, /시험 시작|미응시|과목 취소|문의 종료/)
  assert.doesNotMatch(source, /startRegistrationLevelTestAttempt|closeRegistrationLevelTestTrack/)
  assert.doesNotMatch(source, /RegistrationActivityStatusBadge/)
  assert.match(source, /예약 취소/)
  assert.match(source, /cancelRegistrationAppointment/)
})

test("consultation reservation renders before the consultation result", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8")
  const start = source.indexOf("consultation={(" )
  const end = source.indexOf("waitingState={waitingState}", start)
  assert.ok(start >= 0 && end > start)
  const consultation = source.slice(start, end)
  const visit = sourceBetween(consultation, "visitBooking={", "consultationResult={")
  assert.match(visit, /activeConsultationMode\?\.mode === "visit"/)
  assert.match(visit, /<RegistrationAppointmentEditor[\s\S]*?kind="visit_consultation"/)
  assert.match(consultation.slice(consultation.indexOf("consultationResult={")), /renderTrackFrames\("consultation", undefined, true\)/)
  const shell = await readFile(new URL("../src/features/tasks/registration-application-shell.tsx", import.meta.url), "utf8")
  assert.match(shell, /const APPLICATION_UI_SECTION_ORDER = \[[\s\S]*?"consultation", "visit_booking", "consultation_result"/)
  assert.match(consultation, /방문상담 예약을 취소할까요/)
  assert.match(consultation, /예약 취소 후 전화상담 신청을 다시 저장해 주세요/)
  assert.match(consultation, /상담 취소/)
  assert.match(source, /const consultationSwitchPending = Boolean\(consultationSwitchTarget[\s\S]*?consultationSwitchTarget\.taskId === detail\.task\.id[\s\S]*?consultationSwitchTarget\.trackId === activeTrackId[\s\S]*?consultationSwitchTarget\.appointmentId === activeVisitAppointment\?\.id[\s\S]*?consultationSwitchTarget\.revision === activeVisitAppointment\?\.notificationRevision/)
  assert.match(source, /cancelRegistrationAppointment\(\{[\s\S]*?appointmentId: activeVisitAppointment\.id,[\s\S]*?expectedNotificationRevision: activeVisitAppointment\.notificationRevision/)
  assert.match(source, /activeConsultationDirectorRef\.current\?\.saveApplication\(activeConsultationMode\.mode, openConsultation, isVisit && visit \? visit : undefined\)/)
})

test("all-terminal appointment results keep details editable while preserving participant integrity", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-appointment-editor.tsx", import.meta.url), "utf8")

  assert.match(source, /appointment\s*\? currentActivities\.map\(\(activity\) => activity\.trackId\)/)
  assert.match(source, /data-registration-appointment-shared-controls/)
  const visible = sourceBetween(source, "const visibleResultActivities =", "const appointmentDraft:")
  assert.match(visible, /matchingActivities\.filter\(\(activity\) => "attemptNumber" in activity/)
  assert.match(visible, /\(!visibleTrackId \|\| activity\.trackId === visibleTrackId\)/)
  assert.match(visible, /displayActivityIds\.has\(activity\.id\)[\s\S]*?latestLevelTestActivityIds\.has\(activity\.id\)/)
  assert.match(visible, /activity\.status !== "canceled" && activity\.status !== "absent"/)
  assert.match(source, /visibleResultActivities\.map\(\(activity\) =>/)
  assert.match(source, /actionLabel="결과 저장"/)
  assert.doesNotMatch(source, /disabled=\{terminal \|\|/)
  assert.doesNotMatch(source, /editMode !== "read_only"/)
  assert.doesNotMatch(source, /data-registration-appointment-readonly-summary/)
  assert.doesNotMatch(source, /완료된 예약 정보는 읽기 전용입니다/)
  assert.doesNotMatch(source, /data-appointment-field="tracks"/)
})

test("appointment save and cancellation hand off facts without any automatic provider dispatch", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-appointment-editor.tsx", import.meta.url), "utf8")
  const explicitManagementSend = sourceBetween(source, "async function sendVisitManagementNotification", "async function handoffCommittedAppointment")
  const finishSave = sourceBetween(source, "async function finishAppointmentSave", "async function reloadAfterCommittedMutation")
  const performSave = sourceBetween(source, "async function performSaveAppointment", "function dismissAppointmentConfirmation")
  const cancelSave = sourceBetween(source, "async function confirmAppointmentCancellation", "async function completeAttempt")
  assert.match(source, /onSaved\(saved\)/)
  assert.match(explicitManagementSend, /sendRegistrationVisitNotificationTarget/)
  assert.match(source, /방문상담 관리 알림 보내기/)
  for (const mutation of [finishSave, performSave, cancelSave]) {
    assert.doesNotMatch(mutation, /sendRegistrationVisitNotificationTarget|dispatchNotificationTargets/)
  }
  assert.doesNotMatch(source, /getRegistrationNotificationJobStatus|retryRegistrationNotificationJob/)
  assert.doesNotMatch(source, /pendingNotificationTargets|notificationProcessingPhase/)
  assert.match(source, /appointment\?\.id \|\| null/)
  assert.match(source, /appointment\?\.notificationRevision \?\? null/)
  assert.match(source, /registration_appointment_revision_conflict/)
  assert.match(source, /다른 사용자가 예약을 변경했습니다\. 최신 내용을 확인하세요/)
  assert.match(source, /replaceRemaining: editMode === "replace_remaining"/)
  assert.match(source, /messageKind: kind === "level_test" \? "level_test_booking" : "visit_consultation_booking"/)
  assert.match(source, /sourceId: appointment\.id/)
  assert.doesNotMatch(source, /booking_bundle/)
  assert.match(source, /알림 필수 정보:/)
  assert.match(source, /학생[\s\S]*일시[\s\S]*장소[\s\S]*과목[\s\S]*담당자/)
  assert.doesNotMatch(source, /fetch\("\/api\/registration\/consultation-notification/)
})

test("committed appointment and result mutations cannot be resubmitted when refresh degrades", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-appointment-editor.tsx", import.meta.url), "utf8")
  assert.match(source, /effectiveSelectedTrackIds/)
  assert.match(source, /getRegistrationAppointmentPayloadTrackIds/)
  assert.match(source, /latestLevelTestActivityIds/)
  assert.match(source, /refreshPending/)
  assert.match(source, /저장은 완료/)
  assert.match(source, /최신 내용 다시 불러오기/)
})

test("track editor keeps level-test and visit editors open for the active subject", async () => {
  const source = await readRegistrationApplicationSource()
  const stageSource = sourceBetween(source, "export function RegistrationTrackStageEditor", "export type RegistrationConsultationOutcomeEditorProps")
  assert.match(source, /RegistrationAppointmentEditor/)
  assert.match(source, /getRegistrationApplicationAppointmentActionPlans\(\{/)
  assert.match(source, /const activeLevelTestPlan/)
  assert.match(source, /const activeVisitPlan/)
  const editors = source.match(/<RegistrationAppointmentEditor\b[\s\S]*?\/>/g) ?? []
  assert.equal(editors.length, 3)
  assert.match(editors[0], /kind="level_test"\s*levelTestPart="booking"/)
  assert.match(editors[1], /kind="level_test"\s*levelTestPart="result"/)
  assert.match(editors[2], /kind="visit_consultation"/)
  for (const editor of editors) {
    assert.match(editor, /initialTrackId=\{activeGenericTrack\.id\}/)
    assert.match(editor, /eligibleTracks=\{genericTracks\}/)
    assert.match(editor, /subjectScoped\s+visibleTrackId=\{activeGenericTrack\.id\}/)
  }
  assert.doesNotMatch(source, /data-registration-appointment-plan-action/)
  assert.doesNotMatch(source, /예약 및 과목별 결과 관리|레벨테스트 결과 보기|방문상담 예약 수정/)
  assert.doesNotMatch(stageSource, /예약 및 과목별 결과 관리|레벨테스트 결과 보기|방문상담 예약 수정/)
})

test("appointment editors have no separate expand or close action", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8")

  assert.doesNotMatch(source, /예약 및 과목별 결과 관리|레벨테스트 결과 보기|방문상담 예약 수정/)
  assert.doesNotMatch(source, /onClose=\{closeAppointmentEditor\}/)
})

test("phone and visit consultation completion share one inline subject outcome editor", async () => {
  const [application, actions] = await Promise.all([
    readRegistrationApplicationSource(),
    readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8"),
  ])
  const outcomeSource = sourceBetween(actions, "export function RegistrationConsultationOutcomeEditor", "export function RegistrationMigrationReviewEditor")
  const stageSource = sourceBetween(actions, "export function RegistrationTrackStageEditor", "export type RegistrationConsultationOutcomeEditorProps")
  assert.match(application, /RegistrationConsultationOutcomeEditor/)
  assert.match(application, /activeConsultationDirectorRef\.current\?\.saveApplication\(activeConsultationMode\.mode, openConsultation, isVisit && visit \? visit : undefined\)/)
  assert.match(actions, /async function saveApplication\(mode: "phone" \| "visit"[\s\S]*?saveRegistrationConsultationApplication\(\{ \.\.\.request, requestKey \}\)/)
  assert.doesNotMatch(outcomeSource, /saveRegistrationConsultationApplication|saveRegistrationConsultationDetails/)
  assert.match(actions, /saveRegistrationConsultationResult/)
  assert.match(outcomeSource, /consultationId: consultation\.id/)
  assert.match(actions, /value: "waiting", label: "대기"/)
  assert.match(actions, /value: "observation", label: "청강"/)
  assert.match(actions, /value: "enrollment", label: "등록"/)
  assert.match(actions, /value: "not_registered", label: "미등록"/)
  assert.match(outcomeSource, /className="grid grid-cols-2 gap-2 sm:grid-cols-5"/)
  assert.doesNotMatch(outcomeSource, /상담 완료일시/)
  assert.match(outcomeSource, /getRegistrationConsultationProgressSaveState/)
  assert.match(outcomeSource, /note: storedDraft\?\.note \?\? consultation\.note \?\? ""/)
  assert.match(outcomeSource, /savedNote: consultation\.note/)
  assert.match(outcomeSource, /draftNote: candidate\.note/)
  assert.match(outcomeSource, /useOwnedDirtyState\(!refreshPending && saveState\.editable && saveState\.dirty, onDirtyChange\)/)
  assert.match(outcomeSource, /<Label htmlFor=\{`\$\{subject\}-consultation-note`\}><span aria-hidden="true" className="text-destructive">\*<\/span> 상담 내용[\s\S]*?필수 입력<\/span><\/Label>/)
  assert.match(outcomeSource, /<Textarea[\s\S]*?id=\{`\$\{subject\}-consultation-note`\}/)
  assert.match(outcomeSource, /value=\{note\}[\s\S]*?onChange=\{\(event\) => updateDraft\(\{note: event\.target\.value\}\)\}/)
  assert.match(outcomeSource, /required\s+placeholder="상담 내용"\s+rows=\{6\}/)
  assert.match(outcomeSource, /JSON\.stringify\(\{ consultationId: consultation\.id, outcome, note, applyProgress: saveState\.applyProgress, revision: expectedWorkflowRevision, consultationUpdatedAt: consultation\.updatedAt \}\)/)
  assert.match(outcomeSource, /saveRegistrationConsultationResult\(\{[\s\S]*?consultationId: consultation\.id,[\s\S]*?outcome: outcome \|\| null,[\s\S]*?note,[\s\S]*?waitingKind: "",[\s\S]*?applyProgress: saveState\.applyProgress,[\s\S]*?classId: "",[\s\S]*?expectedWorkflowRevision,[\s\S]*?expectedConsultationUpdatedAt: consultation\.updatedAt,[\s\S]*?requestKey,/)
  assert.match(outcomeSource, /disabled=\{saving \|\| !saveState\.editable\}/)
  assert.match(outcomeSource, /aria-pressed=\{outcome === option\.value\}/)
  assert.doesNotMatch(outcomeSource, /outcome === "waiting"[\s\S]*?SubjectClassSelect/)
  assert.match(outcomeSource, /disabled=\{saving \|\| !saveState\.editable \|\| !canChooseOutcome\(option\.value\)\}/)
  assert.match(outcomeSource, /대기 정보를"\} 따로 저장해 주세요/)
  assert.doesNotMatch(outcomeSource, /getRegistrationWaitingKindOptions|setRegistrationWorkflowStatus/)
  assert.doesNotMatch(outcomeSource, /setClassId/)
  assert.match(outcomeSource, /onProgressSaved\?\.\(focus\)/)
  assert.match(outcomeSource, /await onReload\(\)[\s\S]*?finishRefresh\(\)/)
  assert.match(outcomeSource, /<RegistrationSaveButton[\s\S]*?dirty=\{saveState\.canSave\}[\s\S]*?cleanLabel=\{saveState\.label\}/)
  assert.match(outcomeSource, /!saveState\.editable && consultation\.status !== "completed"[\s\S]*?상담 책임자만 결과와 내용을 수정할 수 있습니다\./)
  assert.match(application, /editable=\{Boolean\(context\.permissions\.canManage \|\| context\.permissions\.canCompleteConsultation \|\| context\.permissions\.canEditConsultationResult\)\}/)
  assert.match(outcomeSource, /registration_access_denied[\s\S]*?상담 결과를 저장할 권한이 없습니다/)
  assert.doesNotMatch(outcomeSource, /<Dialog|<DialogContent/)
  assert.doesNotMatch(stageSource, /onOpenOutcome|전화상담 완료|방문상담 완료/)
  assert.doesNotMatch(application, /onOpenOutcome=\{/)
  assert.doesNotMatch(application, /청강 피드백을 불러오는 중입니다/)
  assert.match(application, /기존 청강 이력을 불러오는 중입니다/)
})

test("registration stage selects have subject-specific accessible names", async () => {
  const source = await readRegistrationApplicationSource()
  const subjectSelectSource = sourceBetween(source, "function SubjectClassSelect(", "function InquiryStageEditor(")
  const inquirySource = sourceBetween(source, "function InquiryStageEditor(", "export function RegistrationWaitingDetailsEditor(")
  const waitingSource = sourceBetween(source, "export function RegistrationWaitingDetailsEditor(", "export function RegistrationTrackStageEditor(")
  const migrationSource = source.slice(source.indexOf("export function RegistrationMigrationReviewEditor"))

  assert.match(subjectSelectSource, /label=\{`\$\{subject\} 수업 선택`\}/)
  assert.match(subjectSelectSource, /<RegistrationClassSelect/)
  assert.match(subjectSelectSource, /classes=\{matchingClasses\}/)
  assert.match(inquirySource, /aria-label=\{`\$\{track\.subject\} 대기 종류`\}/)
  assert.match(waitingSource, /data-registration-action-owner=\{`\$\{track\.subject\}:\$\{waitingKind\}`\}[\s\S]*?aria-label=\{`\$\{track\.subject\} \$\{label\}`\}/)
  assert.match(waitingSource, /!refreshPending && currentClass[\s\S]*?<SubjectClassSelect subject=\{track\.subject\} value=\{classId\} classOptions=\{activeClasses\}/)
  assert.match(migrationSource, /aria-label=\{`\$\{track\.subject\} 대기 종류`\}/)
})

test("appointment editors are part of the form without open-state scrolling", async () => {
  const source = await readRegistrationApplicationSource()
  assert.equal((source.match(/<RegistrationAppointmentEditor/g) || []).length, 3)
  for (const slot of ["levelTest", "levelTestResult", "visitBooking"]) assert.ok(source.includes(slot + "={"))
  assert.doesNotMatch(source, /appointmentEditorRef/)
})

test("active subject resolves its existing appointments without an expand state", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8")

  assert.match(source, /activeAppointmentActionPlans\.find\(\(plan\) => plan\.kind === "level_test"/)
  const activeVisit = sourceBetween(source, "const activeVisitPlan", "const unbookedConsultation")
  assert.match(activeVisit, /activeAppointmentActionPlans\.find\(\(plan\) => \(\s*plan\.kind === "visit_consultation" && plan\.appointmentId === openConsultation\?\.appointmentId/)
  assert.match(activeVisit, /item\.id === activeVisitPlan\.appointmentId\s*&& item\.taskId === detail\.task\.id && item\.kind === "visit_consultation" && item\.status === "scheduled"/)
  assert.match(source, /initialAppointmentId/)
  assert.doesNotMatch(source, /setAppointmentEditor|appointmentDraftParticipantTrackIds/)
})

test("subject tabs own appointment membership without an inner subject picker", async () => {
  const [application, appointment] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-appointment-editor.tsx", import.meta.url), "utf8"),
  ])
  assert.match(appointment, /subjectScoped\?: boolean/)
  assert.match(appointment, /subjectScoped = false/)
  assert.doesNotMatch(appointment, /<fieldset data-appointment-field="tracks"/)
  assert.doesNotMatch(application, /appointmentDraftParticipantTrackIds/)
  const editors = application.match(/<RegistrationAppointmentEditor\b[\s\S]*?\/>/g) ?? []
  assert.equal(editors.length, 3)
  for (const editor of editors) {
    assert.match(editor, /subjectScoped\s+visibleTrackId=\{activeGenericTrack\.id\}/)
    assert.match(editor, /initialTrackId=\{activeGenericTrack\.id\}/)
  }
})

test("appointment participant report helper keeps its TypeScript contract", async () => {
  const declarations = await readFile(new URL("../src/features/tasks/registration-track-model.d.ts", import.meta.url), "utf8")
  const participantReportDeclaration = sourceBetween(
    declarations,
    "export function getRegistrationAppointmentReportedTrackIds(",
    "export function getLatestRegistrationLevelTestActivityIds(",
  )

  assert.match(participantReportDeclaration, /editMode: "edit" \| "replace_remaining" \| "read_only"/)
  assert.match(participantReportDeclaration, /kind: "level_test" \| "visit_consultation"/)
  assert.match(participantReportDeclaration, /\): string\[\] \| null/)
})

test("phone completion does not call the visit reservation notification helper", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8")
  const outcomeBlock = sourceBetween(source, "export function RegistrationConsultationOutcomeEditor", "export function RegistrationMigrationReviewEditor")
  assert.match(outcomeBlock, /saveRegistrationConsultationResult/)
  assert.match(outcomeBlock, /onReload/)
  assert.doesNotMatch(outcomeBlock, /sendRegistrationVisitNotificationTarget/)
  assert.doesNotMatch(outcomeBlock, /consultation-notification/)
})

test("enrollment editor supports stable repeated subject rows and exact class detail hydration", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")
  assert.match(source, /export function RegistrationEnrollmentEditor/)
  assert.match(source, /track\.subject/)
  assert.match(source, /수업 추가/)
  assert.match(source, /loadOpsRegistrationClassDetail/)
  assert.match(source, /classDetailById/)
  assert.match(source, /loadingClassIds/)
  assert.match(source, /new Set\(draftRows\.map/)
  assert.match(await readFile(new URL("../src/features/tasks/registration-textbook-select.tsx", import.meta.url), "utf8"), /선택 안 함 · 이미 보유/)
  assert.match(source, /textbookExplicitlyCleared/)
  assert.match(source, /getSelectableRegistrationScheduleSessions/)
  assert.match(source, /saveRegistrationEnrollmentDetails/)
  assert.match(source, /setSaving\(true\)\s+onWarning\(""\)\s+try\s+\{\s+const saved = await saveRegistrationEnrollmentDetails/)
  assert.match(source, /enrollmentDetailRows/)
  assert.match(source, /submissionKeys\.getOrCreate\("enrollment-rows"/)
  assert.match(source, /sm:grid-cols/)
})

test("observation first lesson UI renders the approved compact copy before the picker and clears source on regular override", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")
  const editor = sourceBetween(source, "export function RegistrationEnrollmentEditor", "export type RegistrationAdmissionPanelProps")
  const calendar = sourceBetween(source, "function RegistrationStartScheduleCalendar", "function useScopedDirtyState")
  const suggestionIndex = editor.indexOf("최근 적합 청강")
  const pickerIndex = editor.indexOf("<RegistrationStartScheduleCalendar")

  assert.ok(suggestionIndex >= 0, "the compact suggestion is rendered")
  assert.ok(pickerIndex > suggestionIndex, "the suggestion is immediately before the first lesson picker")
  assert.match(editor, /참석 · 적합/)
  assert.match(editor, /첫 수업일 기본값에 반영했습니다\./)
  assert.match(editor, /applyRegistrationEnrollmentStartSelection/)
  assert.match(editor, /classStartSourceObservationId:\s*option\.source === "regular"[\s\S]*?\? ""/)
  assert.match(editor, /loadRegistrationEnrollmentStartObservation/)
  assert.doesNotMatch(editor, /latestDecisionObservation|\.attempts\b/)
  assert.match(calendar, /selectedSession\?\.sessionDate \|\| valueDate/)
  assert.match(calendar, /selectedSession\?\.label \|\| valueLabel/)
  assert.match(editor, /const currentMatchingObservation = permissions\.canManage && matchingObservation\?\.trackId === track\.id[\s\S]*?\? matchingObservation[\s\S]*?: null/)
  assert.equal((editor.match(/matchingObservation: currentMatchingObservation/g) || []).length, 3)
})

test("mounted observation first lesson suggestion fails closed in the permission downgrade commit", async () => {
  const hookHarness = createRegistrationEditorHookHarness()
  const observation = createControlledPromise()
  const RegistrationEnrollmentEditor = await loadMountedRegistrationEnrollmentEditor({
    hookHarness,
    loadObservation: () => observation.promise,
    loadClassDetails: async () => mountedRegistrationClassDetails(),
  })

  try {
    const managedProps = mountedRegistrationEditorProps()
    let view = hookHarness.render(RegistrationEnrollmentEditor, managedProps)
    hookHarness.flushEffects()
    findMountedRegistrationElement(
      view,
      (element) => element.props.label === "영어 수업 1 선택",
      "first class selection",
    ).props.onValueChange(MOUNTED_REGISTRATION_CLASS_ID)
    view = hookHarness.render(RegistrationEnrollmentEditor, managedProps)
    hookHarness.flushEffects()
    observation.resolve(mountedRegistrationObservation)
    await flushMountedRegistrationWork()
    view = hookHarness.render(RegistrationEnrollmentEditor, managedProps)
    const managedText = collectMountedRegistrationText(view).join(" ")
    assert.match(managedText, /최근 적합 청강/)
    const managedCalendar = findMountedRegistrationElement(
      view,
      (element) => element.props.subject === "영어" && element.props.rowIndex === 1 && Array.isArray(element.props.sessions),
      "first lesson calendar",
    )
    assert.equal(managedCalendar.props.valueDate, "2026-08-17")
    assert.equal(managedCalendar.props.sourceObservationId, MOUNTED_REGISTRATION_OBSERVATION_ID)
    hookHarness.flushEffects()

    const downgradedView = hookHarness.render(RegistrationEnrollmentEditor, mountedRegistrationEditorProps({
      permissions: { canManage: false },
    }))
    const synchronousPermissionCommit = collectMountedRegistrationText(downgradedView).join(" ")
    const downgradedCalendar = findMountedRegistrationElement(
      downgradedView,
      (element) => element.props.subject === "영어" && element.props.rowIndex === 1 && Array.isArray(element.props.sessions),
      "downgraded first lesson calendar",
    )
    assert.doesNotMatch(synchronousPermissionCommit, /최근 적합 청강|중2 영어 A반/)
    assert.equal(downgradedCalendar.props.sessions.some((option) => option.source === "observation"), false)
    assert.equal(downgradedCalendar.props.sourceObservationId, MOUNTED_REGISTRATION_OBSERVATION_ID, "the stored draft stays intact")
    hookHarness.flushEffects()
  } finally {
    hookHarness.cleanup()
  }
})

test("mounted observation first lesson defaults only the newly added initiating row", async () => {
  const hookHarness = createRegistrationEditorHookHarness()
  const RegistrationEnrollmentEditor = await loadMountedRegistrationEnrollmentEditor({
    hookHarness,
    loadObservation: async () => mountedRegistrationObservation,
    loadClassDetails: async () => mountedRegistrationClassDetails(),
  })
  const persistedProps = mountedRegistrationEditorProps({
    track: {
      ...mountedRegistrationEditorProps().track,
      enrollmentDetailRows: [{
        id: "persisted-row",
        classId: MOUNTED_REGISTRATION_CLASS_ID,
        textbookId: null,
        classStartDate: null,
        classStartSessionKey: null,
        classStartLessonSessionId: null,
        classStartSession: null,
        classStartSourceObservationId: null,
        sortOrder: 0,
      }],
    },
  })

  try {
    let view = hookHarness.render(RegistrationEnrollmentEditor, persistedProps)
    hookHarness.flushEffects()
    await flushMountedRegistrationWork()
    view = hookHarness.render(RegistrationEnrollmentEditor, persistedProps)
    let calendars = findMountedRegistrationElements(
      view,
      (element) => element.props.subject === "영어" && Array.isArray(element.props.sessions),
    )
    assert.equal(calendars.length, 1)
    assert.equal(calendars[0].props.sourceObservationId, "", "persisted blank ownership is never defaulted")
    hookHarness.flushEffects()

    findMountedRegistrationElement(
      view,
      (element) => element.props["aria-label"] === "영어 수업 추가",
      "add enrollment row action",
    ).props.onClick()
    view = hookHarness.render(RegistrationEnrollmentEditor, persistedProps)
    hookHarness.flushEffects()
    const classSelections = findMountedRegistrationElements(
      view,
      (element) => String(element.props.label || "").match(/^영어 수업 \d+ 선택$/),
    )
    assert.equal(classSelections.length, 2)
    classSelections[1].props.onValueChange(MOUNTED_REGISTRATION_CLASS_ID)
    view = hookHarness.render(RegistrationEnrollmentEditor, persistedProps)
    calendars = findMountedRegistrationElements(
      view,
      (element) => element.props.subject === "영어" && Array.isArray(element.props.sessions),
    )
    assert.equal(calendars.length, 2)
    assert.equal(calendars[0].props.sourceObservationId, "")
    assert.equal(calendars[1].props.sourceObservationId, MOUNTED_REGISTRATION_OBSERVATION_ID)
    assert.equal(collectMountedRegistrationText(view).filter((value) => value === "최근 적합 청강").length, 1)
    hookHarness.flushEffects()
  } finally {
    hookHarness.cleanup()
  }
})

test("mounted observation first lesson keeps a regular override through refresh and saves DB null", async () => {
  const hookHarness = createRegistrationEditorHookHarness()
  const saveCalls = []
  let observationLoads = 0
  const RegistrationEnrollmentEditor = await loadMountedRegistrationEnrollmentEditor({
    hookHarness,
    loadObservation: async () => {
      observationLoads += 1
      return mountedRegistrationObservation
    },
    loadClassDetails: async () => mountedRegistrationClassDetails(),
    saveEnrollmentDetails: async (input) => {
      saveCalls.push(input)
      return { trackId: input.trackId, rows: input.rows }
    },
  })
  const initialProps = mountedRegistrationEditorProps()

  try {
    let view = hookHarness.render(RegistrationEnrollmentEditor, initialProps)
    hookHarness.flushEffects()
    await flushMountedRegistrationWork()
    view = hookHarness.render(RegistrationEnrollmentEditor, initialProps)
    hookHarness.flushEffects()
    findMountedRegistrationElement(
      view,
      (element) => element.props.label === "영어 수업 1 선택",
      "first class selection",
    ).props.onValueChange(MOUNTED_REGISTRATION_CLASS_ID)
    view = hookHarness.render(RegistrationEnrollmentEditor, initialProps)
    hookHarness.flushEffects()
    await flushMountedRegistrationWork()
    view = hookHarness.render(RegistrationEnrollmentEditor, initialProps)
    let mountedText = collectMountedRegistrationText(view).join(" ")
    assert.match(mountedText, /8월 17일\s*·\s*중2 영어 A반\s*· 참석 · 적합/)
    let calendar = findMountedRegistrationElement(
      view,
      (element) => element.props.subject === "영어" && element.props.rowIndex === 1 && Array.isArray(element.props.sessions),
      "defaulted first lesson calendar",
    )
    assert.equal(calendar.props.valueDate, "2026-08-17")
    assert.equal(calendar.props.sourceObservationId, MOUNTED_REGISTRATION_OBSERVATION_ID)
    const regularOption = calendar.props.sessions.find((option) => option.source === "regular")
    assert.deepEqual({
      source: regularOption?.source,
      sessionDate: regularOption?.sessionDate,
      key: regularOption?.classStartSessionKey,
    }, {
      source: "regular",
      sessionDate: "2026-08-24",
      key: MOUNTED_REGISTRATION_FUTURE_SESSION_KEY,
    })
    hookHarness.flushEffects()

    calendar.props.onSelect(regularOption)
    view = hookHarness.render(RegistrationEnrollmentEditor, initialProps)
    mountedText = collectMountedRegistrationText(view).join(" ")
    assert.doesNotMatch(mountedText, /최근 적합 청강/)
    calendar = findMountedRegistrationElement(
      view,
      (element) => element.props.subject === "영어" && element.props.rowIndex === 1 && Array.isArray(element.props.sessions),
      "regular first lesson calendar",
    )
    assert.equal(calendar.props.valueDate, "2026-08-24")
    assert.equal(calendar.props.sourceObservationId, "")
    hookHarness.flushEffects()

    const refreshedProps = mountedRegistrationEditorProps({
      track: {
        ...initialProps.track,
        observationFeedbackRevision: 3,
        enrollmentDetailRows: [],
      },
    })
    view = hookHarness.render(RegistrationEnrollmentEditor, refreshedProps)
    hookHarness.flushEffects()
    await flushMountedRegistrationWork()
    view = hookHarness.render(RegistrationEnrollmentEditor, refreshedProps)
    mountedText = collectMountedRegistrationText(view).join(" ")
    assert.doesNotMatch(mountedText, /최근 적합 청강/)
    calendar = findMountedRegistrationElement(
      view,
      (element) => element.props.subject === "영어" && element.props.rowIndex === 1 && Array.isArray(element.props.sessions),
      "refreshed regular first lesson calendar",
    )
    assert.equal(calendar.props.valueDate, "2026-08-24")
    assert.equal(calendar.props.sourceObservationId, "")
    assert.equal(observationLoads, 2)
    hookHarness.flushEffects()

    findMountedRegistrationElement(
      view,
      (element) => element.props["aria-label"] === "영어 등록 정보 저장",
      "enrollment save action",
    ).props.onClick()
    await flushMountedRegistrationWork()
    assert.equal(saveCalls.length, 1)
    assert.equal(saveCalls[0].trackId, MOUNTED_REGISTRATION_TRACK_ID)
    assert.deepEqual(saveCalls[0].rows, [{
      classId: MOUNTED_REGISTRATION_CLASS_ID,
      textbookId: null,
      textbookIds: [],
      classStartDate: "2026-08-24",
      classStartSessionKey: MOUNTED_REGISTRATION_FUTURE_SESSION_KEY,
      classStartLessonSessionId: MOUNTED_REGISTRATION_FUTURE_LESSON_ID,
      classStartSession: "2회차",
      classStartSourceObservationId: null,
      sortOrder: 0,
    }])
  } finally {
    hookHarness.cleanup()
  }
})

test("mounted observation first lesson ignores an old-track delayed completion", async () => {
  const hookHarness = createRegistrationEditorHookHarness()
  const staleTrackLoad = createControlledPromise()
  const currentTrackLoad = createControlledPromise()
  let loadCount = 0
  const RegistrationEnrollmentEditor = await loadMountedRegistrationEnrollmentEditor({
    hookHarness,
    loadObservation: () => {
      loadCount += 1
      return loadCount === 1 ? staleTrackLoad.promise : currentTrackLoad.promise
    },
    loadClassDetails: async () => mountedRegistrationClassDetails(),
  })
  const firstTrackProps = mountedRegistrationEditorProps()
  const secondTrackId = "76000000-0000-4000-8000-000000000099"
  const secondTrackProps = mountedRegistrationEditorProps({
    taskId: "76000000-0000-4000-8000-000000000098",
    track: {
      ...firstTrackProps.track,
      id: secondTrackId,
      taskId: "76000000-0000-4000-8000-000000000098",
      enrollmentDetailRows: [],
    },
  })

  try {
    hookHarness.render(RegistrationEnrollmentEditor, firstTrackProps)
    hookHarness.flushEffects()
    let view = hookHarness.render(RegistrationEnrollmentEditor, secondTrackProps)
    hookHarness.flushEffects()
    view = hookHarness.render(RegistrationEnrollmentEditor, secondTrackProps)
    hookHarness.flushEffects()
    findMountedRegistrationElement(
      view,
      (element) => element.props.label === "영어 수업 1 선택",
      "current-track class selection",
    ).props.onValueChange(MOUNTED_REGISTRATION_CLASS_ID)
    view = hookHarness.render(RegistrationEnrollmentEditor, secondTrackProps)
    hookHarness.flushEffects()

    staleTrackLoad.resolve(mountedRegistrationObservation)
    await flushMountedRegistrationWork()
    view = hookHarness.render(RegistrationEnrollmentEditor, secondTrackProps)
    let calendar = findMountedRegistrationElement(
      view,
      (element) => element.props.subject === "영어" && element.props.rowIndex === 1 && Array.isArray(element.props.sessions),
      "current-track calendar after stale completion",
    )
    assert.equal(calendar.props.sourceObservationId, "")
    assert.equal(calendar.props.sessions.some((option) => option.source === "observation"), false)
    assert.doesNotMatch(collectMountedRegistrationText(view).join(" "), /최근 적합 청강/)
    hookHarness.flushEffects()

    const returnToFirstTrack = hookHarness.render(RegistrationEnrollmentEditor, firstTrackProps)
    calendar = findMountedRegistrationElement(
      returnToFirstTrack,
      (element) => element.props.subject === "영어" && element.props.rowIndex === 1 && Array.isArray(element.props.sessions),
      "returned first-track calendar before effects",
    )
    assert.equal(calendar.props.sourceObservationId, "")
    assert.equal(calendar.props.sessions.some((option) => option.source === "observation"), false)
    assert.doesNotMatch(collectMountedRegistrationText(returnToFirstTrack).join(" "), /최근 적합 청강/)
    hookHarness.flushEffects()
  } finally {
    hookHarness.cleanup()
    currentTrackLoad.resolve(null)
  }
})

test("observation first lesson editor keeps async ownership wiring and React state updaters pure", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")
  const editor = sourceBetween(source, "export function RegistrationEnrollmentEditor", "export type RegistrationAdmissionPanelProps")
  const loadEffect = sourceBetween(editor, "const observationFeedbackRevision", "const missingClassIds")
  const loadTransition = sourceBetween(loadEffect, "const eligibleClientKeys", "}).catch")
  const selectClass = sourceBetween(editor, "function selectClass", "function selectStartSession")
  const selectClassUpdater = sourceBetween(selectClass, "setDraftRows((current) => {", "\n    })")
  const addRow = sourceBetween(editor, "function addRow", "function retryClassDetail")
  const addRowStateUpdate = addRow.slice(addRow.indexOf("setDraftRows"))

  assert.match(loadEffect, /if \(!owner\.owns\(token, track\.id\)\) return/)
  assert.match(loadEffect, /return \(\) => owner\.release\(token\)/)
  assert.match(loadTransition, /setDraftRows\(\(current\) => applyRegistrationEnrollmentStartDefault\(current, observationOption/)
  assert.doesNotMatch(loadTransition, /observationDefaultEligibleClientKeysRef\.current\.(?:add|delete)/)
  assert.doesNotMatch(selectClassUpdater, /observationDefaultEligibleClientKeysRef\.current\.(?:add|delete)/)
  assert.match(addRow, /observationDefaultEligibleClientKeysRef\.current\.add\(row\.clientKey\)[\s\S]*?setDraftRows/)
  assert.doesNotMatch(addRowStateUpdate, /observationDefaultEligibleClientKeysRef\.current\.(?:add|delete)/)
})

test("observation first lesson async ownership rejects old track completions and released generations", () => {
  const createOwner = registrationTrackModel.createRegistrationEnrollmentStartLoadOwner
  assert.equal(typeof createOwner, "function")
  const owner = createOwner()
  const trackA = owner.begin("track-a")
  assert.equal(owner.owns(trackA, "track-a"), true)

  const trackB = owner.begin("track-b")
  assert.equal(owner.owns(trackA, "track-a"), false)
  assert.equal(owner.owns(trackA, "track-b"), false)
  assert.equal(owner.owns(trackB, "track-b"), true)

  owner.release(trackB)
  assert.equal(owner.owns(trackB, "track-b"), false)
})

test("stale observation first lesson save errors stay private and keep a stable Korean recovery message", () => {
  const getMessage = registrationTrackModel.getRegistrationEnrollmentStartSaveErrorMessage
  assert.equal(typeof getMessage, "function")
  const message = getMessage({
    code: "23514",
    message: "registration_observation_class_start_source_invalid: internal row 42",
    details: "select * from public.ops_registration_observations",
  }, "수업 정보를 저장하지 못했습니다.")

  assert.equal(message, "청강 회차 정보가 변경되었습니다. 현재 수업 일정을 다시 선택해 주세요.")
  assert.doesNotMatch(message, /23514|registration_|ops_registration|select/i)
  assert.equal(
    getMessage(new Error("registration_invalid_source_state"), "fallback"),
    "등록 상태가 변경되었습니다. 최신 내용을 다시 불러와 주세요.",
  )
  assert.equal(getMessage(new Error("네트워크 오류"), "fallback"), "네트워크 오류")
})

test("enrollment save rejection uses the private stale-source message without replacing the draft", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")
  const editor = sourceBetween(source, "export function RegistrationEnrollmentEditor", "export type RegistrationAdmissionPanelProps")
  const saveRows = sourceBetween(editor, "async function saveRows", "async function cancelPersistedEnrollment")
  const catchBlock = sourceBetween(saveRows, "} catch (error) {", "} finally")

  assert.match(catchBlock, /if \(!isCurrentEditableScope\(\)\) return\s*const message = getRegistrationEnrollmentStartSaveErrorMessage\(error, "수업 정보를 저장하지 못했습니다\."\)\s*setRowsValidationError\(message\)\s*onWarning\(message\)/)
  assert.doesNotMatch(catchBlock, /setDraftRows|initialDraftRowsRef|canonicalDraftRows/)
})

test("enrollment workspace delegates workflow status changes to the subject status selector", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")
  assert.doesNotMatch(source, /routeRegistrationEnrollmentDecision/)
  assert.doesNotMatch(source, /등록 대신 다른 단계로 이동/)
})

test("enrollment workspace keeps status routing out of the enrollment form", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")
  const renderedEnrollment = sourceBetween(source, "  return (\n    <section ref={sectionRef}", "\n}\n\nexport type RegistrationAdmissionPanelProps")
  assert.doesNotMatch(renderedEnrollment, /등록 대신 다른 단계로 이동/)
  assert.doesNotMatch(renderedEnrollment, />대기로 전환</)
  assert.doesNotMatch(renderedEnrollment, />미등록 완료</)
  assert.doesNotMatch(renderedEnrollment, /등록 결정 후 대기 종류/)
  assert.match(source, /aria-label=\{`\$\{track\.subject\} 등록 정보 저장`\}/)
  assert.match(renderedEnrollment, /<RegistrationSaveButton[\s\S]*?dirty=\{rowsDirty\}[\s\S]*?cleanLabel=\{draftRows\.some\(\(row\) => row\.classId\) \? "저장됨" : "수업을 선택하세요"\}/)
})

test("appointment editor keeps an unchanged or empty reservation quiet until a field changes", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-appointment-editor.tsx", import.meta.url), "utf8")
  assert.match(source, /<RegistrationSaveButton[\s\S]*?dirty=\{appointmentDirty \|\| externalDirty\}[\s\S]*?cleanLabel=\{appointment \? "저장됨" : "예약 정보를 입력하세요"\}/)
})

test("admission processing keeps four freely editable checklist rows and a dedicated completion button beside an explicit message action", async () => {
  const [progress, enrollment] = await Promise.all([
    readAdmissionProgressSource(),
    readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8"),
  ])
  const panel = enrollment.slice(enrollment.indexOf("export function RegistrationAdmissionPanel"))
  const labels = [
    "입학신청서 발송",
    "메이크에듀 등록(수업, 교재)",
    "청구서 발송",
    "수납 완료 확인",
  ]

  assert.match(progress, /export function RegistrationAdmissionChecklist/)
  assert.equal((progress.match(/<input/g) || []).length, 1)
  assert.match(progress, /type="checkbox"/)
  assert.match(progress, /REGISTRATION_ADMISSION_CHECKLIST_ITEMS\.map/)
  assert.match(progress, /checked=\{checklist\[item\.key\]\}/)
  assert.match(progress, /onChange=\{\(event\) => onCheckedChange\(item\.key, event\.target\.checked\)\}/)
  assert.doesNotMatch(progress, /aria-current|locked|active|pending|optional|content|statusLabel/)
  assert.doesNotMatch(progress, /registrationCompleted/)

  for (const label of labels) assert.match(progress, new RegExp(label.replace(/[()]/g, "\\$&")))
  assert.equal((panel.match(/\n\s*<RegistrationAdmissionChecklist\n/g) || []).length, 1)
  assert.match(panel, /setRegistrationAdmissionChecklistItem\(\{/)
  assert.match(panel, /taskId,[\s\S]*?item,[\s\S]*?checked,[\s\S]*?requestKey/)
  assert.match(panel, /actionLabel="등록 완료"/)
  assert.match(panel, /aria-label=\{`\$\{completion\.track\.subject\} 등록 완료`\}/)
  for (const removedAction of [
    "startRegistrationAdmissionBatch",
    "setRegistrationEnrollmentMakeedu",
    "advanceRegistrationAdmissionBatch",
    "completeRegistrationAdmissionBatch",
    "cancelRegistrationAdmissionBatch",
    "RegistrationAdmissionProgress",
    "입학 처리 취소",
    "이전 입학 처리",
  ]) assert.doesNotMatch(panel, new RegExp(removedAction))
  assert.doesNotMatch(panel, /checklist\.(?:applicationSent|makeeduRegistered|invoiceSent|paymentConfirmed|registrationCompleted)[\s\S]{0,160}disabled/)
})

test("admission preview is independent of checklist edits and unavailable to read-only viewers", async () => {
  const hookHarness = createRegistrationEditorHookHarness()
  const saves = []
  const previews = []
  const Panel = await loadMountedRegistrationEnrollmentEditor({
    hookHarness,
    componentName: "RegistrationAdmissionPanel",
    setAdmissionChecklist: async (input) => {
      saves.push(input)
      return { checklist: { ...props.checklist, [input.item]: input.checked } }
    },
  })
  const props = {
    taskId: "fixture-task-multiple-classes",
    checklist: { applicationSent: false, makeeduRegistered: false, invoiceSent: false, paymentConfirmed: false, registrationCompleted: false },
    permissions: { canManage: true, readOnly: false },
    onOpenCustomerMessage: (target) => previews.push(target),
    onWarning: (message) => assert.fail(message),
  }
  const render = (nextProps = props) => {
    const tree = hookHarness.render(Panel, nextProps)
    hookHarness.flushEffects()
    return tree
  }
  const isPreview = (node) => collectMountedRegistrationText(node).join("") === "입학신청서 알림톡" && typeof node.props.onClick === "function"
  try {
    let tree = render()
    const action = findMountedRegistrationElement(tree, isPreview, "admission preview action")
    action.props.onClick()
    assert.deepEqual(previews, [{ messageKind: "admission_application", sourceId: props.taskId }])
    assert.equal(saves.length, 0, "opening preview must not check or send anything")
    const checklist = findMountedRegistrationElement(tree, (node) => typeof node.props.onCheckedChange === "function", "independent checklist")
    checklist.props.onCheckedChange("applicationSent", true)
    await flushMountedRegistrationWork()
    tree = render()
    assert.equal(saves.length, 1)
    assert.equal(saves[0].item, "applicationSent")
    assert.equal(saves[0].checked, true)
    assert.equal(previews.length, 1, "checking applicationSent must not open or send a message")
    findMountedRegistrationElement(tree, isPreview, "admission preview after manual checkbox")
    for (const permissions of [{ canManage: false, readOnly: true }, { canManage: true, readOnly: true }]) {
      assert.equal(findMountedRegistrationElements(render({ ...props, permissions }), isPreview).length, 0)
    }
    assert.equal(findMountedRegistrationElements(render({ ...props, onOpenCustomerMessage: undefined }), isPreview).length, 0)
  } finally {
    hookHarness.cleanup()
  }
})

test("admission checklist renders the four operational rows independently while completion uses an explicit button", async () => {
  const { RegistrationAdmissionChecklist } = await loadAdmissionProgressRuntime()
  const html = renderToStaticMarkup(createElement(RegistrationAdmissionChecklist, {
    checklist: {
      applicationSent: false,
      makeeduRegistered: false,
      invoiceSent: false,
      paymentConfirmed: true,
      registrationCompleted: false,
    },
    editable: true,
    savingItems: new Set(),
    onCheckedChange: () => undefined,
  }))
  const rows = html.match(/<li\b[\s\S]*?<\/li>/g) || []

  assert.equal(rows.length, 4)
  assert.equal((html.match(/type="checkbox"/g) || []).length, 4)
  assert.equal((html.match(/disabled=""/g) || []).length, 0)
  assert.doesNotMatch(rows[0], /checked=""/)
  assert.doesNotMatch(rows[1], /checked=""/)
  assert.doesNotMatch(rows[2], /checked=""/)
  assert.match(rows[3], /checked=""/)
  assert.doesNotMatch(html, /등록 완료/)
})

test("the legacy registration detail does not render a second dependent admission checklist", async () => {
  const source = await readWorkspaceSource()

  assert.doesNotMatch(source, /RegistrationOperationsChecklistChips/)
  assert.doesNotMatch(source, /getRegistrationChecklistAvailability|getMissingRegistrationCheckLabels/)
  assert.doesNotMatch(source, /입학신청서 알림톡 \(선택\)|입학 처리 정보/)
  assert.match(source, /<RegistrationApplication/)
})

test("browser fixture mirrors message-independent identity editing locks", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-track-fixtures.ts", import.meta.url), "utf8")
  const lock = sourceBetween(
    source,
    "function fixtureRegistrationIdentityFrozen",
    "function fixtureRegistrationTrackRemovalBlocked",
  )

  assert.doesNotMatch(lock, /admissionNoticeSent/)
  assert.match(lock, /detail\.admissionBatches\.length > 0/)
  assert.match(lock, /enrollment\.status === "planned" && enrollment\.admissionBatchId === null/)
  assert.match(lock, /detail\.admissionApplicationMessageClaimActive/)
})

test("unified track editor and workspace mount subject rows plus one case-level admission panel", async () => {
  const trackEditor = await readRegistrationApplicationSource()
  assert.match(trackEditor, /RegistrationEnrollmentTrackEditor/)
  assert.match(trackEditor, /track=\{track\}/)
  assert.match(trackEditor, /enrollments=\{detail\.enrollments/)
  assert.equal((trackEditor.match(/<RegistrationAdmissionPanel/g) || []).length, 1)

  const shell = await readWorkspaceSource()
  assert.match(shell, /<RegistrationApplication/)
  assert.match(shell, /customerMessageClient=\{/)
  assert.doesNotMatch(shell, /<RegistrationAdmissionPanel/)
})

test("canonical registration editors keep messaging outside the admission checklist", async () => {
  const [appointment, observation, actions, enrollment, application] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-appointment-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-observation-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
  ])

  assert.equal((application.match(/<RegistrationAlimtalkPreviewDialog/g) || []).length, 1)
  assert.match(application, /useState<RegistrationCustomerMessageTarget \| null>\(null\)/)
  assert.match(application, /client=\{customerMessageClient\}/)
  assert.match(application, /viewerRole=\{viewerRole \|\| "assistant"\}/)
  assert.match(application, /triggerRef=\{customerMessageTriggerRef\}/)
  assert.match(application, /if \(!canManageCase\) return[\s\S]*setCustomerMessageTarget\(target\)/)
  assert.match(application, /const activeCustomerMessageTarget = canManageCase && customerMessageTarget/)
  assert.equal((application.match(/canOpenCustomerMessage=\{canManageAppointments\}/g) || []).length, 2)
  assert.match(application, /const reloadAfterCustomerMessageSend = useCallback\(async \(\) => \{[\s\S]*await onReload\(\)/)
  assert.match(application, /onSendSuccess=\{async \(\) => \{[\s\S]*reloadAfterCustomerMessageSend\(\)/)

  const appointmentSave = appointment.indexOf("<RegistrationSaveButton")
  const bookingTrigger = appointment.indexOf("예약 안내 알림톡", appointmentSave)
  const reminderTrigger = appointment.indexOf("리마인드 알림톡", appointmentSave)
  assert.ok(appointmentSave >= 0 && bookingTrigger > appointmentSave)
  assert.equal(reminderTrigger, -1)
  assert.doesNotMatch(appointment, /오전 10시 발송 예정|리마인드 대상 아님|리마인드 취소/)
  assert.doesNotMatch(appointment, /예약과 예정된 리마인드가 취소됩니다/)
  assert.match(appointment, /저장된 예약 사실만 취소합니다\. 고객·관리 알림은 별도 명시 발송이며 자동으로 전송되지 않습니다\./)
  assert.match(appointment, /과거 고객 리마인드 발송 이력/)
  assert.match(appointment, /messageKind: kind === "level_test" \? "level_test_booking" : "visit_consultation_booking",\s*sourceId: appointment\.id/)
  assert.doesNotMatch(appointment, /booking_bundle/)
  assert.doesNotMatch(appointment, /messageKind: "appointment_reminder"/)
  assert.match(appointment, /const notificationActionBlocked = appointmentDirty[\s\S]*?\|\| externalDirty[\s\S]*?\|\| Boolean\(conflict\)/)
  assert.match(appointment, /const customerMessageBlocked = readOnly[\s\S]*?\|\| notificationActionBlocked[\s\S]*?appointment\?\.status !== "scheduled"/)
  assert.match(appointment, /예약을 저장한 뒤 알림톡을 보낼 수 있습니다\./)
  assert.match(appointment, /canOpenCustomerMessage\?: boolean/)
  assert.match(appointment, /\{canOpenCustomerMessage \? \([\s\S]*예약 안내 알림톡/)
  const customerMessageControls = appointment.slice(
    appointment.indexOf("{canOpenCustomerMessage ? ("),
    appointment.indexOf("</>", appointment.indexOf("{canOpenCustomerMessage ? (")),
  )
  assert.equal((customerMessageControls.match(/size="form"/g) || []).length, 1)

  assert.match(observation, /messageKind: "observation_booking", sourceId: current\.observationId/)
  assert.match(observation, /messageKind: "observation_booking",\s*sourceId: savedObservation\.observationId/)
  assert.doesNotMatch(observation, /booking_bundle/)

  const waiting = sourceBetween(actions, "export function RegistrationWaitingDetailsEditor", "function TerminalStageEditor")
  const waitingSave = waiting.indexOf("<RegistrationSaveButton")
  const waitingTrigger = waiting.indexOf("대기 안내 알림톡", waitingSave)
  assert.ok(waitingSave >= 0 && waitingTrigger > waitingSave)
  assert.match(waiting, /messageKind: "waiting_notice", sourceId: track\.id/)
  assert.match(waiting, /permissions\.canManage/)
  assert.match(waiting, /savedWaitingComplete && onOpenCustomerMessage \? \(\s*<Button[\s\S]*?disabled=\{waitingDirty \|\| saving \|\| refreshPending\}/)
  assert.match(waiting, /size="form"[\s\S]*대기 안내 알림톡/)

  const admission = enrollment.slice(enrollment.indexOf("export function RegistrationAdmissionPanel"))
  assert.match(admission, /permissions\.canManage/)
  assert.match(admission, /<RegistrationAdmissionChecklist/)
  assert.match(admission, /입학신청서 알림톡/)
  assert.match(admission, /messageKind: "admission_application", sourceId: taskId/)
  assert.doesNotMatch(admission, /onSendAdmissionMessage|onReconcileAdmissionMessage|onReleaseAdmissionMessageRetry|제공사 확인 증빙|재발송 허용/)
  assert.match(application, /onOpenCustomerMessage=\{admissionEditable \? openCustomerMessage : undefined\}/)

  assert.equal((application.match(/onOpenCustomerMessage=\{openCustomerMessage\}/g) || []).length, 3)
  assert.match(application, /onOpenCustomerMessage=\{canManageCase \? openCustomerMessage : undefined\}/)
  assert.doesNotMatch(application, /admissionActions/)
})

test("always-open appointment and enrollment editors use disjoint React key namespaces", async () => {
  const [detail, actions] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8"),
  ])

  assert.match(detail, /key=\{`level_test:/)
  assert.match(detail, /key=\{`visit_consultation:/)
  assert.match(actions, /<RegistrationEnrollmentEditor[\s\S]*?key=\{`enrollment:/)
  assert.doesNotMatch(detail, /<RegistrationTrackStageEditor/)
})

test("enrollment stages show the real work surface without a redundant placeholder or director row", async () => {
  const source = await readRegistrationApplicationSource()
  const stageEditor = sourceBetween(
    source,
    "export function RegistrationTrackStageEditor(",
    "\nexport type RegistrationConsultationOutcomeEditorProps",
  )

  assert.match(stageEditor, /\["not_registered", "inquiry_closed"\]\.includes\(track\.status\)[\s\S]*?<TerminalStageEditor/)
  assert.match(stageEditor, /\["enrollment_decided", "enrollment_processing", "registered"\]\.includes\(track\.status\)[\s\S]*?return null/)
  assert.doesNotMatch(stageEditor, /전용 입력 화면|현재 상태와 권한/)
  assert.doesNotMatch(source, /REGISTRATION_DIRECTOR_VISIBLE_STATUSES/)
  assert.match(source, /inquiry=\{\([\s\S]*?<RegistrationTrackDirectorSection/)
  assert.match(source, /section === "placement" && placementMode === "registration"[\s\S]*?<RegistrationEnrollmentTrackEditor[\s\S]*?permissions=\{currentEnrollmentWindowComplete\s*\? permissions/)
  assert.doesNotMatch(source, /section === "consultation" && !context\.track\.migrationReviewRequired/)
})

test("committed enrollment saves recover refresh without resubmitting mutations", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")
  const enrollmentBlock = sourceBetween(source, "export function RegistrationEnrollmentEditor", "export type RegistrationAdmissionPanelProps")
  assert.match(source, /const REGISTRATION_REFRESH_TIMEOUT_MS = 10_000/)
  assert.match(source, /function withRegistrationRefreshTimeout[\s\S]*?Promise\.race/)
  assert.match(enrollmentBlock, /async function retryEnrollmentReload/)
  assert.match(enrollmentBlock, /await withRegistrationRefreshTimeout\(onReload\(\)\)[\s\S]*setOwnerRefreshPending\(owner, false\)[\s\S]*catch[\s\S]*setOwnerRefreshPending\(owner, true\)/)
  assert.doesNotMatch(enrollmentBlock, /setOwnerRefreshPending\([^,]+, true\)\s*\n\s*await reloadCommitted/)
  assert.match(source, /onClick=\{\(\) => void retryEnrollmentReload\(\{ kind: "rows" \}\)\}/)
  assert.doesNotMatch(source, /retryAdmissionReload|setBatchRefreshPending|setMessageRefreshPending/)
})

test("registered add-class starts empty and cannot submit an empty draft list", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")
  assert.match(source, /track\.status === "enrollment_decided"[\s\S]*createRegistrationEnrollmentDraft/)
  assert.match(source, /<RegistrationSaveButton[\s\S]*?dirty=\{rowsDirty\}[\s\S]*?blocked=\{rowsRefreshPending \|\| textbookDefaultsPending \|\| draftRows\.length === 0\}/)
  assert.match(source, /if \(blockers\.length > 0\)[\s\S]*?\.focus\(\)/)
  assert.match(source, /row\.id === null && draftRows\.length === 1 && track\.status === "enrollment_decided"/)
})

test("persisted planned rows cancel explicitly and class detail failures can be retried", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")
  assert.match(source, /row\.id === null \? "삭제" : "수강 취소"/)
  assert.match(source, /row\.id === null[\s\S]*setCancelEnrollmentId\(row\.id\)/)
  assert.match(source, /classDetailRetryToken/)
  assert.match(source, /수업 일정 다시 불러오기/)
  assert.match(source, /activeEnrollmentRows/)
})

test("enrollment cancellation UI consumes the canonical history classifier", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")
  assert.match(source, /getRegistrationEnrollmentCancellationState/)
  assert.match(source, /selectedEnrollmentCancellation\.requiresDestination/)
  assert.doesNotMatch(source, /const otherActiveRows/)
  assert.match(source, /setCancelDestination\(""\)[\s\S]*setCancelEnrollmentId\(row\.id\)/)
  assert.doesNotMatch(source, /getRegistrationAdmissionBatchCancellationGroups|setCancelBatchOpen/)
})

test("an unrelated subject open batch does not block registered draft editing", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")
  const editorBlock = sourceBetween(source, "export function RegistrationEnrollmentEditor", "export type RegistrationAdmissionPanelProps")
  const canEditBlock = sourceBetween(editorBlock, "const canEditRows", "const selectedCancelEnrollment")
  assert.match(canEditBlock, /permissions\.canManage[\s\S]*?&& !rowsRefreshPending/)
  assert.doesNotMatch(canEditBlock, /trackHasOpenBatch|openBatch/)
  assert.match(editorBlock, /if \(!isCurrentEditableScope\(\)[\s\S]*?\|\| !enrollment \|\| saving \|\| cancellationRefreshPending \|\| trackHasOpenBatch\) return/)
  const service = await readFile(new URL("../src/features/tasks/registration-track-service.ts", import.meta.url), "utf8")
  const saveBlock = sourceBetween(service, "async function saveRegistrationEnrollmentRows", "async function claimRegistrationAdmissionMessage")
  assert.doesNotMatch(saveBlock, /admissionBatches|hasOtherOpenBatch/)
})

test("persisted null textbooks remain explicitly cleared after editor remount", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")
  assert.match(source, /restoreRegistrationEnrollmentDraft/)
  assert.doesNotMatch(source, /textbookExplicitlyCleared:\s*false,\s*\n\s*textbookId:\s*enrollment\.textbookId/)
})

test("read-only admission viewers see checklist status without mutation buttons", async () => {
  const { RegistrationAdmissionChecklist } = await loadAdmissionProgressRuntime()
  const html = renderToStaticMarkup(createElement(RegistrationAdmissionChecklist, {
    checklist: {
      applicationSent: true,
      makeeduRegistered: false,
      invoiceSent: true,
      paymentConfirmed: false,
      registrationCompleted: true,
    },
    editable: false,
    savingItems: new Set(),
    onCheckedChange: () => undefined,
  }))
  assert.equal((html.match(/type="checkbox"/g) || []).length, 4)
  assert.equal((html.match(/disabled=""/g) || []).length, 4)
  assert.equal((html.match(/checked=""/g) || []).length, 2)
})

test("admission panel leaves provider recovery timing to the shared dialog", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")
  assert.doesNotMatch(source, /useAdmissionRecoveryAvailable|getRegistrationAdmissionRecoveryDelayMs/)
  assert.doesNotMatch(source, /재발송 허용|onReleaseAdmissionMessageRetry/)
})

test("enrollment saves lock after a committed refresh failure", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")
  assert.match(source, /<RegistrationSaveButton[\s\S]*?blocked=\{rowsRefreshPending \|\| textbookDefaultsPending \|\| draftRows\.length === 0\}/)
  assert.doesNotMatch(source, /batchRefreshPending|messageRefreshPending/)
})

test("enrollment form contains no secondary decision-routing controls", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")
  assert.doesNotMatch(source, /등록 대신 다른 단계로 이동/)
  assert.doesNotMatch(source, />단계 변경</)
})

test("registration application owns the exact stable dirty-key aggregates", async () => {
  const source = await readRegistrationApplicationSource()
  const editor = await readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8")

  assert.match(editor, /useRef<Set<RegistrationApplicationDirtyKey>>\(new Set\(\)\)/)
  assert.match(editor, /updateRegistrationApplicationDirtyKeys/)
  assert.match(editor, /onDirtyChangeRef\.current\?\.\(next\.size > 0\)/)
  for (const key of [
    "inquiry:editor",
    "level_test:track-${trackId}",
    "consultation:track-${context.track.id}",
    "placement:track-${track.id}",
  ]) assert.ok(source.includes(key), `missing dirty owner ${key}`)
  assert.match(editor, /getRegistrationEnrollmentDirtyKey\(track\.id, scope\)/)
  assert.match(editor, /level_test:appointment-/)
  assert.match(editor, /consultation:appointment-/)
})

test("every local registration editor reports dirty state through its owner", async () => {
  const actions = await readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8")
  const appointment = await readFile(new URL("../src/features/tasks/registration-appointment-editor.tsx", import.meta.url), "utf8")
  const enrollment = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")
  const inquiry = await readFile(new URL("../src/features/tasks/registration-application-inquiry-section.tsx", import.meta.url), "utf8")

  assert.ok((actions.match(/onDirtyChange\?: \(dirty: boolean\) => void/g) || []).length >= 7)
  assert.match(appointment, /onDirtyChange\?: \(dirty: boolean\) => void/)
  assert.match(appointment, /onTrackDirtyChange\?: \(trackId: string, dirty: boolean\) => void/)
  assert.match(enrollment, /RegistrationEnrollmentEditorProps[\s\S]*?onDirtyChange\?: \(scope: RegistrationEnrollmentDirtyScope, dirty: boolean\) => void/)
  assert.doesNotMatch(enrollment, /RegistrationAdmissionPanelProps[\s\S]*?onDirtyChange/)
  assert.match(inquiry, /onDirtyChange\?: \(dirty: boolean\) => void/)
})

test("sibling canonical reloads preserve editor drafts and dirty membership", async () => {
  const editor = await readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8")
  const actions = await readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8")

  assert.doesNotMatch(editor, /key=\{`stage:\$\{track\.id\}:\$\{track\.status\}:\$\{track\.waitingKind\}`\}/)
  assert.doesNotMatch(editor, /detail\.enrollments\.map\(\(enrollment\)/)
  assert.doesNotMatch(editor, /appointmentActivitySignature/)
  assert.match(actions, /useOwnedDirtyState/)
  assert.match(editor, /key=\{`consultation:\$\{context\.latestConsultation\.id\}`\}/)
  assert.doesNotMatch(editor, /key=\{`consultation:[^`]*updatedAt/)
  const outcome = sourceBetween(actions, "export function RegistrationConsultationOutcomeEditor", "export function RegistrationMigrationReviewEditor")
  assert.match(outcome, /const staleDraft = draft\.revision !== null && \(draft\.revision !== track\.workflowRevision \|\| draft\.updatedAt !== consultation\.updatedAt\)/)
  assert.match(outcome, /const revision = evaluateDraft\(candidate\)\.dirty \? draft\.revision \?\? track\.workflowRevision : null/)
  assert.match(outcome, /if \(consultation\.trackId !== track\.id \|\| !saveState\.canSave \|\| staleDraft \|\| blockedOutcome \|\| saving \|\| refreshPending\) return/)
  assert.match(outcome, /useOwnedDirtyState\(!refreshPending && saveState\.editable && saveState\.dirty, onDirtyChange\)/)
})

test("inline consultation completion exposes the locked Task 6 interface and recovery copy", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8")
  const outcome = sourceBetween(source, "export type RegistrationConsultationOutcomeEditorProps", "export function RegistrationMigrationReviewEditor")

  assert.match(outcome, /subject: RegistrationSubject/)
  assert.match(outcome, /editable: boolean/)
  assert.match(outcome, /onDirtyChange\?: \(dirty: boolean\) => void/)
  assert.match(source, /const COMMITTED_REFRESH_ERROR = "저장은 완료됐지만 최신 내용을 불러오지 못했습니다"/)
  assert.match(outcome, /\{COMMITTED_REFRESH_ERROR\}/)
  assert.match(outcome, /최신 내용 다시 불러오기/)
  assert.doesNotMatch(outcome, /Dialog|DialogContent|onOpenChange/)
})

test("section validation is local, Korean, and focuses its first invalid control", async () => {
  const actions = await readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8")
  const appointment = await readFile(new URL("../src/features/tasks/registration-appointment-editor.tsx", import.meta.url), "utf8")
  const enrollment = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")

  for (const source of [actions, appointment, enrollment]) {
    assert.match(source, /role="alert"/)
    assert.match(source, /\.focus\(\)/)
  }
  assert.match(actions, /입력하세요|선택하세요/)
  assert.match(appointment, /예약 일시와 장소를 모두 입력하세요/)
  assert.match(enrollment, /수업 정보를 확인하세요/)
  assert.match(enrollment, /rowsValidationError && rowBlockers\.length > 0/)
})

test("consultation detail stays compact and omits explanatory card copy already implied by the controls", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8")

  assert.doesNotMatch(source, /전화상담은 예약 없이 담당자가 순서대로 처리합니다/)
  assert.doesNotMatch(source, /상담 기록만 저장합니다\. 진행상태와 대기 반은 별도로 정합니다/)
  assert.doesNotMatch(source, /\[\{track\.subject\}\] 전화상담 대기|\[\{subject\}\].*상담.*결과/)
  assert.match(source, /className="grid min-w-0 gap-3" aria-label=\{`\$\{track\.subject\} 상담 대기`\}/)
  assert.match(source, /<section data-registration-action-owner=\{`\$\{subject\}:consultation-outcome-save`\} className="grid gap-4" aria-label=\{subject \+ " 상담 결과"\}/)
})

test("waiting and enrollment facts stay directly editable during legacy attribution review", async () => {
  const [application, actions] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8"),
  ])

  assert.match(actions, /export function RegistrationWaitingDetailsEditor/)
  assert.match(application, /<RegistrationWaitingDetailsEditor/)
  assert.match(application, /<RegistrationEnrollmentTrackEditor/)
  assert.doesNotMatch(application, /if \(track\.migrationReviewRequired\) return section === "placement"/)
  assert.doesNotMatch(application, /if \(track\.migrationReviewRequired\) return null/)
  assert.doesNotMatch(application, /context\.state\.currentSection !== section\) return null/)
})

test("subject-owned controls name their subject and keep mobile primary actions after inputs", async () => {
  const actions = await readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8")
  const appointment = await readFile(new URL("../src/features/tasks/registration-appointment-editor.tsx", import.meta.url), "utf8")
  const enrollment = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")
  const consultation = sourceBetween(actions, "export type RegistrationConsultationOutcomeEditorProps", "export function RegistrationMigrationReviewEditor")
  const enrollmentRows = sourceBetween(enrollment, "export function RegistrationEnrollmentEditor", "export type RegistrationAdmissionPanelProps")

  assert.match(consultation, /aria-label=\{`\$\{subject\} 상담 결과 저장`\}/)
  assert.match(appointment, /aria-label=\{`\$\{track\?\.subject \|\| "과목"\} 레벨테스트 결과 링크`\}/)
  assert.match(enrollmentRows, /label=\{`\$\{track\.subject\} 수업 \$\{index \+ 1\} 선택`\}/)
  assert.ok(consultation.indexOf("outcome") < consultation.indexOf("상담 결과 저장"))
  assert.ok(enrollmentRows.indexOf("draftRows.map") < enrollmentRows.indexOf("등록 정보 저장"))
})

test("catalog failures retain a local retry without blocking an explicit nullable director edit", async () => {
  const actions = await readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8")
  const enrollment = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")

  assert.match(actions, /const directorSelectorLocked = refreshPending/)
  assert.doesNotMatch(actions, /const directorSelectorLocked = (?:catalogRefreshRequired|directorCatalogStatus)/)
  assert.match(actions, /disabled=\{Boolean\(manualDirectorConflictAttempt\) \|\| directorSelectorLocked \|\| savingManual\}/)
  assert.match(actions, /담당자 정보 다시 불러오기/)
  assert.match(enrollment, /classDetailById\[row\.classId\] === null/)
  assert.match(enrollment, /수업 일정 다시 불러오기/)
})

test("committed refresh failures clear only their dirty owner and lock mutation replay", async () => {
  const source = await readRegistrationApplicationSource()
  const appointment = await readFile(new URL("../src/features/tasks/registration-appointment-editor.tsx", import.meta.url), "utf8")
  const enrollment = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")

  for (const editor of [source, appointment]) {
    assert.match(editor, /저장은 완료됐지만 최신 내용을 불러오지 못했습니다/)
    assert.match(editor, /onDirtyChange\?\.\(false\)/)
    assert.match(editor, /최신 내용 다시 불러오기/)
  }
  assert.match(enrollment, /저장은 완료됐지만 최신 내용을 불러오지 못했습니다/)
  assert.match(enrollment, /onDirtyChange\?\.\(owner, false\)/)
  assert.match(enrollment, /최신 내용 다시 불러오기/)
  assert.match(appointment, /trackRefreshPendingIds/)
  assert.match(appointment, /reloadAfterCommittedMutation\(trackId: string\)/)
  assert.doesNotMatch(sourceBetween(appointment, "async function reloadAfterCommittedMutation", "async function retryTrackRefresh"), /onTrackDirtyChangeRef\.current\?\.\(trackId, false\)/)
  assert.match(appointment, /const linkDirty =/)
  assert.doesNotMatch(appointment, /reasonDirty/)
  assert.match(enrollment, /rowsRefreshPending/)
  assert.match(enrollment, /cancellationRefreshPending/)
  assert.doesNotMatch(enrollment, /batchRefreshPending|messageRefreshPending/)
  assert.doesNotMatch(sourceBetween(source, "async function retryRefresh()", "return ("), /completeRegistrationConsultation/)
})

test("common revision conflicts show attempted and latest values before an explicit choice", async () => {
  const inquiry = await readFile(new URL("../src/features/tasks/registration-application-inquiry-section.tsx", import.meta.url), "utf8")
  const editor = sourceBetween(inquiry, "export function RegistrationInquiryEditor", "export type RegistrationApplicationInquirySectionProps")

  assert.match(editor, /registrationInquiryConflictRows/)
  assert.match(editor, /conflictAttempt/)
  assert.match(editor, /내가 입력한 값/)
  assert.match(editor, /최신 저장 값/)
  assert.match(editor, /최신 값 사용/)
  assert.match(editor, /내 입력 다시 적용/)
  assert.match(inquiry, /subjects: "과목"/)
  assert.doesNotMatch(sourceBetween(editor, 'outcome === "conflict"', '} else if (outcome === "saved") {'), /await onSave/)
})

test("manual director revision conflicts compare the attempted and latest director before retry", async () => {
  const actions = await readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8")
  const director = sourceBetween(actions, "export const RegistrationTrackDirectorSection", "const REGISTRATION_HISTORY_DATE_FORMATTER")
  const manualSave = sourceBetween(director, "async function saveApplication", "useImperativeHandle(ref, () => ({ saveApplication }))")
  const conflict = sourceBetween(manualSave, 'message.includes("registration_common_revision_conflict")', 'message.includes("registration_visit_reassign_requires_reschedule")')

  assert.match(director, /manualDirectorConflictAttempt/)
  assert.match(director, /내가 선택한 담당자/)
  assert.match(director, /최신 저장 담당자/)
  assert.match(director, /최신 담당자 사용/)
  assert.match(director, /내 선택 다시 적용/)
  assert.ok(conflict.indexOf("beginRegistrationConflictComparison") < conflict.indexOf("await onReload"))
  assert.match(conflict, /settleRegistrationConflictComparison/)
  assert.match(manualSave, /if \(!ready \|\| savingManual \|\| \(consultation && consultation\.trackId !== track\.id\)\) return false/)
  assert.match(manualSave, /trackId: track\.id, mode, directorProfileId,[\s\S]*?expectedWorkflowRevision: track\.workflowRevision,[\s\S]*?expectedDirectorProfileId: track\.directorProfileId,[\s\S]*?expectedConsultationId: consultation\?\.id \?\? null,[\s\S]*?expectedConsultationUpdatedAt: consultation\?\.updatedAt \?\? null/)
  assert.doesNotMatch(conflict, /assignRegistrationTrackDirector|saveRegistrationConsultationApplication/)
})

test("migration review revision conflicts preserve a comparable draft behind an explicit choice", async () => {
  const actions = await readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8")
  const editor = await readRegistrationApplicationSource()
  const migrationStart = actions.indexOf("export function RegistrationMigrationReviewEditor")
  assert.notEqual(migrationStart, -1)
  const migration = actions.slice(migrationStart)
  const conflict = sourceBetween(migration, 'message.includes("registration_common_revision_conflict")', "} else {")

  assert.match(editor, /useState<RegistrationMigrationConflictState \| null>\(null\)/)
  assert.match(editor, /<RegistrationMigrationConflictNotice/)
  assert.ok(editor.indexOf("<RegistrationMigrationConflictNotice") < editor.indexOf("<RegistrationMigrationReviewEditor"))
  assert.match(editor, /<RegistrationMigrationReviewEditor[\s\S]*?key=\{detail\.task\.id\}/)
  assert.match(migration, /onConflictStateChange/)
  assert.match(actions, /내가 선택한 분리안/)
  assert.match(actions, /최신 저장 상태/)
  assert.match(actions, /최신 상태 사용/)
  assert.match(actions, /내 분리안 다시 적용/)
  assert.ok(conflict.indexOf("beginRegistrationConflictComparison") < conflict.indexOf("await onResolved"))
  assert.doesNotMatch(conflict, /resolveRegistrationMigrationReview/)
  const retry = sourceBetween(editor, "async function retryMigrationConflictRefresh", "function useLatestMigrationConflict")
  assert.doesNotMatch(retry, /assignRegistrationTrackDirector|resolveRegistrationMigrationReview/)
})

test("migration director and review drafts keep separate dirty and refresh owners", async () => {
  const actions = await readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8")
  const migration = actions.slice(actions.indexOf("export function RegistrationMigrationReviewEditor"))
  const directorSave = sourceBetween(migration, "async function saveDirector", "async function retryDirectorCatalog")
  const directorReset = sourceBetween(migration, "if (directorConflictResetVersionRef.current", "useEffect(() => {\n    if (reviewConflictResetVersionRef.current")
  const reviewReset = sourceBetween(migration, "if (reviewConflictResetVersionRef.current", "function groupIsAssignedTo")

  assert.match(migration, /onDirtyChange\?: \(scope: RegistrationMigrationDirtyScope, dirty: boolean\) => void/)
  assert.match(migration, /useOwnedDirtyState\([\s\S]*?directorRefreshPending[\s\S]*?"director"/)
  assert.match(migration, /useOwnedDirtyState\([\s\S]*?reviewRefreshPending[\s\S]*?"review"/)
  assert.match(directorSave, /onDirtyChange\?\.\("director", false\)/)
  assert.doesNotMatch(directorSave, /onDirtyChange\?\.\("review", false\)/)
  assert.doesNotMatch(directorSave, /setReviewRefreshPending/)
  assert.match(directorReset, /setDirectorIds/)
  assert.doesNotMatch(directorReset, /setAssignments|setTargetStates|setWaitingKinds|setClassIds/)
  assert.doesNotMatch(reviewReset, /setDirectorIds/)
})

test("enrollment rows and persisted cancellations report and recover separate owners", async () => {
  const actions = await readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8")
  const enrollment = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")
  const editor = await readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8")
  const block = sourceBetween(enrollment, "export function RegistrationEnrollmentEditor", "export type RegistrationAdmissionPanelProps")

  assert.match(enrollment, /export type RegistrationEnrollmentDirtyScope/)
  assert.match(block, /rowsRefreshPending/)
  assert.match(block, /cancellationRefreshPending/)
  assert.match(block, /reloadCommitted\(owner: RegistrationEnrollmentDirtyScope\)/)
  assert.match(block, /useScopedDirtyState\(\{ kind: "rows" \}/)
  assert.match(block, /kind: "cancellation"/)
  assert.match(block, /persistedRegistrationEnrollmentDrafts/)
  assert.match(block, /cachedEnrollmentDraft/)
  assert.match(block, /reconcileRegistrationEnrollmentDraft/)
  assert.match(block, /canonicalEnrollmentKey/)
  assert.match(block, /canonicalKeyRef/)
  assert.match(editor, /getRegistrationEnrollmentDirtyKey/)
  assert.match(editor, /clearRegistrationEnrollmentDrafts\(detail\.task\.id\)/)
  assert.match(actions, /key=\{`enrollment:\$\{detail\.task\.id\}:\$\{track\.id\}:\$\{viewerId\}`\}/)
})

test("level-test result saving retains its draft until the mutation commits", async () => {
  const appointment = await readFile(new URL("../src/features/tasks/registration-appointment-editor.tsx", import.meta.url), "utf8")
  const reload = sourceBetween(appointment, "async function reloadAfterCommittedMutation", "async function retryTrackRefresh")
  const complete = sourceBetween(appointment, "async function completeAttempt", "return (")

  assert.doesNotMatch(reload, /onTrackDirtyChangeRef\.current\?\.\(trackId, false\)/)
  assert.match(complete, /setDraftLinks/)
  assert.match(complete, /reloadAfterCommittedMutation\(activity\.trackId\)/)
  assert.doesNotMatch(appointment, /startAttempt|reasonDirty/)
})

test("appointment save confirmation stays visible inside the registration detail modal", async () => {
  const appointment = await readFile(new URL("../src/features/tasks/registration-appointment-editor.tsx", import.meta.url), "utf8")

  assert.doesNotMatch(appointment, /from "@\/components\/ui\/dialog"/)
  assert.match(appointment, /pendingConfirmation \? \([\s\S]*?role="alertdialog"/)
  assert.match(appointment, /aria-labelledby="registration-appointment-confirmation-title"/)
  assert.match(appointment, /id="registration-appointment-confirmation-title"[\s\S]*?예약을 저장할까요\?/)
  assert.doesNotMatch(appointment, /registration-appointment-confirmation-description|pendingConfirmation\.message/)
  assert.match(appointment, /size="form" variant="outline" onClick=\{dismissAppointmentConfirmation\} disabled=\{readOnly \|\| saving\}>돌아가기<\/Button>/)
  assert.match(appointment, /size="form" onClick=\{\(\) => void confirmPreparedAppointmentMutation\(\)\} disabled=\{readOnly \|\| saving\}>저장<\/Button>/)
  const canSave = sourceBetween(appointment, "const canSave = Boolean(", "\n  )")
  assert.match(canSave, /!readOnly\s*&& appointmentDraft\.scheduledAt\s*&& !partial\s*&& selectedPlace\s*&& appointmentDraft\.trackIds\.length > 0\s*&& !saving\s*&& !confirmationPending\s*&& !mutationLocked\s*&& !conflict/)
  assert.match(appointment, /<RegistrationSaveButton[\s\S]*?blocked=\{!canSave\}[\s\S]*?onClick=\{\(\) => void saveAppointment\(\)\}/)
  assert.match(appointment, /disabled=\{readOnly \|\| saving \|\| confirmationPending \|\| mutationLocked\}/)
})

test("enrollment cancellation validation is local and focuses subject-owned controls", async () => {
  const enrollment = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")
  const cancellation = sourceBetween(enrollment, "async function cancelPersistedEnrollment", "const immutableHistory")

  assert.match(cancellation, /취소 후 대기 종류를 선택하세요/)
  assert.match(cancellation, /취소 후 대기 수업을 선택하세요/)
  assert.match(cancellation, /\.focus\(\)/)
  assert.match(enrollment, /cancellationValidationError[\s\S]*role="alert"/)
})

test("remaining subject-owned mutation controls expose their subject in accessible names", async () => {
  const actions = await readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8")
  const appointment = await readFile(new URL("../src/features/tasks/registration-appointment-editor.tsx", import.meta.url), "utf8")
  const enrollment = await readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8")

  const application = await readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8")
  const waiting = sourceBetween(actions, "export function RegistrationWaitingDetailsEditor", "function TerminalStageEditor")
  assert.match(waiting, /const label = REGISTRATION_WAITING_LABELS\[waitingKind\]/)
  assert.match(waiting, /aria-label=\{`\$\{track\.subject\} \$\{label\} 저장`\}/)
  assert.doesNotMatch(actions, /aria-label=\{`\$\{track\.subject\} 등록 전환`\}/)
  const visit = sourceBetween(application, "visitBooking={", "consultationResult={")
  assert.match(visit, /saveAriaLabel=\{`\$\{activeGenericTrack\.subject\} 방문 예약 저장`\}/)
  assert.match(enrollment, /aria-label=\{`\$\{track\.subject\} 수업 \$\{index \+ 1\} \$\{row\.id === null \? "삭제" : "수강 취소"\}`\}/)
  assert.match(appointment, /aria-label=\{saveAriaLabel \|\| `\$\{appointmentParticipantSubjectLabel\} 예약 저장`\}/)
  assert.match(appointment, /aria-label=\{`\$\{track\?\.subject \|\| "과목"\} 레벨테스트 결과 저장`\}/)
})

test("ops task workspace uses the registration application aggregate in the host close guard", async () => {
  const workspace = await readWorkspaceSource()

  assert.match(workspace, /const \[registrationApplicationDirty, setRegistrationApplicationDirty\] = useState\(false\)/)
  assert.match(workspace, /onDirtyChange=\{setRegistrationApplicationDirty\}/)
  assert.match(workspace, /data-registration-application-dirty=\{registrationApplicationDirty \? "true" : "false"\}/)
  assert.match(workspace, /registrationApplicationHost\.kind === "detail" && registrationApplicationDirty/)
  assert.match(workspace, /setConfirmingFormClose\(true\)/)
})

test("registration create and canonical detail share one explicit application host", async () => {
  const [workspace, application] = await Promise.all([
    readWorkspaceSource(),
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
  ])

  assert.match(workspace, /type RegistrationApplicationHostState\s*=/)
  for (const kind of ["closed", "create", "loading_detail", "detail", "refresh_failed"]) {
    assert.match(workspace, new RegExp(`kind: "${kind}"`))
  }
  assert.equal((workspace.match(/data-registration-application-host/g) || []).length, 1)
  assert.match(workspace, /data-registration-application-mode=\{registrationApplicationHost\.kind\}/)
  assert.match(workspace, /registrationApplicationHost\.kind === "create"[\s\S]*?<RegistrationApplicationCreate/)
  assert.match(workspace, /registrationApplicationHost\.kind === "detail"[\s\S]*?<RegistrationApplication/)
  assert.match(workspace, /registrationApplicationHost\.kind === "loading_detail"[\s\S]*?등록 신청서를 불러오는 중입니다/)
  assert.match(workspace, /registrationApplicationHost\.kind === "refresh_failed"[\s\S]*?최신 내용 다시 불러오기/)
  assert.match(application, /onDirtyChange\?: \(dirty: boolean\) => void/)
  assert.match(workspace, /onDirtyChange=\{setRegistrationApplicationDirty\}/)
})

test("registration host owns dirty close protection and clears every application deep link", async () => {
  const workspace = await readWorkspaceSource()
  const closeSource = sourceBetween(
    workspace,
    "  const requestRegistrationApplicationClose = useCallback(() =>",
    "\n\n  useEffect(() => {\n    if (deleteTarget) return",
  )

  assert.match(closeSource, /registrationApplicationHost\.kind === "create" && isFormDirty/)
  assert.match(closeSource, /registrationApplicationHost\.kind === "detail" && registrationApplicationDirty/)
  assert.match(closeSource, /setConfirmingFormClose\(true\)/)
  assert.match(closeSource, /closeRegistrationApplicationHost\(\)/)
  assert.match(workspace, /const closeRegistrationApplicationHost = useCallback\(\(syncLocation = true\) => \{[\s\S]*?setRegistrationApplicationHost\(\{ kind: "closed" \}\)/)
  assert.match(workspace, /const closeRegistrationApplicationHost = useCallback\(\(syncLocation = true\) => \{[\s\S]*?setSelectedRegistrationTrackId\(null\)/)
  assert.match(workspace, /const closeRegistrationApplicationHost = useCallback\(\(syncLocation = true\) => \{[\s\S]*?setSelectedRegistrationAppointmentId\(null\)/)
  assert.match(workspace, /const closeRegistrationApplicationHost = useCallback\(\(syncLocation = true\) => \{[\s\S]*?setRegistrationCaseDetail\(null\)/)
  assert.match(workspace, /const closeRegistrationApplicationHost = useCallback\(\(syncLocation = true\) => \{[\s\S]*?syncTaskDeepLink\(null\)/)
})

test("saved detail owns one unified inquiry draft and removes duplicate inquiry summaries", async () => {
  const [detail, actions, inquiry] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-application-inquiry-section.tsx", import.meta.url), "utf8").catch(() => ""),
  ])
  const detailRender = detail.slice(detail.indexOf("export function RegistrationApplication"))

  assert.match(inquiry, /export type RegistrationInquiryDraft\b/)
  assert.match(detailRender, /<RegistrationInquiryEditor\b/)
  assert.equal((detailRender.match(/<RegistrationInquiryEditor\b/g) || []).length, 1)
  assert.doesNotMatch(detailRender, /<RegistrationSubjectSyncSection\b/)
  assert.doesNotMatch(detail, /RegistrationTrackSectionValues/)
  assert.doesNotMatch(actions, /export function RegistrationLevelTestSummary\b/)
  assert.doesNotMatch(actions, /export function RegistrationConsultationSummary\b/)
  assert.doesNotMatch(actions, /export function RegistrationPlacementSummary\b/)
  assert.doesNotMatch(actions, /공통 정보 저장|과목 저장/)
  assert.match(inquiry, /<RegistrationSaveButton[\s\S]*?dirty=\{dirty\}[\s\S]*?cleanLabel="저장됨"/)
})

test("saved detail keeps every operational frame available without repeating shell lock copy", async () => {
  const detail = await readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8")
  const frame = sourceBetween(detail, "function RegistrationTrackSectionFrame", "export function RegistrationApplication")
  const frameGate = sourceBetween(detail, "function hasRegistrationTrackFrameContent", "function RegistrationTrackSectionFrame")
  const focusPanel = sourceBetween(detail, "function getRegistrationTrackFocusPanelId", "function RegistrationTrackSectionFrame")
  const frameRender = sourceBetween(detail, "function renderTrackFrames", "const activeLevelTestPlan")
  const detailRender = detail.slice(detail.indexOf("export function RegistrationApplication"))

  assert.doesNotMatch(frame, /RegistrationTrackSectionValues/)
  assert.doesNotMatch(frame, /sectionState\.lockReason/)
  assert.match(frameGate, /section === "admission"[\s\S]*?return false/)
  assert.match(frameGate, /section === "inquiry"[\s\S]*?migrationReviewRequired/)
  assert.doesNotMatch(frameGate, /isRegistrationObservationWorkflowStatus\(track\.workflowStatus\)/)
  assert.match(detailRender, /const genericTracks = useMemo\([\s\S]*?orderedTracks\.map/)
  assert.doesNotMatch(detailRender, /if \(!workflowStatus\) return \[\]/)
  assert.doesNotMatch(frameGate, /REGISTRATION_DIRECTOR_VISIBLE_STATUSES/)
  assert.match(frameGate, /if \(section === "inquiry"\) return track\.migrationReviewRequired/)
  assert.doesNotMatch(frameGate, /if \(track\.migrationReviewRequired\)/)
  assert.match(frameGate, /return \(section === "consultation" && consultationResult\)/)
  assert.match(frameGate, /placementMode === "waiting"/)
  assert.match(frameGate, /placementMode === "registration"/)
  assert.match(focusPanel, /currentSection === "admission"[\s\S]*?return null/)
  assert.match(focusPanel, /currentSection === "level_test"[\s\S]*?return null/)
  assert.doesNotMatch(focusPanel, /migrationReviewRequired|reviewTrackId/)
  assert.match(focusPanel, /workflowStatus\?\.startsWith\("waiting_"\) \|\| \(!track\.workflowStatus && track\.status === "waiting"\)\) \? "waiting" : "registration"/)
  assert.match(detailRender, /const root = outcomeNavigationRoot\.current[\s\S]*?if \(!root\.isConnected \|\| outcomeNavigationRoot\.current !== root\) return[\s\S]*?root\.querySelector\(/)
  assert.match(detailRender, /getRegistrationTrackFocusPanelId\(focusedContext\)/)
  assert.match(detailRender, /if \(!focusPanelId\) return/)
  assert.match(frameRender, /filter\(\(context\) => hasRegistrationTrackFrameContent/)
  assert.doesNotMatch(detailRender, /migrationReviewPanelId/)
  assert.match(detailRender, /section: "inquiry" as const[\s\S]*?hasRegistrationTrackFrameContent/)
  assert.match(frameRender, /reviewTrack\?\.id === context\.track\.id[\s\S]*?activeTrack\?\.migrationReviewRequired/)
  assert.doesNotMatch(detailRender, /renderTrackFrames\("admission"\)/)
})

test("saved-detail descendants use shared dashboard controls instead of native controls", async () => {
  const fileNames = [
    "registration-application-inquiry-section.tsx",
    "registration-application-inquiry-fields.tsx",
    "registration-application-track-actions.tsx",
    "registration-appointment-editor.tsx",
    "registration-enrollment-editor.tsx",
    "registration-application-shell.tsx",
    "registration-history-timeline.tsx",
  ]
  const sources = await Promise.all(fileNames.map((file) => (
    readFile(new URL(`../src/features/tasks/${file}`, import.meta.url), "utf8")
  )))
  const sourceByFile = Object.fromEntries(fileNames.map((file, index) => [file, sources[index]]))
  const registrationSelect = await readFile(new URL("../src/features/tasks/registration-select.tsx", import.meta.url), "utf8").catch(() => "")
  const combined = sources.join("\n")

  for (const source of sources) assert.doesNotMatch(source, /<select\b/i)
  assert.doesNotMatch(combined, /window\.confirm\s*\(/)
  assert.doesNotMatch(combined, /<details\b|<summary\b/i)
  assert.doesNotMatch(combined, /<div[^>]*role="alert"[^>]*className="[^"]*amber/i)

  assert.match(registrationSelect, /from "@\/components\/ui\/select"/)
  assert.match(registrationSelect, /EMPTY_VALUE_SENTINEL/)
  assert.match(registrationSelect, /<SelectItem[\s\S]*?disabled=\{option\.disabled\}/)
  assert.match(registrationSelect, /option\.value === ""[\s\S]*?EMPTY_VALUE_SENTINEL/)
  for (const file of [
    "registration-application-inquiry-fields.tsx",
    "registration-application-track-actions.tsx",
    "registration-enrollment-editor.tsx",
  ]) {
    assert.match(sourceByFile[file], /import \{ RegistrationSelect \} from "\.\/registration-select"/)
  }
  assert.match(sourceByFile["registration-application-track-actions.tsx"], /from "@\/components\/ui\/dialog"/)
  assert.doesNotMatch(sourceByFile["registration-appointment-editor.tsx"], /from "@\/components\/ui\/dialog"/)
  for (const file of ["registration-enrollment-editor.tsx", "registration-history-timeline.tsx"]) {
    assert.match(sourceByFile[file], /from "@\/components\/ui\/collapsible"/)
  }
  assert.doesNotMatch(sourceByFile["registration-application-shell.tsx"], /Collapsible/)
  assert.match(sourceByFile["registration-application-shell.tsx"], /<section/)
  for (const file of [
    "registration-application-inquiry-section.tsx",
    "registration-application-track-actions.tsx",
    "registration-appointment-editor.tsx",
    "registration-enrollment-editor.tsx",
  ]) {
    assert.match(sourceByFile[file], /from "@\/components\/ui\/alert"/)
  }
})


test("mounted enrollment editor saves multiple textbooks and retains them after a failed save", async () => {
  const hookHarness = createRegistrationEditorHookHarness()
  const books = ["76000000-0000-4000-8000-000000000081", "76000000-0000-4000-8000-000000000082"]
  const saves = []
  const details = mountedRegistrationClassDetails()
  details[MOUNTED_REGISTRATION_CLASS_ID].textbookIds = books
  const Editor = await loadMountedRegistrationEnrollmentEditor({
    hookHarness, loadObservation: async () => null, loadClassDetails: async () => details,
    saveEnrollmentDetails: async (input) => {
      saves.push(input)
      if (saves.length === 1) throw new Error("일시적인 저장 오류")
      return { trackId: input.trackId, rows: input.rows, externalReconciliationRequired: false }
    },
  })
  const props = mountedRegistrationEditorProps({
    classes: [{ id: MOUNTED_REGISTRATION_CLASS_ID, label: "중2 영어 A반", subject: "영어", textbookIds: books }],
    textbooks: books.map((id, index) => ({ id, label: `교재 ${index + 1}` })),
  })
  const render = () => { hookHarness.flushEffects(); return hookHarness.render(Editor, props) }
  const select = (view) => findMountedRegistrationElement(view, (el) => el.props.label === "영어 수업 1 교재 선택", "multiple textbook selection")
  const save = (view) => findMountedRegistrationElement(view, (el) => el.props["aria-label"] === "영어 등록 정보 저장", "save")
  try {
    let view = render(); hookHarness.flushEffects()
    findMountedRegistrationElement(view, (el) => el.props.label === "영어 수업 1 선택", "class").props.onValueChange(MOUNTED_REGISTRATION_CLASS_ID)
    view = render(); hookHarness.flushEffects(); await flushMountedRegistrationWork()
    view = render(); hookHarness.flushEffects(); view = render()
    select(view).props.onValuesChange(books)
    view = render(); save(view).props.onClick(); await flushMountedRegistrationWork(); view = render()
    assert.deepEqual(select(view).props.values, books, "failed save preserves both draft selections")
    save(view).props.onClick(); await flushMountedRegistrationWork(); view = render()
    assert.deepEqual(saves[1].rows[0].textbookIds, books)
    assert.deepEqual(select(view).props.values, books, "successful response hydration preserves both")
    select(view).props.onValuesChange([]); view = render(); hookHarness.flushEffects(); view = render()
    assert.deepEqual(select(view).props.values, [], "explicit clearing does not reapply the default")
    hookHarness.flushEffects()
    const readOnly = hookHarness.render(Editor, { ...props, permissions: { canManage: false } })
    assert.equal(select(readOnly).props.disabled, true)
  } finally { hookHarness.cleanup() }
})

test("mounted guarded enrollment keeps the opened snapshot across a dirty refresh and rejects duplicate callbacks", async () => {
  const hooks = createRegistrationEditorHookHarness()
  const pending = createControlledPromise()
  const calls = []
  const Editor = await loadMountedRegistrationEnrollmentEditor({
    hookHarness: hooks, loadObservation: async () => null,
    loadClassDetails: async () => mountedRegistrationClassDetails(),
    saveEnrollmentDetails: async (input) => { calls.push(input); return pending.promise },
  })
  const rowId = "76000000-0000-4000-8000-000000000066"
  const enrollment = { id: rowId, trackId: MOUNTED_REGISTRATION_TRACK_ID,
    classId: MOUNTED_REGISTRATION_CLASS_ID, textbookId: null, textbookIds: [],
    classStartDate: null, classStartSessionKey: null, classStartSession: null,
    classStartLessonSessionId: null, classStartSourceObservationId: null,
    status: "planned", studentId: null, admissionBatchId: null, rosterActive: false, sortOrder: 0 }
  const props = mountedRegistrationEditorProps({ enrollments: [enrollment] })
  const render = (input = props) => { hooks.flushEffects(); return hooks.render(Editor, input) }
  try {
    let view = render(); hooks.flushEffects(); await flushMountedRegistrationWork(); view = render()
    findMountedRegistrationElement(view, el => el.props.subject === "영어" && el.props.rowIndex === 1 && Array.isArray(el.props.sessions), "calendar")
      .props.onSelect(findMountedRegistrationElement(view, el => el.props.subject === "영어" && el.props.rowIndex === 1 && Array.isArray(el.props.sessions), "calendar").props.sessions[0])
    view = render(); hooks.flushEffects()
    const refreshed = { ...props, track: { ...props.track, workflowRevision: 9 }, enrollments: [{ ...enrollment, status: "canceled" }] }
    view = render(refreshed); hooks.flushEffects(); view = render(refreshed)
    const click = findMountedRegistrationElement(view, el => el.props["aria-label"] === "영어 등록 정보 저장", "save").props.onClick
    click(); click(); await flushMountedRegistrationWork()
    assert.equal(calls.length, 1, "same-render callbacks produce one mutation")
    assert.equal(calls[0].expectedWorkflowRevision, 1, "a sibling refresh cannot replace a dirty editor's opened revision")
    assert.equal(calls[0].expectedRows[0].id, rowId, "canceled-row freshness uses the saved draft identity")
    pending.reject({ code: "23514", message: "registration_enrollment_details_refresh_required" })
    await flushMountedRegistrationWork(); view = render(refreshed)
    const calendar = findMountedRegistrationElement(view, el => el.props.subject === "영어" && el.props.rowIndex === 1 && Array.isArray(el.props.sessions), "preserved calendar")
    assert.equal(calendar.props.valueDate, "2026-08-24", "a stale save preserves the selected start date")
  } finally { hooks.cleanup() }
})

test("mounted committed enrollment hydrates canonical IDs and recovers a failed refresh without resaving", async () => {
  const hooks = createRegistrationEditorHookHarness()
  const calls = []
  let reloads = 0
  const canonicalId = "76000000-0000-4000-8000-000000000077"
  const Editor = await loadMountedRegistrationEnrollmentEditor({
    hookHarness: hooks, loadObservation: async () => null,
    loadClassDetails: async () => mountedRegistrationClassDetails(),
    saveEnrollmentDetails: async input => { calls.push(input); return { trackId: input.trackId,
      rows: input.rows.map(row => ({ ...row, id: canonicalId })), workflowStatus: "enrollment_requested",
      workflowRevision: 2, workflowStatusEnteredAt: "2026-10-13T09:00:00Z", statusChanged: true,
      externalReconciliationRequired: false } },
  })
  const props = mountedRegistrationEditorProps({ onReload: async () => { reloads += 1; if (reloads === 1) throw new Error("refresh failed") } })
  const render = () => { hooks.flushEffects(); return hooks.render(Editor, props) }
  try {
    let view = render(); hooks.flushEffects()
    findMountedRegistrationElement(view, el => el.props.label === "영어 수업 1 선택", "class").props.onValueChange(MOUNTED_REGISTRATION_CLASS_ID)
    view = render(); hooks.flushEffects(); await flushMountedRegistrationWork(); view = render(); hooks.flushEffects(); view = render()
    const click = findMountedRegistrationElement(view, el => el.props["aria-label"] === "영어 등록 정보 저장", "save").props.onClick
    click(); await flushMountedRegistrationWork(); view = render()
    assert.equal(calls.length, 1)
    assert.equal(reloads, 1)
    click(); await flushMountedRegistrationWork()
    assert.equal(calls.length, 1, "even a retained pre-commit callback cannot resubmit after failed refresh")
    findMountedRegistrationElement(view, el => el.props["aria-label"] === "영어 수업 최신 내용 다시 불러오기", "recover committed save").props.onClick()
    await flushMountedRegistrationWork(); view = render()
    assert.equal(reloads, 2)
    assert.equal(calls.length, 1, "recovery only rereads the committed result")
    assert.match(collectMountedRegistrationText(view).join(" "), /수강 취소/, "the hydrated canonical row is persisted")
  } finally { hooks.cleanup() }
})

test("mounted externalized facts refresh clean values while a dirty correction retains its opened snapshot", async () => {
  const hooks = createRegistrationEditorHookHarness()
  const calls = []
  const book = "76000000-0000-4000-8000-000000000081"
  const details = mountedRegistrationClassDetails()
  details[MOUNTED_REGISTRATION_CLASS_ID].textbookIds = [book]
  const Editor = await loadMountedRegistrationEnrollmentEditor({ hookHarness: hooks,
    loadObservation: async () => null, loadClassDetails: async () => details,
    saveEnrollmentDetails: async input => { calls.push(input); throw new Error("synthetic correction blocked") },
  })
  const row = { classId: MOUNTED_REGISTRATION_CLASS_ID, textbookId: null, textbookIds: [],
    classStartDate: null, classStartSessionKey: null, classStartSession: null, sortOrder: 0 }
  const props = mountedRegistrationEditorProps({
    track: { ...mountedRegistrationEditorProps().track, enrollmentDetailRows: [row] },
    enrollments: [{ ...row, id: "76000000-0000-4000-8000-000000000099", trackId: MOUNTED_REGISTRATION_TRACK_ID,
      status: "planned", rosterActive: false, studentId: "synthetic-student", admissionBatchId: "synthetic-batch" }],
    classes: [{ id: MOUNTED_REGISTRATION_CLASS_ID, label: "중2 영어 A반", subject: "영어", textbookIds: [book] }],
    textbooks: [{ id: book, label: "합성 교재" }],
  })
  const render = input => { hooks.flushEffects(); return hooks.render(Editor, input) }
  const calendar = view => findMountedRegistrationElement(view, el => el.props.subject === "영어" && el.props.rowIndex === 1 && Array.isArray(el.props.sessions), "calendar")
  try {
    let view = render(props); hooks.flushEffects(); await flushMountedRegistrationWork(); view = render(props)
    const correctedRow = { ...row, classStartDate: "2026-08-24", classStartSessionKey: MOUNTED_REGISTRATION_FUTURE_SESSION_KEY,
      classStartSession: "2회차", classStartLessonSessionId: "76000000-0000-4000-8000-000000000007" }
    const cleanRefresh = { ...props, track: { ...props.track, enrollmentDetailRows: [correctedRow] } }
    view = render(cleanRefresh); hooks.flushEffects(); view = render(cleanRefresh); hooks.flushEffects(); view = render(cleanRefresh)
    assert.equal(calendar(view).props.valueDate, "2026-08-24", "clean canonical corrections become visible before a new edit")
    findMountedRegistrationElement(view, el => el.props.label === "영어 수업 1 교재 선택", "textbook").props.onValuesChange([book])
    view = render(cleanRefresh); hooks.flushEffects()
    const concurrent = { ...cleanRefresh, track: { ...cleanRefresh.track, enrollmentDetailRows: [{ ...correctedRow, textbookIds: [book], textbookId: book }] } }
    view = render(concurrent); hooks.flushEffects(); view = render(concurrent)
    findMountedRegistrationElement(view, el => el.props["aria-label"] === "영어 등록 정보 저장", "save").props.onClick()
    await flushMountedRegistrationWork()
    assert.equal(calls.length, 1)
    assert.equal(calls[0].expectedRows[0].classStartDate, "2026-08-24")
    assert.deepEqual(calls[0].expectedRows[0].textbookIds, [], "dirty edits retain the facts from before the collaborator's correction")
    assert.deepEqual(calls[0].rows[0].textbookIds, [book], "the local correction remains intact")
  } finally { hooks.cleanup() }
})

test("mounted enrollment shares one mutation guard between save and cancel and blocks cross-owner writes after committed refresh failure", async () => {
  for (const firstAction of ["save", "cancel"]) {
    const hooks = createRegistrationEditorHookHarness()
    const pending = createControlledPromise()
    const saves = []
    const cancels = []
    const row = { id: "76000000-0000-4000-8000-000000000099", trackId: MOUNTED_REGISTRATION_TRACK_ID,
      classId: MOUNTED_REGISTRATION_CLASS_ID, textbookId: null, textbookIds: [],
      classStartDate: null, classStartSessionKey: null, classStartSession: null, sortOrder: 0,
      status: "planned", rosterActive: false, studentId: null, admissionBatchId: null }
    const Editor = await loadMountedRegistrationEnrollmentEditor({ hookHarness: hooks,
      loadObservation: async () => null, loadClassDetails: async () => mountedRegistrationClassDetails(),
      saveEnrollmentDetails: async input => { saves.push(input); return pending.promise },
      cancelEnrollment: async input => { cancels.push(input); return pending.promise },
    })
    const props = mountedRegistrationEditorProps({ enrollments: [row], onReload: async () => { throw new Error("reload failed") } })
    const render = () => { hooks.flushEffects(); return hooks.render(Editor, props) }
    try {
      let view = render(); hooks.flushEffects(); await flushMountedRegistrationWork(); view = render()
      const calendar = findMountedRegistrationElement(view, el => el.props.subject === "영어" && el.props.rowIndex === 1 && Array.isArray(el.props.sessions), "calendar")
      calendar.props.onSelect(calendar.props.sessions[0]); view = render(); hooks.flushEffects()
      findMountedRegistrationElement(view, el => el.props["aria-label"] === "영어 수업 1 수강 취소", "open cancel").props.onClick()
      view = render()
      findMountedRegistrationElement(view, el => el.props["aria-label"] === "영어 수강 취소 사유", "reason").props.onChange({ target: { value: "합성 취소" } })
      view = render()
      const save = findMountedRegistrationElement(view, el => el.props["aria-label"] === "영어 등록 정보 저장", "save").props.onClick
      const cancel = findMountedRegistrationElement(view, el => el.props["aria-label"] === "영어 수강 취소 확인", "cancel").props.onClick
      if (firstAction === "save") { save(); cancel() } else { cancel(); save() }
      await flushMountedRegistrationWork()
      assert.equal(saves.length + cancels.length, 1, "same-render competing owners send one write")
      pending.resolve(firstAction === "save" ? { trackId: props.track.id, rows: saves[0].rows, workflowRevision: 2,
        workflowStatus: "enrollment_requested", externalReconciliationRequired: false } : {})
      await flushMountedRegistrationWork(); view = render()
      if (firstAction === "save") cancel(); else save()
      await flushMountedRegistrationWork()
      assert.equal(saves.length + cancels.length, 1, "a committed refresh failure blocks every other write owner")
      assert.equal(findMountedRegistrationElements(view, el => String(el.props["aria-label"] || "").includes("최신 내용 다시 불러오기")).length, 1)
    } finally { hooks.cleanup() }
  }
})

test("mounted enrollment refuses retained callbacks after permission actor active scope changes and unmount", async () => {
  for (const change of ["permission", "actor", "inactive", "unmount"]) {
    const hooks = createRegistrationEditorHookHarness()
    const calls = []
    const Editor = await loadMountedRegistrationEnrollmentEditor({ hookHarness: hooks,
      loadObservation: async () => null, loadClassDetails: async () => mountedRegistrationClassDetails(),
      saveEnrollmentDetails: async input => { calls.push(input); throw new Error("must not submit") },
    })
    const props = mountedRegistrationEditorProps()
    const render = input => { hooks.flushEffects(); return hooks.render(Editor, input) }
    try {
      let view = render(props); hooks.flushEffects()
      findMountedRegistrationElement(view, el => el.props.label === "영어 수업 1 선택", "class").props.onValueChange(MOUNTED_REGISTRATION_CLASS_ID)
      view = render(props); hooks.flushEffects(); await flushMountedRegistrationWork(); view = render(props)
      const click = findMountedRegistrationElement(view, el => el.props["aria-label"] === "영어 등록 정보 저장", "save").props.onClick
      if (change === "unmount") hooks.cleanup()
      else render(change === "actor" ? { ...props, viewerId: "different-viewer" }
        : change === "inactive" ? { ...props, active: false } : { ...props, permissions: { canManage: false } })
      click(); await flushMountedRegistrationWork()
      assert.equal(calls.length, 0, `retained callback blocked after ${change}`)
    } finally { hooks.cleanup() }
  }
})

test("actual guarded service rejects an empty saved reply before the editor can clear a nonempty draft", async () => {
  const hooks = createRegistrationEditorHookHarness()
  const calls = []
  const warnings = []
  let reloads = 0
  const service = await loadActualGuardedEnrollmentService((name, args) => {
    calls.push([name, args])
    return Promise.resolve({ data: { trackId: args.p_track_id, rows: [], workflowStatus: "consultation_completed",
      workflowRevision: args.p_expected_workflow_revision, workflowStatusEnteredAt: "2026-10-13T09:00:00Z",
      statusChanged: false, externalReconciliationRequired: false }, error: null })
  })
  const Editor = await loadMountedRegistrationEnrollmentEditor({ hookHarness: hooks,
    loadObservation: async () => null, loadClassDetails: async () => mountedRegistrationClassDetails(),
    saveEnrollmentDetails: input => service.saveRegistrationEnrollmentDetails(input) })
  const props = mountedRegistrationEditorProps({ onReload: async () => { reloads += 1 }, onWarning: value => warnings.push(value) })
  const render = () => { hooks.flushEffects(); return hooks.render(Editor, props) }
  try {
    let view = render(); hooks.flushEffects()
    findMountedRegistrationElement(view, el => el.props.label === "영어 수업 1 선택", "class").props.onValueChange(MOUNTED_REGISTRATION_CLASS_ID)
    view = render(); hooks.flushEffects(); await flushMountedRegistrationWork(); view = render()
    findMountedRegistrationElement(view, el => el.props["aria-label"] === "영어 등록 정보 저장", "save").props.onClick()
    await flushMountedRegistrationWork(); view = render()
    assert.equal(calls.length, 1)
    assert.equal(reloads, 0, "malformed success cannot enter committed reload")
    assert.equal(findMountedRegistrationElement(view, el => el.props.label === "영어 수업 1 선택", "preserved draft").props.value, MOUNTED_REGISTRATION_CLASS_ID)
    assert.match(warnings.at(-1), /저장 결과를 확인하지 못했습니다/)
  } finally { hooks.cleanup() }
})

test("enrollment accepts its already-sent result on an inactive tab and suppresses refresh callbacks after owner loss", async () => {
  for (const change of ["inactive", "unmount-during-refresh"]) {
    const hooks = createRegistrationEditorHookHarness()
    const saved = createControlledPromise()
    const reload = createControlledPromise()
    const warnings = []
    let request
    let reloads = 0
    const Editor = await loadMountedRegistrationEnrollmentEditor({ hookHarness: hooks,
      loadObservation: async () => null, loadClassDetails: async () => mountedRegistrationClassDetails(),
      saveEnrollmentDetails: async input => { request = input; return saved.promise } })
    const props = mountedRegistrationEditorProps({ onReload: async () => { reloads += 1; return reload.promise },
      onWarning: value => warnings.push(value) })
    const render = input => { hooks.flushEffects(); return hooks.render(Editor, input) }
    try {
      let view = render(props); hooks.flushEffects()
      findMountedRegistrationElement(view, el => el.props.label === "영어 수업 1 선택", "class").props.onValueChange(MOUNTED_REGISTRATION_CLASS_ID)
      view = render(props); hooks.flushEffects(); await flushMountedRegistrationWork(); view = render(props)
      findMountedRegistrationElement(view, el => el.props["aria-label"] === "영어 등록 정보 저장", "save").props.onClick()
      await flushMountedRegistrationWork()
      const inactive = { ...props, active: false }
      if (change === "inactive") render(inactive)
      saved.resolve({ trackId: request.trackId, rows: request.rows.map(row => ({ ...row,
        id: "76000000-0000-4000-8000-000000000077" })), workflowRevision: 1, externalReconciliationRequired: false })
      await flushMountedRegistrationWork()
      assert.equal(reloads, 1, "a hidden same-actor track still accepts its own committed response")
      if (change === "unmount-during-refresh") {
        hooks.cleanup(); reload.reject(new Error("late refresh failure"))
        await flushMountedRegistrationWork()
        assert.deepEqual(warnings.filter(Boolean), [], "a lost owner cannot issue refresh warnings")
      } else {
        reload.resolve(); await flushMountedRegistrationWork(); view = render(inactive)
        assert.match(collectMountedRegistrationText(view).join(" "), /수강 취소/, "the canonical generated ID is hydrated on the inactive track")
      }
    } finally { hooks.cleanup() }
  }
})

test("enrollment cache restores same-viewer navigation and isolates another viewer's draft", async () => {
  const hooks = createRegistrationEditorHookHarness()
  const Editor = await loadMountedRegistrationEnrollmentEditor({ hookHarness: hooks,
    loadObservation: async () => null, loadClassDetails: async () => mountedRegistrationClassDetails() })
  const props = mountedRegistrationEditorProps()
  const render = input => { hooks.flushEffects(); return hooks.render(Editor, input) }
  const classChoice = view => findMountedRegistrationElement(view, el => el.props.label === "영어 수업 1 선택", "class")
  try {
    let view = render(props); hooks.flushEffects()
    classChoice(view).props.onValueChange(MOUNTED_REGISTRATION_CLASS_ID)
    view = render(props); hooks.flushEffects(); await flushMountedRegistrationWork(); view = render(props); hooks.flushEffects()
    hooks.remount()
    view = render(props); hooks.flushEffects()
    assert.equal(classChoice(view).props.value, MOUNTED_REGISTRATION_CLASS_ID, "same viewer retains an unsaved navigation draft")
    hooks.remount()
    view = render({ ...props, viewerId: "other-viewer" }); hooks.flushEffects()
    assert.equal(classChoice(view).props.value, "", "another viewer starts with its own canonical data")
  } finally { hooks.cleanup() }
})

test("inactive enrollment defers its observation read until the subject is selected", async () => {
  const hookHarness = createRegistrationEditorHookHarness()
  const calls = []
  const Editor = await loadMountedRegistrationEnrollmentEditor({
    hookHarness,
    loadObservation: async (input) => { calls.push(input); return null },
    loadClassDetails: async () => mountedRegistrationClassDetails(),
  })
  const props = mountedRegistrationEditorProps({ active: false })
  try {
    hookHarness.render(Editor, props)
    hookHarness.flushEffects()
    await flushMountedRegistrationWork()
    assert.equal(calls.length, 0, "a hidden mounted subject must not start the auxiliary manager read")
    hookHarness.render(Editor, { ...props, track: { ...props.track, observationFeedbackRevision: 9 } })
    hookHarness.flushEffects()
    assert.equal(calls.length, 0, "hidden feedback refreshes remain deferred")
    const activeProps = { ...props, active: true }
    hookHarness.render(Editor, activeProps)
    hookHarness.flushEffects()
    await flushMountedRegistrationWork()
    assert.deepEqual(calls, [{ trackId: props.track.id }])
    hookHarness.render(Editor, activeProps)
    hookHarness.flushEffects()
    assert.equal(calls.length, 1, "ordinary renders must not add reads")
    hookHarness.render(Editor, props)
    hookHarness.flushEffects()
    hookHarness.render(Editor, activeProps)
    hookHarness.flushEffects()
    assert.equal(calls.length, 1, "returning to a completed unchanged read must retain the existing result")
    hookHarness.render(Editor, { ...props, track: { ...props.track, observationFeedbackRevision: 10 } })
    hookHarness.flushEffects()
    assert.equal(calls.length, 1)
    hookHarness.render(Editor, { ...activeProps, track: { ...props.track, observationFeedbackRevision: 10 } })
    hookHarness.flushEffects()
    await flushMountedRegistrationWork()
    assert.equal(calls.length, 2, "a changed feedback revision must refresh on activation")
    hookHarness.render(Editor, { ...props, permissions: { canManage: false } })
    hookHarness.flushEffects()
    assert.equal(calls.length, 2, "permission revocation never reads")
    hookHarness.render(Editor, activeProps)
    hookHarness.flushEffects()
    await flushMountedRegistrationWork()
    assert.equal(calls.length, 3, "permission restoration must obtain fresh authority")
  } finally { hookHarness.cleanup() }
})

test("subject deactivation rejects the pending observation default and preserves the user's draft on return", async () => {
  const hookHarness = createRegistrationEditorHookHarness()
  const pending = []
  const Editor = await loadMountedRegistrationEnrollmentEditor({
    hookHarness,
    loadObservation: () => { const request = createControlledPromise(); pending.push(request); return request.promise },
    loadClassDetails: async () => mountedRegistrationClassDetails(),
  })
  const props = mountedRegistrationEditorProps({ active: true })
  const calendarIn = (view) => findMountedRegistrationElement(view,
    (element) => element.props.subject === "영어" && element.props.rowIndex === 1 && Array.isArray(element.props.sessions), "first lesson calendar")
  try {
    let view = hookHarness.render(Editor, props)
    hookHarness.flushEffects()
    findMountedRegistrationElement(view, (element) => element.props.label === "영어 수업 1 선택", "class selection").props.onValueChange(MOUNTED_REGISTRATION_CLASS_ID)
    view = hookHarness.render(Editor, props)
    hookHarness.flushEffects()
    await flushMountedRegistrationWork()
    view = hookHarness.render(Editor, { ...props, active: false })
    hookHarness.flushEffects()
    pending[0].resolve(mountedRegistrationObservation)
    await flushMountedRegistrationWork()
    view = hookHarness.render(Editor, { ...props, active: false })
    assert.equal(calendarIn(view).props.sourceObservationId, "", "the hidden subject's abandoned result must not change its draft")
    assert.doesNotMatch(collectMountedRegistrationText(view).join(" "), /최근 적합 청강/)
    hookHarness.flushEffects()
    const regular = calendarIn(view).props.sessions.find((item) => item.source === "regular")
    assert.ok(regular)
    calendarIn(view).props.onSelect(regular)
    view = hookHarness.render(Editor, { ...props, active: false })
    hookHarness.flushEffects()
    view = hookHarness.render(Editor, props)
    hookHarness.flushEffects()
    assert.equal(pending.length, 2, "returning to a subject refreshes its observation authority")
    pending[1].resolve(mountedRegistrationObservation)
    await flushMountedRegistrationWork()
    view = hookHarness.render(Editor, props)
    assert.equal(calendarIn(view).props.valueDate, regular.sessionDate)
    assert.equal(calendarIn(view).props.sourceObservationId, "", "fresh observation must not overwrite an owned regular draft")
    hookHarness.flushEffects()
    hookHarness.render(Editor, { ...props, active: false })
    hookHarness.flushEffects()
    view = hookHarness.render(Editor, props)
    hookHarness.flushEffects()
    assert.equal(pending.length, 2, "the completed non-null result is reused after another subject visit")
    assert.equal(calendarIn(view).props.valueDate, regular.sessionDate)
    assert.ok(calendarIn(view).props.sessions.some((option) => option.source === "observation"), "the cached observation option survives")
  } finally { hookHarness.cleanup() }
})

test("registration application keeps both enrollment forms mounted but activates only the selected subject", async () => {
  const hookHarness = createRegistrationEditorHookHarness()
  const mounted = await loadMountedRegistrationApplication({ hookHarness, loadManagerDetail: async () => null, loadFeedback: async () => null })
  const tracks = ["영어", "수학"].map((subject, index) => ({
    id: `fixture-active-track-${index}`, taskId: "fixture-active-task", subject,
    status: "enrollment_decided", workflowStatus: "enrollment_decided", workflowRevision: 1,
    directorProfileId: null, observationAttemptCount: 0, observationSummaryVisible: false,
    migrationReviewRequired: false, legacy: false, waitingKind: null,
  }))
  const task = { id: "fixture-active-task", title: "합성 등록", studentName: "합성 학생", type: "registration", registration: null }
  const props = {
    task, detail: { task, commonRevision: 1, tracks, appointments: [], levelTests: [], consultations: [], enrollments: [], admissionBatches: [] },
    focusTrackId: tracks[0].id, viewerId: "fixture-viewer", viewerRole: "staff", subjectCapabilities: [],
    onFocusTrack: () => {}, onReload: async () => {}, onWarning: () => {}, customerMessageClient: {},
    observationRuntime: { available: false, runtimeVersion: 0 }, closeAction: null,
  }
  const originalWindow = globalThis.window
  const originalDocument = globalThis.document
  globalThis.window = { matchMedia: () => ({ matches: true }), requestAnimationFrame: () => 1, cancelAnimationFrame() {} }
  globalThis.document = { activeElement: null, getElementById: () => null }
  try {
    const view = hookHarness.render(mounted.RegistrationApplication, props)
    const shell = findMountedRegistrationElement(view, (node) => node.type === mounted.RegistrationApplicationShell, "application shell")
    const forms = findMountedRegistrationElements(shell.props.registration.props.fields, (node) => node.props.detail && node.props.track && "textbookOptions" in node.props)
    assert.equal(forms.length, 2, "both subject drafts keep their existing component lifetime")
    assert.deepEqual(forms.map((node) => [node.props.track.id, node.props.active]), [[tracks[0].id, true], [tracks[1].id, false]])
    assert.deepEqual(forms[0].props.permissions, forms[1].props.permissions, "activity must not replace the existing equal authorization")
    hookHarness.flushEffects()
    const source = await readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8")
    const wrapper = sourceBetween(source, "export function RegistrationEnrollmentTrackEditor", "export type RegistrationConsultationOutcomeEditorProps")
    assert.match(wrapper, /<RegistrationEnrollmentEditor[\s\S]*?active=\{active\}/, "the intermediate wrapper forwards selection to the real form")
  } finally {
    hookHarness.cleanup()
    globalThis.window = originalWindow
    globalThis.document = originalDocument
  }
})


test("failed observation reads retry on selection and permission revocation rejects a pending result", async () => {
  const hookHarness = createRegistrationEditorHookHarness()
  const pending = []
  const Editor = await loadMountedRegistrationEnrollmentEditor({
    hookHarness,
    loadObservation: () => { const request = createControlledPromise(); pending.push(request); return request.promise },
    loadClassDetails: async () => mountedRegistrationClassDetails(),
  })
  const props = mountedRegistrationEditorProps({ active: true })
  try {
    let view = hookHarness.render(Editor, props)
    hookHarness.flushEffects()
    findMountedRegistrationElement(view, (element) => element.props.label === "영어 수업 1 선택", "class selection").props.onValueChange(MOUNTED_REGISTRATION_CLASS_ID)
    hookHarness.render(Editor, props)
    hookHarness.flushEffects()
    pending[0].reject(new Error("synthetic unavailable"))
    await flushMountedRegistrationWork()
    hookHarness.render(Editor, { ...props, active: false })
    hookHarness.flushEffects()
    hookHarness.render(Editor, props)
    hookHarness.flushEffects()
    assert.equal(pending.length, 2, "a failed read must not become a reusable empty success")
    const denied = { ...props, permissions: { canManage: false } }
    hookHarness.render(Editor, denied)
    hookHarness.flushEffects()
    pending[1].resolve(mountedRegistrationObservation)
    await flushMountedRegistrationWork()
    view = hookHarness.render(Editor, denied)
    const calendar = findMountedRegistrationElement(view, (element) => element.props.subject === "영어" && element.props.rowIndex === 1 && Array.isArray(element.props.sessions), "first lesson calendar")
    assert.equal(calendar.props.sourceObservationId, "", "the revoked read cannot apply a default")
    hookHarness.flushEffects()
    hookHarness.render(Editor, props)
    hookHarness.flushEffects()
    assert.equal(pending.length, 3, "restoring permission starts a fresh read")
    pending[2].resolve(mountedRegistrationObservation)
    await flushMountedRegistrationWork()
    view = hookHarness.render(Editor, props)
    assert.match(collectMountedRegistrationText(view).join(" "), /최근 적합 청강/)
    hookHarness.flushEffects()
  } finally { hookHarness.cleanup() }
})

test("registration required labels start with one visible star and do not repeat a footer guide", async () => {
  const readTask = (name) => readFile(new URL(`../src/features/tasks/${name}.tsx`, import.meta.url), "utf8")
  const [caseList, appointment, consultation, enrollment, observation, completion, stepper] = await Promise.all([
    "registration-case-list", "registration-appointment-editor", "registration-application-track-actions",
    "registration-enrollment-editor", "registration-observation-editor", "registration-observation-completion",
    "registration-application-progress-stepper",
  ].map(readTask))
  const mark = '<span aria-hidden="true" className="text-destructive">*</span> '
  assert.doesNotMatch([appointment, consultation, enrollment, observation, completion].join("\n"), /RegistrationRequiredGuide/)
  for (const [source, labels] of [
    [appointment, ["예약 일시", "장소", "결과 링크"]],
    [consultation, ["상담 책임자", "상담 내용"]],
    [enrollment, ["수업 시작 일정"]],
    [observation, ["회차"]],
    [completion, ["청강 결과", "결과 메모"]],
  ]) {
    for (const label of labels) assert.ok(source.includes(mark + label), `missing prefix star on ${label}`)
  }
  assert.match(consultation, /<legend[^>]*>\{canChooseOutcome\(""\) \? <><span[^>]*>\*<\/span>\{" "\}<\/> : null\}상담 결과\{canChooseOutcome\(""\)/)
  assert.match(caseList, /viewKey === "inquiry" \|\| item\.viewKey === "inquiry_only"[\s\S]*?<dl[^>]*>[\s\S]*?<dt[^>]*>학부모<\/dt>[\s\S]*?<dd[^>]*overflow-wrap:anywhere[\s\S]*?<dt[^>]*>학생<\/dt>[\s\S]*?<dd[^>]*overflow-wrap:anywhere/)
  assert.match(stepper, /<ol[^>]*overflow-x-auto[\s\S]*?min-w-max shrink-0[\s\S]*?block whitespace-nowrap/)
})

test("mounted enrollment waits for its committed manager decision and retires a changed decision even at the same revision", async () => {
  const hookHarness = createRegistrationEditorHookHarness()
  const calls = []
  const Editor = await loadMountedRegistrationEnrollmentEditor({
    hookHarness,
    loadObservation: async input => { calls.push(input); return null },
    loadClassDetails: async () => mountedRegistrationClassDetails(),
  })
  const props = mountedRegistrationEditorProps({ active: true })
  const render = async (observationDecision, overrides = {}) => {
    hookHarness.render(Editor, { ...props, observationDecision, ...overrides })
    hookHarness.flushEffects()
    await flushMountedRegistrationWork()
  }
  try {
    await render({ status: "pending" })
    assert.equal(calls.length, 0, "enrollment must not race the manager with a second read")
    await render({ status: "ready", observationId: null })
    assert.deepEqual(calls, [{ trackId: props.track.id, decisionObservationId: null }])
    await render({ status: "ready", observationId: null })
    assert.equal(calls.length, 1)
    await render({ status: "ready", observationId: "observed" })
    assert.deepEqual(calls[1], { trackId: props.track.id, decisionObservationId: "observed" })
    await render({ status: "ready", observationId: "other" }, { active: false })
    await render({ status: "ready", observationId: "other" }, { permissions: { ...props.permissions, canManage: false } })
    assert.equal(calls.length, 2)
  } finally { hookHarness.cleanup() }
})

test("registration application publishes only the current subject's confirmed enrollment decision", async () => {
  const hookHarness = createRegistrationEditorHookHarness()
  const calls = []
  const mounted = await loadMountedRegistrationApplication({
    hookHarness,
    loadManagerDetail: (_client, { trackId }) => new Promise((resolve, reject) => calls.push({ trackId, resolve, reject })),
    loadFeedback: async () => null,
  })
  const task = { id: "fixture-active-task", title: "합성 등록", studentName: "합성 학생", type: "registration", registration: null }
  const tracks = ["영어", "수학"].map((subject, index) => ({
    id: "fixture-active-track-" + index, taskId: task.id, subject, observationFeedbackRevision: 1,
    status: "enrollment_decided", workflowStatus: "enrollment_decided", workflowRevision: 1,
    directorProfileId: null, observationAttemptCount: 0, observationSummaryVisible: false, migrationReviewRequired: false, legacy: false, waitingKind: null,
  }))
  const originalWindow = globalThis.window
  const originalDocument = globalThis.document
  globalThis.window = { matchMedia: () => ({ matches: true }), requestAnimationFrame: () => 1, cancelAnimationFrame() {} }
  globalThis.document = { activeElement: null, getElementById: () => null }
  let observationPanel
  const render = (index, revision=1) => {
    const subjectTracks = tracks.map((track, i) => i === index ? { ...track, observationFeedbackRevision: revision } : track)
    const view = hookHarness.render(mounted.RegistrationApplication, {
      task, detail: { task, commonRevision: 1, tracks: subjectTracks, appointments: [], levelTests: [], consultations: [], enrollments: [], admissionBatches: [] },
      focusTrackId: tracks[index].id, viewerId: "fixture-viewer", viewerRole: "staff", subjectCapabilities: [],
      onFocusTrack: () => {}, onReload: async () => {}, onWarning: () => {}, customerMessageClient: {},
      observationRuntime: { available: true, runtimeVersion: 1 }, closeAction: null,
    })
    hookHarness.flushEffects()
    const shell = findMountedRegistrationElement(view, node => node.type === mounted.RegistrationApplicationShell, "application shell")
    observationPanel = shell.props.observation
    const forms = findMountedRegistrationElements(shell.props.registration.props.fields, node => node.props.detail && node.props.track && "textbookOptions" in node.props)
    assert.equal(forms.length, 2)
    assert.equal(forms[1 - index].props.observationDecision, undefined)
    return forms[index].props.observationDecision
  }
  const resolve = async (i, id, taskId=task.id) => {
    calls[i].resolve({ track: { trackId: calls[i].trackId, taskId }, attempts: [], latestEnrollmentDecisionObservationId: id })
    await flushMountedRegistrationWork()
  }
  try {
    assert.deepEqual(render(0), { status: "pending" })
    assert.deepEqual(render(1), { status: "pending" })
    assert.deepEqual(render(0), { status: "pending" })
    assert.equal(calls.length, 3)
    await resolve(0, "old")
    await resolve(1, "different")
    assert.deepEqual(render(0), { status: "pending" })
    await resolve(2, "latest")
    assert.deepEqual(render(0), { status: "ready", observationId: "latest" })
    assert.deepEqual(render(0, 2), { status: "pending" })
    assert.equal(calls.length, 4)
    await resolve(3, "wrong", "other-task")
    assert.notEqual(render(0, 2)?.observationId, "wrong")
    assert.equal(observationPanel?.props?.role, "alert", "a response for a different task must offer recovery")
    assert.deepEqual(render(1), { status: "pending" })
    await resolve(4, null)
    assert.deepEqual(render(1), { status: "ready", observationId: null })
    assert.equal(calls.length, 5)
    render(1, 3)
    calls[5].reject(new Error("read failed"))
    await flushMountedRegistrationWork()
    assert.deepEqual(render(1, 3), { status: "pending" })
    assert.equal(calls.length, 6, "a failed read is never automatically retried")
    const retry = findMountedRegistrationElement(observationPanel,
      node => node.props["aria-label"] === "수학 청강 정보 다시 불러오기", "manager read retry")
    let focused = 0
    retry.props.onClick({ currentTarget: { closest: () => ({ querySelector: () => ({ focus() { focused++ } }) }) } })
    assert.equal(focused, 1)
    assert.deepEqual(render(1, 3), { status: "pending" })
    assert.equal(calls.length, 7, "one manual retry opens one new visit")
    await resolve(6, "recovered")
    assert.deepEqual(render(1, 3), { status: "ready", observationId: "recovered" })
    const source = await readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8")
    assert.match(source, /<RegistrationEnrollmentEditor[\s\S]*?observationDecision=\{observationDecision\}/)
  } finally {
    hookHarness.cleanup()
    globalThis.window = originalWindow
    globalThis.document = originalDocument
  }
})

test("registration director editor keeps unbooked visit consultations editable while locking incomplete booked visits", async () => {
  const hookHarness = createRegistrationEditorHookHarness()
  const mounted = await loadMountedRegistrationApplication({
    hookHarness,
    loadManagerDetail: async () => null,
    loadFeedback: async () => null,
    consultationMode: "visit",
  })
  const task = { id: "fixture-visit-lock-task", title: "방문상담 테스트", studentName: "홍길동", type: "registration", registration: null }
  const track = {
    id: "fixture-visit-lock-track",
    taskId: task.id,
    subject: "영어",
    observationFeedbackRevision: 1,
    status: "consultation_waiting",
    workflowStatus: "consultation_requested",
    workflowRevision: 2,
    directorProfileId: "director-1",
    directorName: "정보영",
    observationAttemptCount: 0,
    observationSummaryVisible: false,
    migrationReviewRequired: false,
    legacy: false,
    waitingKind: null,
  }
  const originalWindow = globalThis.window
  const originalDocument = globalThis.document
  globalThis.window = { matchMedia: () => ({ matches: true }), requestAnimationFrame: () => 1, cancelAnimationFrame() {} }
  globalThis.document = { activeElement: null, getElementById: () => null }
  const renderWithConsultation = (consultation) => {
    const view = hookHarness.render(mounted.RegistrationApplication, {
      task,
      detail: {
        task,
        commonRevision: 1,
        tracks: [track],
        appointments: [],
        levelTests: [],
        consultations: [consultation],
        enrollments: [],
        admissionBatches: [],
      },
      focusTrackId: track.id,
      viewerId: "fixture-viewer",
      viewerRole: "staff",
      subjectCapabilities: [],
      onFocusTrack: () => {},
      onReload: async () => {},
      onWarning: () => {},
      customerMessageClient: {},
      observationRuntime: { available: true, runtimeVersion: 1 },
      closeAction: null,
    })
    hookHarness.flushEffects()
    const shell = findMountedRegistrationElement(view, (node) => node.type === mounted.RegistrationApplicationShell, "application shell")
    const directorSection = findMountedRegistrationElement(
      shell.props.inquiry.props.editorContent,
      (node) => "applicationLocked" in (node.props || {}) && node.props.track?.id === track.id,
      "director section",
    )
    const consultationPanel = findMountedRegistrationElement(
      shell.props.consultation,
      (node) => node.props?.id === `registration-consultation-${track.id}` && node.props?.role === "tabpanel",
      "consultation focus panel",
    )
    assert.equal(consultationPanel.props["aria-labelledby"], `registration-subject-tab-${track.id}`)
    const promptNodes = findMountedRegistrationElements(
      shell.props.consultation,
      (node) => node.props?.children === "문의에서 상담 책임자를 먼저 선택하세요.",
    )
    return { directorSection, hasPrompt: promptNodes.length > 0 }
  }
  try {
    const unbooked = renderWithConsultation({
      id: "consult-unbooked",
      trackId: track.id,
      mode: "visit",
      status: "waiting",
      directorProfileId: "director-1",
      appointmentId: null,
      updatedAt: "2026-12-17T00:00:00Z",
    })
    assert.equal(unbooked.directorSection.props.applicationLocked, false, "unbooked waiting visit consultation must stay editable so booking or phone switch is not deadlocked")

    const incompleteBooked = renderWithConsultation({
      id: "consult-booked-missing-appt",
      trackId: track.id,
      mode: "visit",
      status: "scheduled",
      directorProfileId: "director-1",
      appointmentId: "appt-overflow-missing",
      updatedAt: "2026-12-17T00:00:00Z",
    })
    assert.equal(incompleteBooked.directorSection.props.applicationLocked, true, "booked visit consultation missing savedVisit must lock director editing")
    assert.equal(incompleteBooked.hasPrompt, false, "locked booked visit consultation must not show the misleading select-director prompt")

    const actionsSource = await readFile(new URL("../src/features/tasks/registration-application-track-actions.tsx", import.meta.url), "utf8")
    assert.match(actionsSource, /bookedVisitConsultationIncomplete[\s\S]*?unbookedVisitConsultationOpen[\s\S]*?const canEdit = permissions\.canManage && !applicationLocked && !bookedVisitConsultationIncomplete/)
    assert.match(actionsSource, /blocked=\{!ready \|\| !directorDirty \|\| unbookedVisitConsultationOpen\}/)
  } finally {
    hookHarness.cleanup()
    globalThis.window = originalWindow
    globalThis.document = originalDocument
  }
})
