/** Decorative: the button around each icon carries the name. */
const icon = { width: 20, height: 20, viewBox: '0 0 20 20', fill: 'none', stroke: 'currentColor', strokeWidth: 2.5, 'aria-hidden': true } as const;

export const ArrowLeft = () => (
  <svg {...icon}>
    <path d="M17 10H4M10 4l-6 6 6 6" />
  </svg>
);

export const ArrowRight = () => (
  <svg {...icon}>
    <path d="M3 10h13M10 4l6 6-6 6" />
  </svg>
);

/** Points down when something can be opened, up when it can be closed. */
export const Chevron = ({ up }: { readonly up: boolean }) => (
  <svg {...icon} width={14} height={14}>
    <path d={up ? 'M4 13l6-6 6 6' : 'M4 7l6 6 6-6'} />
  </svg>
);

export const Speaker = ({ muted }: { readonly muted: boolean }) => (
  <svg {...icon} strokeWidth={2}>
    <path d="M3 7.5h3l4-4v13l-4-4H3z" fill="currentColor" />
    {muted ? <path d="M13 7.5l5 5M18 7.5l-5 5" /> : <path d="M13 7a4 4 0 010 6M15.5 4.5a8 8 0 010 11" />}
  </svg>
);

export const Check = () => (
  <svg {...icon} width={12} height={12} strokeWidth={4}>
    <path d="M3 10l5 5 9-10" />
  </svg>
);
