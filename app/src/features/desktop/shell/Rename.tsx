import { isComposing } from './keymap';

/** A name being changed where it stands. Enter and leaving it keep what is typed, Escape does not. */
export function Rename({ name, label, onDone }: {
  readonly name: string;
  readonly label: string;
  /** Null when nothing was changed. `byKey` when the keyboard ended it, so the focus has to go back. */
  readonly onDone: (name: string | null, byKey: boolean) => void;
}) {
  const end = (field: HTMLInputElement, keep: boolean, byKey: boolean) => {
    // It loses the focus when it goes away, and that must not end it a second time.
    if (field.dataset.ended !== undefined) return;
    field.dataset.ended = '';
    const typed = field.value.trim();
    onDone(keep && typed !== name ? typed : null, byKey);
  };
  return (
    <input
      type="text"
      className="rename"
      aria-label={label}
      defaultValue={name}
      maxLength={60}
      autoComplete="off"
      spellCheck={false}
      ref={(field) => {
        field?.focus({ preventScroll: true });
        field?.select();
      }}
      onBlur={(event) => end(event.currentTarget, true, false)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if ((event.key !== 'Enter' && event.key !== 'Escape') || isComposing(event.nativeEvent)) return;
        // Or the same Enter presses whatever has the focus next.
        event.preventDefault();
        end(event.currentTarget, event.key === 'Enter', true);
      }}
    />
  );
}
