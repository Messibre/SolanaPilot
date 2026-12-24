// Small helpers for building the page. Text from the extension is limited in length and only ever
// becomes text: nothing here or elsewhere in this folder sets HTML.

const vscode = acquireVsCodeApi();

const MAX_TEXT = 100000;

/** Sends a message to the extension, which checks it again. */
export function post(message) {
  vscode.postMessage(message);
}

export const action = (name) => post({ type: "action", action: name });

export const byId = (id) => document.getElementById(id);

export function str(value, max = MAX_TEXT) {
  if (typeof value !== "string") return "";
  return value.length > max ? value.slice(0, max) + "\n[cut]" : value;
}

export const list = (value, max = 200) =>
  (Array.isArray(value) ? value.slice(0, max) : []).filter((item) => item !== null && item !== undefined);

export const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** An element with children. Empty children are left out. */
export function box(tag, className, ...children) {
  const node = el(tag, className);
  node.append(...children.filter(Boolean));
  return node;
}

export function button(label, className, onClick) {
  const node = el("button", className, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

/** Text for screen readers only. */
export const spoken = (text) => el("span", "sr-only", text);

/** The mark of a step on the path. Its meaning is always next to it in words. */
export function mark(state) {
  const node = el("span", "mark");
  node.dataset.state = state;
  node.setAttribute("aria-hidden", "true");
  return node;
}

/** A path that breaks after a "/", so a file name stays whole. */
export function pathText(path, className = "path") {
  const node = el("span", className);
  path.split(/(?<=[/\\])/).forEach((part, i) => {
    if (i > 0) node.append(el("wbr"));
    node.append(part);
  });
  return node;
}

export function folded(summary, className, ...children) {
  const details = box("details", className, el("summary", "", summary), ...children);
  return details;
}

/** Long output that can be scrolled with the keyboard. */
export function scrollable(label, text = "") {
  const pre = el("pre", "", text);
  pre.tabIndex = 0;
  pre.setAttribute("role", "region");
  pre.setAttribute("aria-label", label);
  return pre;
}
