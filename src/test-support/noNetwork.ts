/** Unit tests never use the internet: every host name resolves to one fixed public address. */
import { vi } from "vitest";

vi.mock("node:dns/promises", () => ({ lookup: async () => [{ address: "93.184.216.34", family: 4 }] }));
