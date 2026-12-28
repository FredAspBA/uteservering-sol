/**
 * Skapar ett element. Text blir alltid textnoder, aldrig HTML: namn och
 * adresser kommer från OpenStreetMap, som vem som helst kan redigera.
 * @param {string} tag - t.ex. "span.card-name"
 */
export function h(tag, props = {}, ...children) {
  const [name, ...classes] = tag.split(".");
  const el = document.createElement(name);
  if (classes.length) el.className = classes.join(" ");
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

/** Sätter text bara när den ändrats; slidern anropar detta många gånger i sekunden. */
export function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}
