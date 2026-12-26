// Output of the build tools: the newest line, and all of it on demand.
import { el, folded, scrollable } from "./dom.js";

const MAX_LOG = 200000;
const COLOR_CODES = /\u001b\[[0-9;?]*[A-Za-z]/g;

/** The last line that says something. A progress bar rewrites its line, so only its newest text counts. */
function lastLine(text) {
  const lines = text.split("\n").map((line) => line.split("\r").filter((part) => part.trim()).at(-1) ?? "");
  return lines.findLast((line) => /[A-Za-z0-9]/.test(line))?.trim().slice(0, 300) ?? "";
}

export function createOutput(parent, label) {
  const line = el("p", "last-line");
  const pre = scrollable(label);
  const details = folded("Full output", "output", pre);
  let text = "";
  let isDrawing = false;

  const draw = () => {
    isDrawing = false;
    line.textContent = lastLine(text.slice(-4000)) || line.textContent;
    if (!details.open) return;
    const atEnd = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 40;
    pre.textContent = text;
    if (atEnd) pre.scrollTop = pre.scrollHeight;
  };
  details.addEventListener("toggle", draw);
  parent.append(line, details);

  return {
    add(chunk) {
      text = (text + chunk.replace(COLOR_CODES, "")).slice(-MAX_LOG);
      if (isDrawing) return;
      isDrawing = true;
      requestAnimationFrame(draw);
    },
    /** The newest line is only interesting while the tool runs. */
    end: () => line.remove(),
  };
}
