import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

import ts from "typescript";
import { preserveUnchangedSeoulDateTime } from "../src/lib/seoul-datetime-input.ts";

const root = new URL("../", import.meta.url);

async function readPickerSource() {
  return readFile(new URL("src/components/ui/date-time-picker.tsx", root), "utf8");
}

function loadPickerHelpers(source, helperNames = [
  "TIME_OPTIONS",
  "FULL_DAY_TIME_OPTIONS",
  "normalizeTimeInput",
  "splitLocalDateTime",
  "mergeLocalDateTime",
  "getDateTimePickerDraftState",
  "getTimePickerOptions",
]) {
  const helperStart = source.indexOf("const TIME_OPTION_START_MINUTES");
  const helperEnd = source.indexOf("type DatePickerControlProps");

  assert.ok(helperStart >= 0, "time option helpers should exist");
  assert.ok(helperEnd > helperStart, "picker helper section should precede the component props");

  const helperSource = `${source.slice(helperStart, helperEnd)}\nmodule.exports = { ${helperNames.join(", ")} };`;
  const compiled = ts.transpileModule(helperSource, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const sandboxModule = { exports: {} };

  vm.runInNewContext(compiled, { module: sandboxModule, exports: sandboxModule.exports });
  return sandboxModule.exports;
}

test("date-time drafts preserve the complete counterpart and never synthesize a missing half", async () => {
  const source = await readPickerSource();
  const {
    splitLocalDateTime,
    mergeLocalDateTime,
  } = loadPickerHelpers(source);
  const initial = splitLocalDateTime("2026-07-11T01:27");

  assert.deepEqual({ ...initial }, { date: "2026-07-11", time: "01:27" });
  assert.equal(mergeLocalDateTime("2026-07-12", initial.time), "2026-07-12T01:27");
  assert.equal(mergeLocalDateTime(initial.date, "23:59"), "2026-07-11T23:59");
  assert.equal(mergeLocalDateTime("2026-07-12", ""), "");
  assert.equal(mergeLocalDateTime("", "01:27"), "");
  for (const [value, draft] of [
    ["2026-07-11", { date: "2026-07-11", time: "" }],
    ["00:47", { date: "", time: "00:47" }],
  ]) {
    assert.deepEqual({ ...splitLocalDateTime(value) }, { date: "", time: "" }, "existing consumers accept complete values only");
    assert.deepEqual({ ...splitLocalDateTime(value, true) }, draft);
  }
});

test("time validity spans the full day while restricted candidates can omit legacy values", async () => {
  const source = await readPickerSource();
  const {
    TIME_OPTIONS,
    FULL_DAY_TIME_OPTIONS,
    normalizeTimeInput,
    getTimePickerOptions,
  } = loadPickerHelpers(source);

  assert.equal(normalizeTimeInput("01:27"), "01:27");
  assert.equal(normalizeTimeInput("2359"), "23:59");
  assert.equal(normalizeTimeInput("24:00"), "");
  assert.equal(normalizeTimeInput("09:60"), "");

  assert.equal(TIME_OPTIONS[0], "09:00");
  assert.equal(TIME_OPTIONS.at(-1), "23:30");
  assert.equal(FULL_DAY_TIME_OPTIONS.length, 24 * 6);
  assert.equal(FULL_DAY_TIME_OPTIONS[0], "00:00");
  assert.equal(FULL_DAY_TIME_OPTIONS.at(-1), "23:50");

  const optionsWithLegacyTime = Array.from(getTimePickerOptions(FULL_DAY_TIME_OPTIONS, "01:27"));
  assert.ok(optionsWithLegacyTime.includes("01:27"));
  assert.equal(optionsWithLegacyTime.filter((value) => value === "01:27").length, 1);
  assert.deepEqual(optionsWithLegacyTime, [...optionsWithLegacyTime].sort());

  assert.deepEqual(
    Array.from(getTimePickerOptions(["13:00", "13:10", "21:30"], "09:00", false)),
    ["13:00", "13:10", "21:30"],
    "a restricted picker must not reinsert an out-of-window legacy time into its selectable options",
  );
});

test("combined picker keeps partial drafts internal, syncs external resets, and exposes a default or supplied clear name", async () => {
  const source = await readPickerSource();
  const componentStart = source.indexOf("export function DateTimePickerControl");
  const componentSource = source.slice(componentStart);

  assert.ok(componentStart >= 0, "DateTimePickerControl should be exported");
  assert.match(componentSource, /const \[draft, setDraft\] = React\.useState\(\(\) => splitLocalDateTime\(value, allowPartialValue\)/);
  assert.match(componentSource, /const next = splitLocalDateTime\(value, allowPartialValue\)\s+setDraft\(next\)\s+initialDraft.current = next\s+setOpen\(false\)\s+\}, \[value, allowPartialValue\]\)/);
  assert.match(componentSource, /allowPartialValue = false/);
  assert.match(componentSource, /!restrictToTimeOptions && \(\s*<Input\s+type="text"[\s\S]*?inputMode="numeric"/);
  assert.doesNotMatch(componentSource, /type="(?:date|time|datetime-local)"/);
  assert.match(componentSource, /function apply[\s\S]*mergeLocalDateTime\(draft.date, nextTime\)[\s\S]*if \(disabled \|\| !nextValue \|\| \(restrictToTimeOptions && !timeOptions\.includes\(exactMinute\(nextTime\)\)\)\) return[\s\S]*if \(value !== nextValue\) onChange\(nextValue\)/);
  assert.match(componentSource, /function handleClear[\s\S]*initialDraft\.current = \{ date: "", time: "" \}\s+setDraft\(initialDraft\.current\)[\s\S]*onChange\(""\)/);
  assert.match(source, /type DateTimePickerControlProps = \{[\s\S]*?clearAriaLabel\?: string[\s\S]*?timeOptions\?: string\[\][\s\S]*?preserveSelectedTimeOption\?: boolean/);
  assert.match(componentSource, /clearAriaLabel = `\$\{ariaLabel\} 지우기`/);
  assert.match(componentSource, /aria-label=\{clearAriaLabel\}/);
  assert.match(componentSource, /timeOptions = FULL_DAY_TIME_OPTIONS/);
  assert.match(componentSource, /preserveSelectedTimeOption = true/);
  assert.match(componentSource, /options=\{timeOptions\}/);
  assert.match(componentSource, /preserveSelectedTimeOption=\{preserveSelectedTimeOption\}/);
  assert.match(componentSource, /className=\{cn\("grid min-w-0 gap-1\.5/);
});

test("combined picker reports empty partial complete and cleared draft states", async () => {
  const source = await readPickerSource();
  const { getDateTimePickerDraftState } = loadPickerHelpers(source, ["getDateTimePickerDraftState"]);
  const combinedPickerSource = source.slice(source.indexOf("type DateTimePickerControlProps"));

  assert.deepEqual({ ...getDateTimePickerDraftState("", "") }, {
    date: "",
    time: "",
    isComplete: false,
    isPartial: false,
  });
  assert.deepEqual({ ...getDateTimePickerDraftState("2026-07-23", "") }, {
    date: "2026-07-23",
    time: "",
    isComplete: false,
    isPartial: true,
  });
  assert.deepEqual({ ...getDateTimePickerDraftState("", "09:00") }, {
    date: "",
    time: "09:00",
    isComplete: false,
    isPartial: true,
  });
  assert.deepEqual({ ...getDateTimePickerDraftState("2026-07-23", "09:00") }, {
    date: "2026-07-23",
    time: "09:00",
    isComplete: true,
    isPartial: false,
  });
  assert.match(combinedPickerSource, /onDraftStateChange\?: \(state: DateTimePickerDraftState\) => void/);
  assert.match(combinedPickerSource, /getDateTimePickerDraftState\(draft\.date, draft\.time\)/);
  assert.match(combinedPickerSource, /onDraftStateChangeRef\.current\?\.\(getDateTimePickerDraftState\(/);
  assert.match(combinedPickerSource, /function handleClear[\s\S]*initialDraft\.current = \{ date: "", time: "" \}\s+setDraft\(initialDraft\.current\)/);
});

test("combined picker forwards its date trigger ref to the actual button", async () => {
  const source = await readPickerSource();
  const datePickerSource = source.slice(
    source.indexOf("type DatePickerControlProps"),
    source.indexOf("type TimePickerControlProps"),
  );
  const combinedPickerSource = source.slice(source.indexOf("type DateTimePickerControlProps"));

  assert.match(datePickerSource, /triggerRef\?: React\.Ref<HTMLButtonElement>/);
  assert.match(datePickerSource, /<Button[\s\S]*ref=\{triggerRef\}/);
  assert.match(combinedPickerSource, /dateTriggerRef\?: React\.Ref<HTMLButtonElement>/);
  assert.match(combinedPickerSource, /React\.useImperativeHandle\(dateTriggerRef, \(\) => triggerRef\.current/);
  assert.match(combinedPickerSource, /<PopoverTrigger asChild>\s+<Button\s+ref=\{triggerRef\}/);
});

test("date and time controls keep selected-time scrolling inside the listbox", async () => {
  const source = await readPickerSource();
  const datePickerSource = source.slice(
    source.indexOf("type DatePickerControlProps"),
    source.indexOf("type TimePickerControlProps"),
  );
  const timePickerSource = source.slice(
    source.indexOf("type TimePickerControlProps"),
    source.indexOf("type DateTimePickerControlProps"),
  );

  assert.match(datePickerSource, /disablePortal\?: boolean/);
  assert.match(datePickerSource, /showLinkedDates\?: boolean/);
  assert.match(datePickerSource, /<PopoverContent[\s\S]*disablePortal=\{disablePortal\}/);
  assert.match(datePickerSource, /\{showLinkedDates && normalizedLinkedDates\.length > 0 \?/);
  assert.match(timePickerSource, /options\?: string\[\]/);
  assert.match(timePickerSource, /preserveSelectedTimeOption\?: boolean/);
  assert.match(timePickerSource, /disablePortal\?: boolean/);
  assert.match(timePickerSource, /getTimePickerOptions\(options, normalizedValue, preserveSelectedTimeOption\)/);
  assert.match(timePickerSource, /selectedOptionRef/);
  assert.match(timePickerSource, /timeListRef/);
  assert.match(timePickerSource, /scrollTimeOptionWithinList\(timeListRef\.current, selectedOptionRef\.current, "center"\)/);
  assert.match(timePickerSource, /scrollTimeOptionWithinList\(timeListRef\.current, nextOption, "nearest"\)/);
  assert.match(
    timePickerSource,
    /React\.useEffect\(\(\) => \{[\s\S]*?scrollTimeOptionWithinList[\s\S]*?\}, \[autoFocus\]\)/,
    "opening may center the active option once, but only within the listbox",
  );
  assert.match(timePickerSource, /open && \(\s*<TimeOptionList[\s\S]*autoFocus/);
  assert.doesNotMatch(timePickerSource, /\}, \[activeTime,/);
  assert.doesNotMatch(timePickerSource, /scrollIntoView/);
  assert.match(timePickerSource, /<PopoverContent[\s\S]*disablePortal=\{disablePortal\}/);
});

test("combined date-time controls preserve the readable time label when a clear action is present", async () => {
  const source = await readPickerSource();
  const timePickerSource = source.slice(
    source.indexOf("type TimePickerControlProps"),
    source.indexOf("type DateTimePickerControlProps"),
  );
  const combinedPickerSource = source.slice(source.indexOf("type DateTimePickerControlProps"));

  assert.match(timePickerSource, /showIcon\?: boolean/);
  assert.match(timePickerSource, /showIcon = true/);
  assert.match(timePickerSource, /\{showIcon \? <Clock aria-hidden="true" \/> : null\}/);
  assert.equal(combinedPickerSource.match(/<PopoverTrigger /g).length, 1);
  assert.match(combinedPickerSource, /<span>\{label\}<\/span>/);
  assert.doesNotMatch(combinedPickerSource, /truncate|<Clock/);
});

test("combined picker exposes opt-in required semantics through described-by text", async () => {
  const source = await readPickerSource();
  const datePickerSource = source.slice(
    source.indexOf("type DatePickerControlProps"),
    source.indexOf("type TimePickerControlProps"),
  );
  const timePickerSource = source.slice(
    source.indexOf("type TimePickerControlProps"),
    source.indexOf("type DateTimePickerControlProps"),
  );
  const combinedPickerSource = source.slice(source.indexOf("type DateTimePickerControlProps"));

  assert.match(datePickerSource, /ariaDescribedBy\?: string/);
  assert.match(datePickerSource, /aria-describedby=\{ariaDescribedBy\}/);
  assert.match(timePickerSource, /ariaDescribedBy\?: string/);
  assert.match(timePickerSource, /aria-describedby=\{ariaDescribedBy\}/);
  assert.match(combinedPickerSource, /required\?: boolean/);
  assert.match(combinedPickerSource, /required = false/);
  assert.match(combinedPickerSource, /const requiredDescriptionId = React\.useId\(\)/);
  assert.match(combinedPickerSource, /const description = \[ariaDescribedBy, required && requiredDescriptionId/);
  assert.match(combinedPickerSource, /aria-describedby=\{description\}/);
  assert.match(combinedPickerSource, /id=\{requiredDescriptionId\} className="sr-only">필수 입력<\/span>/);
  assert.doesNotMatch(combinedPickerSource, /aria-required/);
});

test("picker triggers announce current values and time options use one keyboard entry point", async () => {
  const source = await readPickerSource();
  const {
    getPickerAccessibleLabel,
    getNextTimeOptionIndex,
  } = loadPickerHelpers(source, ["getPickerAccessibleLabel", "getNextTimeOptionIndex"]);
  const datePickerSource = source.slice(
    source.indexOf("type DatePickerControlProps"),
    source.indexOf("type TimePickerControlProps"),
  );
  const timePickerSource = source.slice(
    source.indexOf("type TimePickerControlProps"),
    source.indexOf("type DateTimePickerControlProps"),
  );

  assert.equal(getPickerAccessibleLabel("문의일 날짜", "2026. 07. 11."), "문의일 날짜: 2026. 07. 11.");
  assert.equal(getPickerAccessibleLabel("문의일 날짜", ""), "문의일 날짜");
  assert.equal(getNextTimeOptionIndex("ArrowDown", 0, 3), 1);
  assert.equal(getNextTimeOptionIndex("ArrowDown", 2, 3), 0);
  assert.equal(getNextTimeOptionIndex("ArrowUp", 0, 3), 2);
  assert.equal(getNextTimeOptionIndex("Home", 2, 3), 0);
  assert.equal(getNextTimeOptionIndex("End", 0, 3), 2);
  assert.equal(getNextTimeOptionIndex("Enter", 1, 3), -1);

  assert.match(datePickerSource, /aria-label=\{getPickerAccessibleLabel\(ariaLabel, selectedDateLabel\)\}/);
  assert.match(timePickerSource, /aria-label=\{getPickerAccessibleLabel\(ariaLabel, selectedTimeLabel\)\}/);
  assert.match(timePickerSource, /role="listbox"/);
  assert.match(timePickerSource, /role="option"/);
  assert.match(timePickerSource, /aria-selected=\{selected\}/);
  assert.match(timePickerSource, /tabIndex=\{time === activeTime \? 0 : -1\}/);
  assert.match(timePickerSource, /handleTimeOptionKeyDown/);
  assert.match(timePickerSource, /onKeyDown=\{\(event\) => handleTimeOptionKeyDown\(event, index\)\}/);
  assert.match(timePickerSource, /selectedOptionRef\.current\?\.focus\(\{ preventScroll: true \}\)/);
  assert.match(timePickerSource, /scrollTimeOptionWithinList\(timeListRef\.current, selectedOptionRef\.current, "center"\)/);
  assert.doesNotMatch(timePickerSource, /scrollIntoView/);
  assert.match(timePickerSource, /<PopoverTrigger asChild>/);
  assert.match(timePickerSource, /onChange\(time\)[\s\S]*setOpen\(false\)/);
  assert.doesNotMatch(timePickerSource, /onCloseAutoFocus/);
});

test("all minute edits require a real Gregorian day and a complete 24-hour minute", async () => {
  const { mergeLocalDateTime, getDateTimePickerDraftState } = loadPickerHelpers(await readPickerSource());
  for (const day of ["2026-02-29", "2026-04-31", "0000-02-29", "2026-01-00", "2026-13-01"]) {
    assert.equal(mergeLocalDateTime(day, "00:47"), "");
    assert.equal(getDateTimePickerDraftState(day, "00:47").isPartial, true);
  }
  for (const invalid of ["0", "0:47", "24:00", "-1000", "00:60", "12:3", "12:00:05", "07xx13"]) {
    assert.equal(mergeLocalDateTime("2024-02-29", invalid), "");
    assert.equal(getDateTimePickerDraftState("", invalid).isPartial, true);
  }
  for (let minute = 0; minute < 1440; minute++) {
    const time = String(Math.floor(minute / 60)).padStart(2, "0") + ":" + String(minute % 60).padStart(2, "0");
    assert.equal(mergeLocalDateTime("2024-02-29", time), "2024-02-29T" + time);
    assert.equal(mergeLocalDateTime("2024-02-29", time.replace(":", "")), "2024-02-29T" + time);
  }
});

test("Dashboard date-times never fall back to a native date-time field", async () => {
  const { readdir } = await import("node:fs/promises");
  const src = new URL("src/", root);
  const files = (await readdir(src, { recursive: true })).filter(path => /\.[jt]sx?$/.test(path));
  const offenders = [];
  for (const path of files) {
    const source = await readFile(new URL(path, src), "utf8");
    if (/["'` ]datetime-local["'` ]/.test(source)) offenders.push(path);
  }
  assert.ok(files.includes("features/tasks/ops-task-workspace.tsx"));
  assert.deepEqual(offenders, []);
});

test("a non-time edit preserves the exact stored instant, not just the rendered Seoul minute", () => {
  const stored = "2026-12-15T04:47:29.123456Z";
  assert.equal(preserveUnchangedSeoulDateTime("2026-12-15T13:47", stored), stored);
  assert.equal(preserveUnchangedSeoulDateTime("2026-12-15T13:48", stored), "2026-12-15T13:48");
  assert.equal(preserveUnchangedSeoulDateTime("", stored), "");
});
