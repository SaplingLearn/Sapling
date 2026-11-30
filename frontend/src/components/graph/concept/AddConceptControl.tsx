"use client";

/** The toolbar's manual add-concept composer (#330): an opener button, or the
 *  name input + Add once open. Enter submits, Escape cancels. */
export function AddConceptControl({
  adding, name, saving, onNameChange, onSubmit, onOpen, onCancel,
}: {
  adding: boolean;
  name: string;
  saving: boolean;
  onNameChange: (name: string) => void;
  onSubmit: () => void;
  onOpen: () => void;
  onCancel: () => void;
}) {
  return adding ? (
    <span className="inline-flex gap-1.5 items-center">
      <input
        data-testid="graph-add-concept-input"
        autoFocus
        value={name}
        placeholder="Concept name"
        onChange={(e) => onNameChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") onSubmit();
          if (e.key === "Escape") onCancel();
        }}
        className="text-sm py-[5px] px-2.5 border border-border rounded-[var(--r-full)] bg-bg-panel w-45"
      />
      <button
        data-testid="graph-add-concept-submit"
        className="btn btn--sm btn--primary"
        disabled={!name.trim() || saving}
        onClick={onSubmit}
      >
        Add
      </button>
    </span>
  ) : (
    <button
      data-testid="graph-add-concept"
      className="btn btn--sm"
      onClick={onOpen}
    >
      ＋ Add concept
    </button>
  );
}
