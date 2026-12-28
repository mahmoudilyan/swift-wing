export type Place = { row: number; column: number };
export type GridSize = { rowCount: number; columnCount: number; pageRows: number };
export type Press = { key: string; isCommand: boolean };

export const headerRow = -1;

type Move = (place: Place, size: GridSize, isCommand: boolean) => Place;

const moves: ReadonlyMap<string, Move> = new Map<string, Move>([
  ['ArrowUp', ({ row, column }) => ({ row: row - 1, column })],
  ['ArrowDown', ({ row, column }) => ({ row: row + 1, column })],
  ['ArrowLeft', ({ row, column }) => ({ row, column: column - 1 })],
  ['ArrowRight', ({ row, column }) => ({ row, column: column + 1 })],
  ['Home', ({ row }, _size, isCommand) => ({ row: isCommand ? 0 : row, column: 0 })],
  [
    'End',
    ({ row }, { columnCount, rowCount }, isCommand) => ({
      row: isCommand ? rowCount - 1 : row,
      column: columnCount - 1,
    }),
  ],
  ['PageUp', ({ row, column }, { pageRows }) => ({ row: Math.max(0, row - pageRows), column })],
  ['PageDown', ({ row, column }, { pageRows }) => ({ row: row + pageRows, column })],
]);

const limit = (value: number, least: number, most: number) =>
  Math.max(least, Math.min(value, most));

export function keepInside({ row, column }: Place, { columnCount, rowCount }: GridSize): Place {
  return {
    row: limit(row, headerRow, rowCount - 1),
    column: limit(column, 0, columnCount - 1),
  };
}

export function findMove({ key, isCommand }: Press, place: Place, size: GridSize): Place | null {
  const next = moves.get(key)?.(place, size, isCommand);
  return next === undefined ? null : keepInside(next, size);
}
