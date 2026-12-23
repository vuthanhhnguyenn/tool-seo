import { wordDiff } from "../_utils/diff";
import { changedText } from "../_utils/selection";

/** Old words struck through in red, new words underlined in blue. */
export function DiffView({ before, after, changesOnly }: { before: string; after: string; changesOnly?: boolean }) {
  if (changesOnly) {
    const changed = changedText(before, after);
    return (
      <div className="flex flex-col gap-2 wrap-anywhere whitespace-pre-wrap">
        {changed.before && <del aria-label="Nội dung bỏ" className="rounded bg-danger/10 p-2 text-danger">{changed.before}</del>}
        {changed.after && <ins aria-label="Nội dung thêm" className="rounded bg-accent/10 p-2 text-accent">{changed.after}</ins>}
        {!changed.before && !changed.after && <p className="text-muted">Nội dung giữ nguyên.</p>}
      </div>
    );
  }
  return (
    <div className="max-h-96 overflow-y-auto rounded-lg border border-line bg-raised p-3 text-sm whitespace-pre-wrap">
      {wordDiff(before, after).map((part, i) =>
        part.kind === "same" ? (
          <span key={i}>{part.text} </span>
        ) : part.kind === "add" ? (
          <ins key={i} className="bg-accent/10 text-accent">
            {part.text}{" "}
          </ins>
        ) : (
          <del key={i} className="bg-danger/10 text-danger">
            {part.text}{" "}
          </del>
        ),
      )}
    </div>
  );
}
