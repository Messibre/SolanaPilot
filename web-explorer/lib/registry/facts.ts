import { NETWORK } from "@/lib/format";

/** Who can put new code at the address of a program. */
export type ProgramControl = { kind: "address"; address: string } | { kind: "nobody" } | { kind: "unknown" };

/** What the network says about the address that an entry names. */
export type ProgramState =
  | { kind: "deployed"; control: ProgramControl }
  /** There was a program, and it was closed. */
  | { kind: "closed" }
  /** Nothing is at the address. */
  | { kind: "missing" }
  /** Something is there, but it is not a program. */
  | { kind: "not_a_program" }
  /** The network did not answer. */
  | { kind: "unknown" };

export interface StateReading {
  state: ProgramState;
  /** Not set when the state is unknown. */
  readAt?: string;
}

export interface Verdict {
  /** good: the network confirms the entry. problem: it speaks against it. open: it cannot tell. */
  tone: "good" | "problem" | "open";
  title: string;
  text: string;
}

/** The registry program asks for the upgrade authority only since its second version, and only at that moment. */
const UNPROVEN =
  "The registry did not check older entries, and control can change later. So the name and the description may not come from the people who made it.";

/** What the state means for somebody who wants to trust an entry. */
export function judgeEntry(state: ProgramState, registeredBy: string): Verdict {
  switch (state.kind) {
    case "missing":
      return { tone: "problem", title: `There is no program at this address on ${NETWORK}`, text: "The entry is in the registry, but the network has nothing at this address." };
    case "not_a_program":
      return { tone: "problem", title: "This address is not a program", text: "The network has an account here, but it holds no code that can run." };
    case "closed":
      return { tone: "problem", title: "This program was closed", text: "It cannot run any more. Only its entry in the registry is left." };
    case "unknown":
      return { tone: "open", title: "The network does not answer right now", text: "So this page cannot tell whether the program exists or who controls it. Try again in a minute." };
    case "deployed":
      return judgeControl(state.control, registeredBy);
  }
}

function judgeControl(control: ProgramControl, registeredBy: string): Verdict {
  if (control.kind === "nobody") {
    return { tone: "open", title: "Nobody can change this program", text: `Its code is final. That also means this page cannot tell who made it. ${UNPROVEN}` };
  }
  if (control.kind === "unknown") {
    return { tone: "open", title: "This page cannot tell who controls this program", text: UNPROVEN };
  }
  if (control.address === registeredBy) {
    return { tone: "good", title: "Registered by the wallet that controls it", text: "The name and the description come from someone who can change this program." };
  }
  return { tone: "problem", title: "Registered by a wallet that does not control it", text: `Another address can change this program. ${UNPROVEN} Is it your program? Register it with SolanaPilot, and you take over this entry.` };
}

/** Short answers to the questions people ask about a program. */
export function describeState(state: ProgramState, registeredBy: string): { exists: string; canChange: string; isRegistrant: string } {
  if (state.kind === "unknown") return { exists: "Unknown", canChange: "Unknown", isRegistrant: "Unknown" };
  if (state.kind !== "deployed") {
    const exists = { closed: "No, it was closed", missing: "No", not_a_program: "No, something else is at this address" }[state.kind];
    return { exists, canChange: "There is no program to change", isRegistrant: "There is no program to compare with" };
  }
  const { control } = state;
  if (control.kind === "unknown") return { exists: "Yes", canChange: "Unknown", isRegistrant: "Unknown" };
  if (control.kind === "nobody") return { exists: "Yes", canChange: "No, its code is final", isRegistrant: "Nobody controls it" };
  return { exists: "Yes", canChange: "Yes", isRegistrant: control.address === registeredBy ? "Yes" : "No, another address controls it" };
}
