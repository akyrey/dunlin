import { Button } from "@roost/ui";
import { useId, useState } from "react";

import type { RowCount } from "../../ipc";
import { pageCount, pageSizes } from "./model";

type Props = {
  /** Rows on this page. */
  shown: number;
  offset: number;
  pageSize: number;
  count: RowCount | null;
  counting: boolean;
  hasMore: boolean;
  onCount: () => void;
  onPrevious: () => void;
  onNext: () => void;
  /** Go to a 1-based page number (task 11.11). */
  onGoTo: (page: number) => void;
  onPageSize: (size: number) => void;
};

const formatCount = (count: RowCount | null): string => {
  if (!count || count.kind === "unknown") return "";
  const rows = Number(count.rows).toLocaleString("en-US");
  return count.kind === "exact" ? `${rows} rows` : `~${rows} rows`;
};

/** The table data tab's page controls: rows shown, count, previous, next, page number, size. */
export function Pagination(props: Props) {
  const { shown, offset, pageSize, count, counting, hasMore } = props;
  const id = useId();
  const pages = pageCount(count, pageSize);
  const current = Math.floor(offset / pageSize) + 1;
  const [draft, setDraft] = useState<string | null>(null);
  const first = offset + 1;
  const last = offset + shown;
  return (
    <span className="ml-auto flex items-center gap-2">
      <span role="status" aria-label="Rows shown" className="text-zinc-400">
        {shown === 0
          ? "No rows"
          : `Rows ${first.toLocaleString("en-US")}–${last.toLocaleString("en-US")}`}
        {count && count.kind !== "unknown" && ` of ${formatCount(count)}`}
      </span>
      {count?.kind !== "exact" && (
        <Button
          variant="ghost"
          className="px-1 py-0 text-xs"
          disabled={counting}
          onClick={props.onCount}
        >
          {counting ? "Counting…" : "Count exactly"}
        </Button>
      )}
      <Button
        variant="ghost"
        className="px-1 py-0 text-xs"
        aria-label="Previous page"
        disabled={offset === 0}
        onClick={props.onPrevious}
      >
        ‹
      </Button>
      <form
        className="flex items-center gap-1 text-zinc-500"
        onSubmit={(e) => {
          e.preventDefault();
          const page = Number(draft);
          setDraft(null);
          if (pages !== null && Number.isInteger(page) && page >= 1 && page <= pages) {
            props.onGoTo(page);
          }
        }}
      >
        <label htmlFor={id} className="sr-only">
          Page number
        </label>
        <input
          id={id}
          inputMode="numeric"
          className="w-12 rounded bg-zinc-800 px-1 py-0.5 text-right text-zinc-200 disabled:opacity-50"
          disabled={pages === null}
          title={pages === null ? "Count the rows to jump to a page" : `Pages 1–${String(pages)}`}
          value={draft ?? String(current)}
          onChange={(e) => {
            setDraft(e.target.value.replace(/\D/g, ""));
          }}
          onBlur={() => {
            setDraft(null);
          }}
        />
        {pages !== null && <span>/ {pages.toLocaleString("en-US")}</span>}
      </form>
      <Button
        variant="ghost"
        className="px-1 py-0 text-xs"
        aria-label="Next page"
        disabled={!hasMore}
        onClick={props.onNext}
      >
        ›
      </Button>
      <select
        aria-label="Page size"
        className="rounded bg-zinc-800 px-1 py-0.5 text-zinc-200"
        value={pageSize}
        onChange={(e) => {
          props.onPageSize(Number(e.target.value));
        }}
      >
        {pageSizes(pageSize).map((size) => (
          <option key={size} value={size}>
            {size} / page
          </option>
        ))}
      </select>
    </span>
  );
}
