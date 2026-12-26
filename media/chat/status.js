// The line above the input: what happens now, for how long, and the way to stop it. What is said to
// screen readers is separate, so each step and each question is announced once and output never is.
import { byId } from "./dom.js";

const line = byId("activity");
const lineMark = byId("activity-mark");
const text = byId("activity-text");
const time = byId("activity-time");
const showQuestion = byId("show-question");
const live = byId("status");

let startedAt = 0;
let timer;
let onTick = () => {};

export function announce(message) {
  live.textContent = message;
}

function clock(ms) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function tick() {
  const elapsed = Date.now() - startedAt;
  time.textContent = clock(elapsed);
  onTick(clock(elapsed), elapsed);
}

function setState(state) {
  line.dataset.state = state;
  lineMark.dataset.state = state;
}

function stopClock() {
  clearInterval(timer);
  time.textContent = "";
}

/** Shows work that is going on and counts its time. `callback` gets the time for the step itself. */
export function showWork(message, callback = () => {}) {
  stopClock();
  setState("running");
  text.textContent = message;
  showQuestion.hidden = true;
  startedAt = Date.now();
  onTick = callback;
  tick();
  timer = setInterval(tick, 1000);
}

/** Leads back to a question that is out of view. */
export function offerQuestion(isOutOfView) {
  showQuestion.hidden = !isOutOfView;
}

/** Shows that nothing goes on until the user answers. `reveal` leads to the question. */
export function showWaiting(reveal) {
  stopClock();
  setState("waiting");
  text.textContent = "Waiting for your answer";
  showQuestion.onclick = reveal;
}

/** Shows how something ended, or nothing. */
export function showDone(message = "") {
  stopClock();
  setState("idle");
  text.textContent = message;
  showQuestion.hidden = true;
}
