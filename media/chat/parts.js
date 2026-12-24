// Pieces used in several places: addresses, facts, buttons and answers of the AI.
import { action, box, button, el, list, post, scrollable, spoken, str } from "./dom.js";
import { announce } from "./status.js";

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** An address in groups of four. The gaps are only spacing, so copying and reading give the plain address. */
export function address(value) {
  const node = el("code", "address");
  if (!ADDRESS.test(value)) {
    node.textContent = value;
    return node;
  }
  value.match(/.{1,4}/g).forEach((group, i) => {
    if (i > 0) node.append(el("wbr"));
    node.append(el("span", "", group));
  });
  return node;
}

export function copyButton(label, text) {
  const node = button(label, "link", () => {
    navigator.clipboard.writeText(text).then(
      () => {
        node.textContent = "Copied";
        announce("Copied.");
        setTimeout(() => (node.textContent = label), 2000);
      },
      () => {
        node.textContent = "Select it and copy";
        announce("Copying did not work. Select the text instead.");
      },
    );
  });
  return node;
}

function factValue(item) {
  const value = str(item.value, 500);
  if (item.kind === "address") return address(value);
  if (item.kind === "transaction") return el("code", "transaction", value);
  return value;
}

/** Labels with values. Amounts line up on the right, like on a receipt. */
export function facts(items) {
  const dl = el("dl", "facts");
  list(items, 40).forEach((item) => {
    if (!item.label) return;
    const kind = ["address", "transaction", "amount", "total"].includes(item.kind) ? item.kind : "plain";
    dl.append(box("div", `fact ${kind}`, el("dt", "", str(item.label, 100)), box("dd", "", factValue(item))));
  });
  return dl;
}

/** What a button does that the page can do alone. */
const pageActions = new Map();
export const definePageAction = (name, run) => pageActions.set(name, run);

/** The first button is the main one. The others are links, so there is one clear next step. */
export function actionButtons(actions, programName) {
  const usable = list(actions, 8).filter((item) => typeof item.action === "string" && item.label);
  const buttons = usable.map((item, i) => {
    const onPage = pageActions.get(item.action);
    const run = () => (onPage ? onPage(programName) : action(item.action));
    return button(str(item.label, 60), i === 0 ? "primary" : "link", run);
  });
  const [main, ...others] = buttons;
  return box("div", "next-steps", main, others.length > 0 && box("div", "links", ...others));
}

function codeBlock(code, language) {
  const bar = box("figcaption", "", el("span", "", language || "code"), copyButton("Copy", code));
  bar.append(button("Insert at cursor", "link", () => post({ type: "insertCode", code })));
  const pre = scrollable(`${language || "Code"} example`);
  pre.append(el("code", "", code));
  return box("figure", "code", bar, pre);
}

/** Text with `code` and **strong** words. Everything else stays as it is. */
function inline(tag, text) {
  const node = el(tag);
  text.split(/(`[^`]+`|\*\*[^*]+\*\*)/).forEach((part) => {
    if (/^`[^`]+`$/.test(part)) node.append(el("code", "", part.slice(1, -1)));
    else if (/^\*\*[^*]+\*\*$/.test(part)) node.append(el("strong", "", part.slice(2, -2)));
    else if (part) node.append(part);
  });
  return node;
}

const BULLET = /^\s*[-*] /;
const NUMBER = /^\s*\d+[.)] /;
const HEADING = /^#{1,6} /;

/** Shows paragraphs, headings, lists and ``` code of an answer. Everything else stays plain text. */
export function answer(text) {
  const node = box("div", "answer", spoken("Answer: "));
  let code;
  let items;
  const addItem = (tag, line, pattern) => {
    if (items?.localName !== tag) node.append((items = el(tag)));
    items.append(inline("li", line.replace(pattern, "")));
  };
  const endCode = () => {
    node.append(codeBlock(code.lines.join("\n"), code.language));
    code = undefined;
  };
  text.split("\n").forEach((line) => {
    const isFence = /^\s*```/.test(line);
    if (isFence && code) endCode();
    else if (isFence) code = { language: line.replace(/^\s*```/, "").trim().slice(0, 30), lines: [] };
    else if (code) code.lines.push(line);
    else if (BULLET.test(line)) return addItem("ul", line, BULLET);
    else if (NUMBER.test(line)) return addItem("ol", line, NUMBER);
    else if (HEADING.test(line)) node.append(inline("h3", line.replace(HEADING, "")));
    else if (line.trim()) node.append(inline("p", line));
    else return;
    items = undefined;
  });
  if (code) endCode();
  return node;
}
