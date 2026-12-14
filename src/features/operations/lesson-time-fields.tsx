import { useId } from "react";

import { Input } from "@/components/ui/input";

type TimeField = "startTime" | "endTime";

function lessonMinutes(value: string, end: boolean) {
  const match = /^(\d{1,2}):([0-5]\d)(?::00(?:\.0+)?)?$/.exec(value);
  if (!match) return null;
  const [, hour, minute] = match;
  if (Number(hour) > 23 && !(end && hour === "24" && minute === "00")) return null;
  return Number(hour) * 60 + Number(minute);
}

export function lessonDurationMinutes(startTime: string, endTime: string) {
  const start = lessonMinutes(startTime, false);
  const end = lessonMinutes(endTime, true);
  return start !== null && end !== null ? end - start : null;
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
  const duration = lessonDurationMinutes(startTime, endTime);
  const invalid = duration !== null && duration <= 0;
  return (
    <div className="col-span-full grid min-w-0 grid-cols-2 gap-x-2 gap-y-1">
      {([["startTime", "시작"], ["endTime", "종료"]] as const).map(([field, label]) => (
        <label key={field} className="grid min-w-0 gap-1 text-xs font-medium text-muted-foreground">
          <span>{label}</span>
          <Input
            type="time"
            disabled={disabled}
            aria-label={`${date} ${label}`}
            aria-invalid={invalid || undefined}
            aria-describedby={duration !== null ? feedbackId : undefined}
            value={field === "startTime" ? startTime : endTime}
            onChange={(event) => onChange(field, event.target.value)}
          />
        </label>
      ))}
      <span id={feedbackId} data-lesson-duration role="status"
        className={`col-span-full text-xs tabular-nums empty:hidden ${invalid ? "text-destructive" : "text-muted-foreground"}`}>
        {invalid ? "종료 시간을 시작 시간 이후로 입력해 주세요." : duration !== null ? `수업 ${duration}분${endTime.startsWith("24:00") ? " · 24:00 종료" : ""}` : null}
      </span>
    </div>
  );
}
