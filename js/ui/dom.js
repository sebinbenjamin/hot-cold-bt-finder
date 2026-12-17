// @ts-check

/**
 * Typed element lookup that fails loudly at startup, not with a null deref mid-hunt.
 * @template {Element} T
 * @param {string} id
 * @param {abstract new (...args: any[]) => T} type
 * @returns {T}
 */
export function byId(id, type){
  const el = document.getElementById(id);
  if(!(el instanceof type)) throw new Error(`#${id} is missing or not a ${type.name}.`);
  return el;
}

/**
 * Write text only when it changed: avoids needless layout and stops live regions re-announcing
 * an unchanged verdict on every advertisement.
 * @param {Element} el
 * @param {string} text
 */
export function setText(el, text){
  if(el.textContent !== text) el.textContent = text;
}

/**
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {string} [className]
 * @returns {HTMLElementTagNameMap[K]}
 */
export function h(tag, className){
  const el = document.createElement(tag);
  if(className) el.className = className;
  return el;
}
