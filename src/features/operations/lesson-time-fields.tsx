import { useId } from "react";

import { TimePickerControl } from "@/components/ui/date-time-picker";
import { Input } from "@/components/ui/input";

type TimeField = "startTime" | "endTime";

// The shared menu defaults to office hours. Lessons may start at any minute of the day.
const timeOptions = Array.from({ length: 24 * 6 }, (_, index) =>
  `${String(Math.floor(index / 6)).padStart(2, "0")}:${String((index % 6) * 10).padStart(2, "0")}`,
);

function lessonSeconds(value: string, end: boolean) {
  const match = /^(\d{1,2}):([0-5]\d)(?::([0-5]\d(?:\.\d{1,6})?))?$/.exec(value);
  if (!match) return null;
  const [, hour, minute, second = "0"] = match;
  const seconds = Number(hour) * 3600 + Number(minute) * 60 + Number(second);
  return seconds < 86400 || (end && seconds === 86400) ? seconds : null;
}

// Show zero seconds as minutes without changing the underlying saved value.
function timeLabel(value: string) {
  return value.replace(/^(\d{1,2}):(\d{2})(?::00(?:\.0+)?)?$/, (_, hour: string, minute: string) =>
    `${hour.padStart(2, "0")}:${minute}`);
}

export function getLessonTimeRange(startTime: string, endTime: string) {
  const start = lessonSeconds(startTime, false);
  const end = lessonSeconds(endTime, true);
  const duration = start !== null && end !== null ? (end - start) / 60 : null;
  const invalidStart = Boolean(startTime) && start === null;
  const invalidEnd = Boolean(endTime) && end === null;
  const reversed = duration !== null && duration <= 0;
  const error = invalidStart || invalidEnd ? "시작·종료 시간을 시:분 형식으로 확인해 주세요."
    : reversed ? "종료 시간을 시작 시간 이후로 입력해 주세요." : "";
  return { duration, error, invalid: { startTime: invalidStart || reversed, endTime: invalidEnd || reversed } };
}

/** Never infer a missing time or materialize a duration in a lesson. */
export function LessonTimeFields({ date, startTime, endTime, disabled, onChange }: {
  date: string;
  startTime: string;
  endTime: string;
  disabled?: boolean;
  onChange: (field: TimeField, value: string) => void;
}) {
  const feedbackId = useId();
  const { duration, error, invalid } = getLessonTimeRange(startTime, endTime);
  const feedback = error || (Number.isInteger(duration)
    ? `수업 ${duration}분${endTime.startsWith("24:00") ? " · 24:00 종료" : ""}` : "");
  return (
    <div className="col-span-full grid min-w-0 grid-cols-2 gap-x-2 gap-y-1">
      {([["startTime", "시작"], ["endTime", "종료"]] as const).map(([field, label]) => {
        const value = timeLabel(field === "startTime" ? startTime : endTime);
        const id = `${feedbackId}-${field}`;
        const name = `${date} ${label}`;
        return (
          <div key={field} className="grid min-w-0 gap-1">
            <label htmlFor={id} className="text-xs font-medium text-muted-foreground">{label}</label>
            <div className="flex min-w-0 items-center gap-1">
              <Input
                id={id}
                type="text"
                inputMode="numeric"
                placeholder="HH:MM"
                className="tabular-nums"
                data-lesson-time={field}
                disabled={disabled}
                aria-label={name}
                aria-invalid={invalid[field] || undefined}
                aria-describedby={feedback ? feedbackId : undefined}
                value={value}
                onChange={(event) => onChange(field, event.target.value.replace(/^(\d{2})(\d{2})$/, "$1:$2"))}
              />
              <TimePickerControl
                ariaLabel={`${name} 시각 선택`}
                ariaDescribedBy={feedback ? feedbackId : undefined}
                className="w-auto justify-center [&>span]:sr-only [@media(any-pointer:coarse)]:min-w-11"
                disabled={disabled}
                options={timeOptions}
                value={/^\d{2}:\d{2}$/.test(value) ? value : ""}
                onChange={(next) => { if (!disabled && next !== value) onChange(field, next); }}
              />
            </div>
          </div>
        );
      })}
      <span id={feedbackId} data-lesson-duration role="status"
        className={`col-span-full text-xs tabular-nums empty:hidden ${error ? "text-destructive" : "text-muted-foreground"}`}>
        {feedback}
      </span>
    </div>
  );
}
