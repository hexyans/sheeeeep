const paths = {
  activity: 'M3 12h4l3-8 4 16 3-8h4',
  answers:
    'M9 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3M9 3h6v4H9zM8.5 14l2.2 2.2 4.8-5',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  moon: 'M20.9 13.5A9 9 0 0 1 10.5 3.1 9 9 0 1 0 20.9 13.5Z',
  auto: 'M4 4h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm8 12v4m-4 0h8',
  grip: 'M9 6h.1M9 12h.1M9 18h.1M15 6h.1M15 12h.1M15 18h.1',
  filter: 'M3 5h18l-7 8v6l-4 2v-8z',
  trash: 'M4 6h16M9 6V3h6v3M6 6l1 14h10l1-14M10 10v6m4-6v6',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  locate:
    'M19.5 12a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM12 2v4m0 12v4M2 12h4m12 0h4M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  close: 'm6 6 12 12M18 6 6 18',
  undo: 'M9 4 3 10l6 6m-5-6h10a6 6 0 1 1 0 12h-2',
  arrow: 'm9 5 7 7-7 7',
  down: 'M12 4v16m-7-7 7 7 7-7',
  plug: 'M8 3v5m8-5v5M5 8h14v3a7 7 0 0 1-14 0zm7 10v3',
  shield: 'm12 3 8 3v5c0 5-3.5 8-8 10-4.5-2-8-5-8-10V6zM9 12l2 2 4-4',
  import: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  pause: 'M8 5v14M16 5v14',
  play: 'M7 4l12 8-12 8z',
  minimize: 'M5 12h14',
  expand: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  reload: 'M20 10a8 8 0 1 0-1.4 7M20 4v6h-6',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  hidden:
    'M3 3l18 18M9 5.5A9 9 0 0 1 12 5c6.5 0 10 7 10 7a20 20 0 0 1-3 4m-3 2a8 8 0 0 1-4 1C5.5 19 2 12 2 12a18 18 0 0 1 4-5m4 3a3 3 0 0 0 4 4',
  check: 'M4.5 12.5l5 5L20 7',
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
      stroke-width={name === 'pause' || name === 'grip' ? 3 : 1.85}
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
