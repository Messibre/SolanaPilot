# Design

The rules for the panel in VS Code and for the web explorer. Colors and sizes come from `Agent.md` §14.

## Who it is for

Students and hackathon builders. They are often new to Solana, tired and short on time. On every screen they must see:
what is happening, what it will change, what it costs, and what to do next.

## The main idea: a path that ends in an address

SolanaPilot takes one idea to a real address on a public network. Both products show that path, and nothing else is decoration.

**The path** is a thin vertical line with one mark per step. The same marks mean the same thing everywhere:

| Mark | Meaning |
|---|---|
| Empty ring | Not started |
| Ring with a moving part | Running. Without motion: a ring with a gap |
| Ring with a purple dot | Waiting for you |
| Filled circle | Done |
| Filled square | Failed, or a serious finding |
| Short line | Skipped |

The shape says it, the color repeats it, and the text beside it says it in words. Steps that have not started are not shown as if they were done.
A step shows what it made (the files, the error, the test names, the address), not only its name.

**The address plate** is how a full address looks. It is set in the mono font in groups of four, so two addresses can be compared by eye:

```
HsgU 4dZE KDmW bSuf hdA6 zJrd z6RJ DaSz rN5V QToC DpXa
```

The gaps are spacing only. Copying, searching and screen readers get the plain address. Lists use the short form `HsgU…DpXa` with the full address in
its accessible name.

**Facts and claims look different.** What the network proves is stated. What a person typed (name, description, version, numbers) is
shown as theirs, with "Registered by" next to it. Self-reported numbers are never added up.

## Color

60 % page, 30 % surfaces and text, 10 % accent. **Purple means "you can act here"**: main buttons, links, focus, the step that waits for you. It is not used for
titles, icons that do nothing, or backgrounds. One main button per view.

| Token | Dark | Light | Use |
|---|---|---|---|
| `--bg` | `#121214` | `#F4F4F6` | Page |
| `--surface` | `#1A1A1E` | `#FFFFFF` | Things that lie on the page |
| `--surface-2` | `#222228` | `#EBEBEF` | Hover, quiet areas |
| `--border` | `#2E2E35` | `#D9D9E0` | Lines between things |
| `--control-border` | `#74747F` | `#81818C` | Edge of inputs and outlined buttons, at least 3:1 |
| `--text` | `#ECECEF` | `#17171A` | Text |
| `--text-muted` | `#9A9AA5` | `#5E5E69` | Less important text |
| `--accent` | `#9945FF` | `#7A22E0` | Main button, focus |
| `--accent-text` | `#B794FF` | `#7A22E0` | Links |
| `--accent-fg` | `#FFFFFF` | `#FFFFFF` | Text on the main button |
| `--success` | `#14F195` | `#0E9F65` | Marks only, never text |
| `--danger` | `#F05D6C` | `#C8303F` | Errors |

They are in `web-explorer/styles/tokens.css`. Components use tokens, never color values. Tests compute the contrast of every pair:
4.5:1 for text, 3:1 for marks, inputs and focus (`web-explorer/lib/contrast.test.ts`, `src/chat/contrast.test.ts`).

**The panel** takes every color from the VS Code theme (`--vscode-*`). In high contrast it uses the theme's borders and no fills. Only the accent is ours, and only
when the theme does not set button colors that would clash with it.

## Type and space

- **Inter** for text, **JetBrains Mono** only for things a computer reads: addresses, file names, code, commands. The panel uses the fonts of VS Code.
- Sizes: 12, 14, 16, 20, 28, 40. Text people read is at least 14. 12 is for times and small notes. Two weights: 400 and 600.
- No small uppercase labels. A label is a normal word in normal case.
- Space in steps of 4: 4, 8, 12, 16, 24, 32, 48, 64, 96. Sections on the website are at least 64 apart on a computer, 48 on a phone. Width at most 1120, text lines at most 70 characters.
- One corner radius, 8. Lines of 1 px instead of shadows. When in doubt, add space, not a box. Boxes are for things that ask you something.
- **Font files and licenses**: both are SIL Open Font License 1.1 (`public/fonts/Inter-OFL.txt`, `public/fonts/JetBrainsMono-OFL.txt`). Source: the `@fontsource-variable/inter@5.3.0` and `@fontsource-variable/jetbrains-mono@5.3.0` npm packages (files copied, packages not installed). Committed so builds need no network (no Google Fonts fetch).

## Do and do not

| Do | Do NOT |
|---|---|
| Use clean 1px borders to separate surfaces | Do NOT use blurred glassmorphism (`backdrop-blur`) panels |
| Use Lucide icons consistently at 16px (`size-4`) | Do NOT use emojis as UI icons or random sparkle icons |
| Display data in dense, readable tables with copyable mono addresses | Do NOT present endless identical rounded cards in a 3-column grid |
| Provide honest empty, loading, and error states | Do NOT display fake metric cards or decorative progress bars |
| Use clear, concise copy written for people who are new to Solana | Do NOT use hype copy ("revolutionize", "supercharge", "seamless Web3") |
| Restrict Solana purple/green to small interactive accents and status dots | Do NOT use purple-to-green gradient backgrounds or gradient text |
| Respect `prefers-reduced-motion` | Do NOT use continuous floating or spinning decorative animations |

## Layout

- **From 300 px** in the panel and **320 px** on the web, nothing scrolls sideways and no label is cut off. Long paths break after a `/`, addresses between groups.
- A table on a wide screen becomes a list on a phone. The same facts, the most useful first.
- Touch targets are at least 44 px on phones, 24 px with a mouse.
- The logo at small sizes is the simple mark: ring and needle, one color, no text inside.

## Motion

Motion only shows that something runs or where a new thing appeared. At most 200 ms. With `prefers-reduced-motion` nothing moves, and the text says that it runs.

## Words

- Simple English, short sentences, no jargon without a reason. "Write 7 files", not "Execute WRITE stage".
- A button says what it does: "Deploy to devnet", not "Confirm".
- An error says what happened, whether something was changed, and what to do next, with a button for it.
- Money is always said: which wallet, how much, that devnet SOL is not real money.
- An empty page says why it is empty and what fills it. When the network does not answer, the page shows the last good data with its time, or says so. Never examples that look real.

## Accessibility

WCAG 2.2 AA. Everything works with the keyboard, in the order it is read. Focus is always visible (2 px accent) and never covered. New steps and questions are announced once, not every line of
output. A dialog or a question takes the focus only when it needs an answer, and gives it back. State is never shown by color alone.
Every control has these states where they apply: normal, hover, focus, pressed, disabled, loading, error.
