"use client";

import type { ReactNode, Ref } from "react";
import { Plus } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { DataTableSearchField } from "@/components/data-table/data-table-search-field";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTableWorkspaceToolbar, DataTableFilters, DATA_TABLE_FILTER_FIELD_CLASS_NAME } from "@/components/data-table/data-table-surface";
import { DataTableFilterPanel } from "@/components/data-table/data-table-filter-panel";

export type ClassFilterPanelOption = {
  value: string;
  label: string;
  disabled?: boolean;
};

export type ClassFilterPanelSelect = {
  id: string;
  label: string;
  value: string;
  options: ClassFilterPanelOption[];
  allowEmpty?: boolean;
  emptyValue?: string;
  emptyLabel?: string;
  disabled?: boolean;
  secondary?: boolean;
  onChange: (value: string) => void;
};

type ClassFilterPanelProps = {
  selects: ClassFilterPanelSelect[];
  searchValue: string;
  searchPlaceholder: string;
  onSearchChange: (value: string, options?: { syncUrl?: boolean }) => void;
  onSearchSubmit?: () => void;
  onSearchCompositionStart?: () => void;
  onSearchCompositionEnd?: (value: string) => void;
  searchInputRef?: Ref<HTMLInputElement>;
  readFeedback?: ReactNode;
  showReset?: boolean;
  onReset?: () => void;
  createLabel?: string;
  onCreate?: () => void;
  createDisabled?: boolean;
  toolbarAction?: ReactNode;
  selectionActions?: ReactNode;
  pairMobileFilters?: boolean;
};

function normalizeOptions(options: ClassFilterPanelOption[] = []) {
  return options.filter((option) => option.value);
}

export function ClassFilterPanel({
  selects,
  searchValue,
  searchPlaceholder,
  onSearchChange,
  onSearchSubmit,
  onSearchCompositionStart,
  onSearchCompositionEnd,
  searchInputRef,
  readFeedback,
  showReset = false,
  onReset,
  createLabel,
  onCreate,
  createDisabled = false,
  toolbarAction,
  selectionActions,
  pairMobileFilters = false,
}: ClassFilterPanelProps) {
  const hasCreate = Boolean(createLabel);

  const renderSelectField = (select: ClassFilterPanelSelect) => {
    const options = normalizeOptions(select.options);
    const emptyValue = select.emptyValue || "all";
    const value = select.value || (select.allowEmpty ? emptyValue : options[0]?.value || emptyValue);
    const disabled = select.disabled || (!select.allowEmpty && options.length === 0);

    return (
      <div key={select.id} className={cn(DATA_TABLE_FILTER_FIELD_CLASS_NAME, select.secondary && !groupSecondary && "max-md:col-span-2")}>
        <Label htmlFor={`${select.id}-filter`} className="text-xs font-medium text-muted-foreground">
          {select.label}
        </Label>
        <Select value={value} disabled={disabled} onValueChange={select.onChange}>
          <SelectTrigger className="h-9 w-full min-w-0" id={`${select.id}-filter`} aria-label={select.label}>
            <SelectValue placeholder={select.label}>
              {select.allowEmpty && value !== emptyValue ? options.find(option => option.value === value)?.label || value : undefined}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {select.allowEmpty ? (
              <SelectItem value={emptyValue}>{select.emptyLabel || `전체 ${select.label}`}</SelectItem>
            ) : null}
            {!select.allowEmpty && options.length === 0 ? (
              <SelectItem value={emptyValue} disabled>
                {select.emptyLabel || `${select.label} 없음`}
              </SelectItem>
            ) : null}
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  };

  const secondarySelects = selects.filter((select) => select.secondary);
  const groupSecondary = secondarySelects.length > 1;
  const summarizeSelects = (items: ClassFilterPanelSelect[]) => items.flatMap((select) => {
    const value = select.value;
    if (!value || value === (select.emptyValue || "all")) return [];
    return [{ label: select.label, value: select.options.find((option) => option.value === value)?.label || value }];
  });

  const activeFilters = summarizeSelects(selects);
  return (
    <DataTableWorkspaceToolbar
      mobileFilterSummary={!pairMobileFilters ? undefined : readFeedback || selectionActions ? null : activeFilters.map(filter => filter.value).join(" · ") || "전체"}
      aria-label={`${searchPlaceholder} 도구`}
      reserveActions={hasCreate || Boolean(toolbarAction) || Boolean(selectionActions) || Boolean(readFeedback)}
      search={<DataTableSearchField ref={searchInputRef}
        label={searchPlaceholder}
        clearLabel={`${searchPlaceholder} 지우기`}
        placeholder={searchPlaceholder}
        value={searchValue}
        onValueChange={(value, detail) => onSearchChange(value, detail ? { syncUrl: !detail.isComposing } : undefined)}
        onSubmit={() => onSearchSubmit?.()}
        onCompositionStart={onSearchCompositionStart}
        onCompositionEnd={onSearchCompositionEnd}
      />}
      actions={<>{readFeedback}{selectionActions ?? <>
        {hasCreate ? (
          <Button
            variant={createDisabled ? "outline" : "default"}
            className="shrink-0"
            onClick={onCreate}
            disabled={createDisabled}
          >
            <Plus aria-hidden="true" />
            {createLabel}
          </Button>
        ) : null}
        {toolbarAction}
      </>}</>}
      filters={<DataTableFilterPanel stableHeight touchTarget mobileColumns={2} label={`${searchPlaceholder} 조건`} onReset={onReset} canReset={showReset}
        activeFilters={activeFilters}
        secondary={groupSecondary ? {
          activeFilters: summarizeSelects(secondarySelects),
          controls: <DataTableFilters aria-label="추가 검색 조건">{secondarySelects.map(renderSelectField)}</DataTableFilters>,
        } : undefined}>
        <DataTableFilters aria-label={`${searchPlaceholder} 조건`}>
          {groupSecondary ? selects.filter((select) => !select.secondary).map(renderSelectField) : selects.map(renderSelectField)}
          {onReset ? (
            <Button type="button" variant="ghost" size="form" className="hidden md:inline-flex" disabled={!showReset} onClick={onReset}>
              조건 초기화
            </Button>
          ) : null}
        </DataTableFilters>
      </DataTableFilterPanel>}
    />
  );
}
