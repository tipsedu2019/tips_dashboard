import { useId, useRef, useState, type Ref } from "react";
import { CalendarIcon, ChevronLeft, ChevronRight, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DatePickerControl } from "@/components/ui/date-time-picker";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const seoulDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" });

export function todayInSeoul() {
  return seoulDay.format(new Date());
}

type LessonPickerProps = {
  ariaLabel: string;
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
};

/** The shared calendar uses local Date fields. The schedule only stores civil date keys. */
export function LessonDatePicker({
  ariaLabel, value, onChange, disabled, fallbackDate, addedMonthRange, clearable = true, required,
}: LessonPickerProps & {
  fallbackDate?: string;
  addedMonthRange?: { startDate: string; endDate: string } | null;
  clearable?: boolean;
  required?: boolean;
}) {
  const errorId = useId();
  const missing = required && !value;
  const trigger = useRef<HTMLButtonElement>(null);
  const [navigation, setNavigation] = useState<{ anchor: string; month: Date } | null>(null);
  const date = [value, fallbackDate].find(key => key && /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(key));
  const anchor = (date || todayInSeoul()).slice(0, 7);
  const [year, month] = anchor.split("-").map(Number);
  const linkedDates = (() => {
    if (!addedMonthRange) return undefined;
    const dates: Array<{ value: string }> = [];
    const cursor = new Date(`${addedMonthRange.startDate}T00:00:00Z`);
    const end = new Date(`${addedMonthRange.endDate}T00:00:00Z`);
    if (!Number.isFinite(cursor.getTime()) || !Number.isFinite(end.getTime()) || cursor > end) return undefined;
    for (let step = 0; step < 120 && cursor <= end; step += 1) {
      dates.push({ value: cursor.toISOString().slice(0, 10) });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    return dates;
  })();

  function selectDate(date: string) {
    setNavigation(null);
    if (!disabled && date !== value) onChange(date);
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center" onFocus={(event) => {
      if (trigger.current?.contains(event.target)) setNavigation(null);
    }}>
      <DatePickerControl
        triggerRef={trigger}
        ariaLabel={ariaLabel}
        ariaDescribedBy={missing ? errorId : undefined}
        className="min-w-0 flex-1 tabular-nums"
        value={value}
        disabled={disabled}
        month={navigation?.anchor === anchor ? navigation.month : new Date(year, month - 1, 1)}
        onMonthChange={(next) => setNavigation({ anchor, month: next })}
        linkedDates={linkedDates}
        strictLinkedDates={Boolean(addedMonthRange)}
        showLinkedDates={false}
        onChange={selectDate}
      />
      {clearable && value && !disabled && !addedMonthRange ? (
        <Button
          type="button" variant="ghost" size="icon" aria-label={`${ariaLabel} 지우기`}
          onClick={() => { selectDate(""); trigger.current?.focus(); }}
        >
          <X aria-hidden="true" />
        </Button>
      ) : null}
      {missing ? <span id={errorId} className="w-full pt-1 text-xs text-destructive">{ariaLabel}을 선택해 주세요.</span> : null}
    </div>
  );
}

/** Browsing a year must not change the read range or create a draft. */
export function LessonMonthPicker({
  ariaLabel, value, onChange, disabled, describedBy, triggerRef,
}: LessonPickerProps & { describedBy?: string; triggerRef?: Ref<HTMLButtonElement> }) {
  const [year, setYear] = useState<number | null>(null);
  const selectedMonth = useRef<HTMLButtonElement>(null);
  const shownYear = year ?? Number(value.slice(0, 4));
  return (
    <Popover open={year !== null && !disabled}
      onOpenChange={(open) => setYear(open && !disabled ? Number(value.slice(0, 4)) : null)}>
      <PopoverTrigger asChild>
        <Button
          ref={triggerRef} type="button" variant="outline" value={value} disabled={disabled}
          aria-label={`${ariaLabel}: ${value}`} aria-describedby={describedBy}
          className="min-w-0 flex-1 justify-between font-normal tabular-nums sm:w-40"
        >
          {value.slice(0, 4)}년 {Number(value.slice(5))}월
          <CalendarIcon aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label={ariaLabel}
        collisionPadding={12}
        className="grid max-w-[calc(100vw-2rem)] gap-2 p-3"
        onOpenAutoFocus={(event) => {
          if (!selectedMonth.current) return;
          event.preventDefault();
          selectedMonth.current.focus({ preventScroll: true });
        }}
      >
        <div className="flex items-center justify-between">
          <Button type="button" variant="ghost" size="icon" aria-label="이전 연도" disabled={shownYear <= 1}
            onClick={() => setYear(shownYear - 1)}>
            <ChevronLeft aria-hidden="true" />
          </Button>
          <span className="text-sm font-medium tabular-nums" aria-live="polite">{shownYear}년</span>
          <Button type="button" variant="ghost" size="icon" aria-label="다음 연도" disabled={shownYear >= 9999}
            onClick={() => setYear(shownYear + 1)}>
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
        <div className="grid grid-cols-3 gap-1">
          {Array.from({ length: 12 }, (_, index) => {
            const key = `${String(shownYear).padStart(4, "0")}-${String(index + 1).padStart(2, "0")}`;
            return (
              <Button key={key} type="button" size="form" variant={key === value ? "default" : "ghost"}
                ref={key === value ? selectedMonth : undefined}
                aria-pressed={key === value} aria-label={`${shownYear}년 ${index + 1}월`}
                onClick={() => {
                  if (!disabled && key !== value) onChange(key);
                  setYear(null);
                }}>
                {index + 1}월
              </Button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
