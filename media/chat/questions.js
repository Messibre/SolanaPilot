// Questions to the user. Nothing happens until the answer, so a question is the only thing in a box.
import { box, button, byId, count, el, list, pathText, post, spoken, str } from "./dom.js";
import { canMove, follow, reveal, watch } from "./feed.js";
import { facts } from "./parts.js";
import { addTry, contentOf, waitOn } from "./path.js";
import { announce, offerQuestion, showDone, showWaiting } from "./status.js";

const STEP_OF = { write: "files", fix: "build", runCode: "build", tests: "tests", override: "deploy", airdrop: "deploy", deploy: "deploy", register: "register" };
/** A list of files can be long. Its buttons stay in view; other questions are read to the end first. */
const HAS_LONG_LIST = ["write", "fix", "tests"];

const open = new Map();
const input = byId("input");

function changeText(file) {
  const added = count(file.added);
  const removed = count(file.removed);
  const node = el("span", "change");
  if (file.isNew === true) node.append(el("span", "", "new "));
  if (added > 0 || removed === 0) node.append(el("span", "added", `+${added}`), spoken(" lines added "));
  if (removed > 0) node.append(el("span", "removed", `\u2212${removed}`), spoken(" lines removed"));
  return node;
}

function fileRow(id, file, name) {
  const link = button(name, "file", () => post({ type: "viewDiff", id, path: file.path }));
  link.setAttribute("aria-label", `Open diff of ${str(file.path, 300)}`);
  link.title = str(file.path, 300);
  const warning = file.warning && el("p", "file-warning", str(file.warning, 300));
  return box("li", "", box("div", "file-line", link, changeText(file)), warning);
}

/** Files under their folder: the folder is quiet and breaks after a "/", the name stays whole. */
function fileList(id, files) {
  const folders = new Map();
  files.forEach((file) => {
    const path = str(file.path, 300);
    const cut = path.lastIndexOf("/") + 1;
    const folder = path.slice(0, cut);
    folders.set(folder, [...(folders.get(folder) ?? []), fileRow(id, file, path.slice(cut) || path)]);
  });
  const groups = [...folders].map(([folder, rows]) => {
    const title = el("p", "folder");
    if (!folder) title.textContent = "Your folder";
    folder.split(/(?<=\/)/).forEach((part) => title.append(part, el("wbr")));
    return box("li", "", title, box("ul", "", ...rows));
  });
  return box("ul", "file-list", ...groups);
}

function answerButtons(message, answer) {
  // When there are problems, the safe answer is the main button and comes first.
  const isRisky = message.kind === "override";
  const yes = button(str(message.approve, 60), isRisky ? "danger" : "primary", () => answer(true));
  const no = button(str(message.decline, 60), isRisky ? "primary" : "secondary", () => answer(false));
  return box("div", "answers", ...(isRisky ? [no, yes] : [yes, no]));
}

function card(message, id) {
  const heading = el("h4", "", str(message.title, 200));
  heading.id = `question-${id}`;
  heading.tabIndex = -1;
  const problems = list(message.problems, 50).map((problem) => box("li", "", pathText(str(problem, 1000))));
  const files = list(message.files).filter((file) => typeof file.path === "string");
  const row = answerButtons(message, (approved) => post({ type: "approval", id, approved }));
  const node = box(
    "section",
    `question ${HAS_LONG_LIST.includes(message.kind) ? "long" : ""}`,
    heading,
    message.text && el("p", "", str(message.text, 1000)),
    message.warning && el("p", "warning", str(message.warning, 500)),
    problems.length > 0 && box("ul", "problems", ...problems),
    files.length > 0 && fileList(id, files),
    list(message.details).length > 0 && facts(message.details),
    row,
  );
  node.setAttribute("aria-labelledby", heading.id);
  return { node, heading, row };
}

/** Moving the focus must not interrupt someone who types, picks a setting or reads output. */
function canTakeFocus() {
  const active = document.activeElement;
  if (!document.hasFocus() || !canMove()) return false;
  if (active === input) return input.value === "";
  return !active?.matches("select, pre, summary");
}

export function ask(message) {
  const id = str(message.id, 100);
  const step = Object.hasOwn(STEP_OF, message.kind) ? STEP_OF[message.kind] : "files";
  const { node, heading, row } = card(message, id);
  const fix = message.kind === "fix" ? addTry("Fix") : undefined;
  fix?.set("waiting", "needs your answer");
  (fix?.node ?? contentOf(step)).append(node);
  const goOn = waitOn(step);

  const show = () => {
    contentOf(step);
    reveal(node);
    heading.focus({ preventScroll: true });
  };
  showWaiting(show);
  open.set(id, { node, row, goOn, fix, unwatch: watch(node, (isVisible) => offerQuestion(!isVisible)) });
  if (canTakeFocus()) show();
  else {
    if (canMove()) reveal(node);
    announce(`Your answer is needed: ${str(message.title, 200)}`);
  }
}

export function closeQuestion(id, approved) {
  const question = open.get(id);
  if (!question) return;
  open.delete(id);
  const { node, row, goOn, fix, unwatch } = question;
  unwatch();
  const hadFocus = node.contains(document.activeElement);
  row.replaceWith(el("p", "answered", approved ? "You said yes." : "You said no."));
  // The preview behind the names is gone, so they stop being buttons.
  node.querySelectorAll(".file").forEach((link) => link.replaceWith(el("span", "file", link.textContent)));
  node.classList.add("closed");
  fix?.set(approved ? "done" : "skipped", approved ? "applied" : "not applied");
  goOn();
  showDone();
  if (hadFocus) input.focus({ preventScroll: true });
  follow();
}

export function closeAllQuestions() {
  [...open.keys()].forEach((id) => closeQuestion(id, false));
}
