import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface DataColumn {
  key: string;
  header: ReactNode;
  align?: 'left' | 'right' | 'center';
  /** Visually emphasize this column (e.g. "Recommended") */
  highlight?: boolean;
  className?: string;
}

export interface DataRow {
  key: string;
  cells: Record<string, ReactNode>;
}

interface DataTableProps {
  columns: DataColumn[];
  rows: DataRow[];
  /** Keep the first column visible while the table scrolls horizontally */
  stickyFirst?: boolean;
  minWidth?: number;
  caption?: string;
  className?: string;
}

const alignClass = { left: 'text-left', right: 'text-right', center: 'text-center' } as const;

/** Tabular-numeral table with hairline rows, optional sticky first column and highlighted column. */
export function DataTable({ columns, rows, stickyFirst = true, minWidth = 560, caption, className }: DataTableProps) {
  return (
    <div className={cn('overflow-x-auto rounded-md border', className)}>
      <table className="w-full border-collapse text-[13px]" style={{ minWidth }}>
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="border-b bg-muted/40">
            {columns.map((col, i) => (
              <th
                key={col.key}
                scope="col"
                className={cn(
                  'px-3 py-2.5 text-xs font-medium text-muted-foreground',
                  alignClass[col.align ?? (i === 0 ? 'left' : 'right')],
                  i === 0 && stickyFirst && 'sticky left-0 z-10 bg-muted',
                  col.highlight && 'bg-primary/5 text-foreground',
                  col.className,
                )}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.key} className="border-b last:border-b-0">
              {columns.map((col, i) => (
                <td
                  key={col.key}
                  className={cn(
                    'px-3 py-2.5 align-top',
                    alignClass[col.align ?? (i === 0 ? 'left' : 'right')],
                    i === 0 ? 'font-medium text-foreground' : 'tabular text-foreground',
                    i === 0 && stickyFirst && 'sticky left-0 z-10 bg-card',
                    col.highlight && 'bg-primary/5',
                    col.className,
                  )}
                >
                  {row.cells[col.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
