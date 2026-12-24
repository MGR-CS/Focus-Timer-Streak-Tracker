interface Props {
  readonly label: string;
  /** 0 to 1; anything beyond is shown as full or empty. */
  readonly fraction: number;
  /** What a screen reader says instead of a percentage. */
  readonly text: string;
  /** Places to divide the bar, each 0 to 1. */
  readonly marks?: readonly number[];
}

const percent = (fraction: number): string => `${Math.min(1, Math.max(0, fraction)) * 100}%`;

export function ProgressBar({ label, fraction, text, marks = [] }: Props) {
  return (
    <div
      className="bar"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.floor(Math.min(1, Math.max(0, fraction)) * 100)}
      aria-valuetext={text}
    >
      <span className="fill" style={{ width: percent(fraction) }} />
      {marks.map((mark) => (
        <span key={mark} className="mark" style={{ left: percent(mark) }} />
      ))}
    </div>
  );
}
