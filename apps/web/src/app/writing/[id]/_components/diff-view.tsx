import { wordDiff } from "../_utils/diff";

/** Old words struck through in red, new words underlined in blue. */
export function DiffView({ before, after }: { before: string; after: string }) {
  return (
    <div className="max-h-96 overflow-y-auto rounded-lg border border-line bg-raised p-3 text-sm whitespace-pre-wrap">
      {wordDiff(before, after).map((part, i) =>
        part.kind === "same" ? (
          <span key={i}>{part.text} </span>
        ) : part.kind === "add" ? (
          <ins key={i} className="bg-blue/10 text-blue">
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
