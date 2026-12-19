const paths = {
  pause: 'M8 5v14M16 5v14',
  play: 'M7 4l12 8-12 8z',
  minimize: 'M5 12h14',
  expand: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  reload: 'M20 10a8 8 0 1 0-1.4 7M20 4v6h-6',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  hidden:
    'M3 3l18 18M9 5.5A9 9 0 0 1 12 5c6.5 0 10 7 10 7a20 20 0 0 1-3 4m-3 2a8 8 0 0 1-4 1C5.5 19 2 12 2 12a18 18 0 0 1 4-5m4 3a3 3 0 0 0 4 4',
  check: 'M4.5 12.5l5 5L20 7',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v5m0-9v.5',
  warning:
    'M12 8v5m0 3v.5M10 4.5l-8 14A1.5 1.5 0 0 0 3.5 21h17a1.5 1.5 0 0 0 1.5-2.5l-8-14a2.2 2.2 0 0 0-4 0Z',
  error: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM9 9l6 6M15 9l-6 6',
  book: 'M12 6c-2-2-6-2-10-2v15c4 0 8 0 10 2 2-2 6-2 10-2V4c-4 0-8 0-10 2v15',
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width={name === 'pause' ? 3 : 1.9}
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
