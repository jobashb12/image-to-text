const shapes = {
  image: <><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="1.6" /><path d="m4 18 5-4.5 3 2.5 4-4 5 4.5" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  x: <path d="m7 7 10 10M17 7 7 17" />,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M15 9V6.500A2.500 2.500 0 0 0 12.500 4h-6A2.500 2.500 0 0 0 4 6.500v6A2.500 2.500 0 0 0 6.500 15H9" /></>,
  check: <path d="m5 12.500 4.500 4.500L19 7.500" />,
  down: <path d="M12 4v11m-4.500-4.500L12 15l4.500-4.500M5 20h14" />,
  rotate: <path d="M19.500 12A7.500 7.500 0 1 1 17 6.400L19.500 9M19.500 4v5h-5" />,
  theme: <><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" /></>,
};

export function Icon({ name, className }: { name: keyof typeof shapes; className?: string }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>{shapes[name]}</svg>;
}
