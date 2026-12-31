import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";

interface Props {
  id: string;
  label: string;
  icon: ReactNode;
  value: string;
  onChange: (value: string) => void;
  /** Values of earlier searches, newest first. */
  options: string[];
  /** Called when the list opens, to refresh `options`. */
  onOpen: () => void;
}

/** A text box with a dropdown of recent values. Picking one fills the box; it does not search. */
export function RecentInput({ id, label, icon, value, onChange, options, onOpen }: Props) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = `${id}-list`;

  const show = () => {
    setActive(-1);
    setOpen(true);
    onOpen();
  };

  const pick = (option: string) => {
    onChange(option);
    setOpen(false);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) show();
      else setActive((i) => Math.min(i + 1, options.length - 1));
    } else if (e.key === "ArrowUp" && open) {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && open && options[active] !== undefined) {
      e.preventDefault();
      pick(options[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <div className="field recent-input">
      <label htmlFor={id} className="sr-only">{label}</label>
      <div className="recent-box">
        <span className="box-icon">{icon}</span>
        <input
          ref={inputRef}
          id={id}
          data-testid={id}
          placeholder={label}
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => setOpen(false)}
        />
        {/* preventDefault on mousedown keeps the focus in the box, so blur does not close the list. */}
        <button
          type="button"
          tabIndex={-1}
          data-testid={`${id}-toggle`}
          aria-label={`Recent ${label.toLowerCase()}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            inputRef.current?.focus();
            if (open) setOpen(false);
            else show();
          }}
        >
          ▾
        </button>
        {open && (
          <ul id={listId} data-testid={listId} role="listbox" aria-label={`Recent ${label.toLowerCase()}`}>
            {options.map((option, i) => (
              <li
                key={option}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(option)}
              >
                {option}
              </li>
            ))}
            {options.length === 0 && <li className="muted">No recent searches yet</li>}
          </ul>
        )}
      </div>
    </div>
  );
}
