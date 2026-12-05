export type TimetableLayoutView =
  | "teacher-weekly"
  | "classroom-weekly"
  | "daily-teacher"
  | "daily-classroom";

type TimetablePanelLayoutInput = {
  view: TimetableLayoutView;
  gridCount: number;
};

export function getTimetablePanelLayout({
  view,
  gridCount,
}: TimetablePanelLayoutInput) {
  const isWeeklyView =
    view === "teacher-weekly" || view === "classroom-weekly";
  const fitWeeklyColumns = isWeeklyView;

  return {
    allowHorizontalScroll: !fitWeeklyColumns && !isWeeklyView,
    fitColumns: fitWeeklyColumns,
    density: gridCount === 2 ? "compact" : "comfortable",
    slotHeight: gridCount === 2 ? 32 : 38,
    timeColumnWidth: fitWeeklyColumns ? 76 : isWeeklyView ? 72 : 84,
    minColumnWidth: fitWeeklyColumns ? 0 : isWeeklyView ? 0 : 120,
  };
}

/** The first row in each gap holds its label; subsequent rows are omitted (null).
 * Keys are the original row indexes so block placement never has to be remapped.
 */
export function getCollapsedTimetableRows(
  timeSlots: readonly string[],
  panels: readonly { blocks: readonly { startSlot: number; endSlot: number }[] }[],
): ReadonlyMap<number, string | null> {
  const collapsedRows = new Map<number, string | null>();
  const occupied = new Uint8Array(timeSlots.length);
  for (const { blocks } of panels) {
    for (const { startSlot, endSlot } of blocks) {
      if (!(startSlot >= 0 && startSlot < endSlot && endSlot <= timeSlots.length)) return collapsedRows;
      // Even a partial overlap occupies the row; an exact end is exclusive.
      occupied.fill(1, Math.floor(startSlot), Math.ceil(endSlot));
    }
  }

  let gapStart = occupied.indexOf(1) + 1;
  for (let row = gapStart; row < occupied.length; row += 1) {
    if (!occupied[row]) continue;
    if (row - gapStart >= 4) { // Four half-hour rows; preserve shorter gaps and the outer buffer.
      const [start] = timeSlots[gapStart].split("-");
      const [, end] = timeSlots[row - 1].split("-");
      collapsedRows.set(gapStart, `${start}–${end}`);
      for (let hidden = gapStart + 1; hidden < row; hidden += 1) collapsedRows.set(hidden, null);
    }
    gapStart = row + 1;
  }
  return collapsedRows;
}
