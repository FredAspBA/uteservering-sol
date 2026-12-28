// Egenritade ikoner, 16×16, i samma linjestil. Alltid dekorativa: text eller
// aria-label säger vad knappen gör.

const line = (d) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`;

const SHAPES = {
  sun: `<circle cx="8" cy="8" r="3" fill="currentColor"/>${line("M8 1v1.6M8 13.4V15M1 8h1.6M13.4 8H15M3 3l1.1 1.1M11.9 11.9L13 13M13 3l-1.1 1.1M4.1 11.9L3 13")}`,
  // Halva solen: sol på någon sida av huset, men inte på alla.
  part: `<path d="M8 5a3 3 0 0 0 0 6z" fill="currentColor"/>${line("M8 5a3 3 0 0 1 0 6zM8 1v1.6M8 13.4V15M1 8h1.6M3 3l1.1 1.1M4.1 11.9L3 13")}`,
  shade: `<path d="M2 13C2 6 7 2 14 2c0 7-4 11-10.5 11z" fill="currentColor"/><path d="M3 12.5C6 9 9 6 12 4" stroke="var(--color-surface)" stroke-width="1" fill="none"/>`,
  night: `<path d="M13.5 10A6 6 0 0 1 6 2.5 6 6 0 1 0 13.5 10z" fill="currentColor"/>`,
  cloud: line("M4.5 13a3 3 0 0 1-.3-6A4 4 0 0 1 12 6.2a3.4 3.4 0 0 1-.4 6.8z"),
  prev: line("M10 3L5 8l5 5"),
  next: line("M6 3l5 5-5 5"),
  chevron: line("M3 6l5 5 5-5"),
  map: line("M1.5 3.5l4-1.5 5 2 4-1.5v10l-4 1.5-5-2-4 1.5zM5.5 2v10M10.5 4v10"),
  cube: line("M8 1.5l6 3.2v6.6l-6 3.2-6-3.2V4.7zM2 4.7l6 3.2 6-3.2M8 7.9v6.6"),
  plus: line("M8 3v10M3 8h10"),
  minus: line("M3 8h10"),
  locate: `<circle cx="8" cy="8" r="1.5" fill="currentColor"/>${line("M8 3.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM8 1v2.5M8 12.5V15M1 8h2.5M12.5 8H15")}`,
  search: line("M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM10.5 10.5L14 14"),
  clock: line("M8 1.8a6.2 6.2 0 1 0 0 12.4A6.2 6.2 0 0 0 8 1.8zM8 4.5V8l2.5 1.5"),
  check: line("M3 8.5l3.5 3.5L13 4.5"),
  glass: line("M4 2h8c.3 3.5-1.2 6-4 6S3.7 5.5 4 2zM8 8v5.5M5.5 13.5h5"),
  star: line("M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z"),
  starFilled: `<path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>`,
  up: line("M5 7l3-5c1.2 0 1.8.8 1.6 2L9.2 6h3.6c.9 0 1.4.7 1.2 1.5l-1.3 5c-.2.6-.7 1-1.3 1H5zM5 7H2v6.5h3"),
  down: line("M11 9l-3 5c-1.2 0-1.8-.8-1.6-2l.4-2H3.2C2.3 10 1.8 9.3 2 8.5l1.3-5c.2-.6.7-1 1.3-1H11zM11 9h3V2.5h-3"),
  share: line("M8 10V1.8M5 4.5l3-3 3 3M3.5 8v6h9V8"),
  route: line("M8 14.5S3 9.7 3 6.3a5 5 0 0 1 10 0c0 3.4-5 8.2-5 8.2zM8 4.5a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6z"),
  globe: line("M8 1.8a6.2 6.2 0 1 0 0 12.4A6.2 6.2 0 0 0 8 1.8zM1.8 8h12.4M8 1.8c2 2 2.5 4 2.5 6.2S10 12.2 8 14.2c-2-2-2.5-4-2.5-6.2S6 3.8 8 1.8z"),
  warning: line("M8 2l6.5 11.5h-13zM8 6.5v3M8 11.5v.1"),
};

/** @returns {SVGElement} */
export function icon(name) {
  const t = document.createElement("template");
  t.innerHTML = `<svg class="icon icon-${name}" viewBox="0 0 16 16" aria-hidden="true" focusable="false">${SHAPES[name]}</svg>`;
  return t.content.firstChild;
}

/** Byter <span data-icon="x"> i den statiska sidan mot ikonen. */
export function fillIcons(root = document) {
  for (const el of root.querySelectorAll("[data-icon]")) el.replaceWith(icon(el.dataset.icon));
}
