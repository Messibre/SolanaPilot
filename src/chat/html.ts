/** Style sheets of the page, inside media/. */
export const STYLES = ["chat.css", "chat/path.css", "chat/composer.css"] as const;

export interface WebviewHtmlOptions {
  cspSource: string;
  styleUris: readonly string[];
  scriptUri: string;
  nonce: string;
}

/** The panel's page. All content after loading is added by media/chat.js as text, never as HTML.
 * chat.js is a module: the browser passes its nonce on to the files it imports, so the policy needs no other source. */
export function buildChatHtml(options: WebviewHtmlOptions): string {
  const { cspSource, styleUris, scriptUri, nonce } = options;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta
    http-equiv="Content-Security-Policy"
    content="default-src 'none'; style-src ${cspSource}; script-src 'nonce-${nonce}'; img-src ${cspSource}; font-src ${cspSource}; base-uri 'none'; form-action 'none';"
  />
  <title>SolanaPilot</title>
  ${styleUris.map((uri) => `<link rel="stylesheet" href="${uri}">`).join("\n  ")}
</head>
<body>
  <h1 class="sr-only">SolanaPilot</h1>
  <main id="feed" class="feed" tabindex="-1">
    <section id="setup" class="setup" aria-labelledby="setup-title" hidden>
      <h2 id="setup-title">Set up in three steps</h2>
      <ol id="setup-steps" class="run"></ol>
    </section>
    <section id="welcome" class="welcome" aria-labelledby="welcome-title" hidden>
      <p id="ready" class="ready" hidden><span class="mark" data-state="done" aria-hidden="true"></span><span id="ready-text"></span></p>
      <h2 id="welcome-title">What do you want to build?</h2>
      <p id="welcome-text"></p>
      <ul id="examples" class="examples"></ul>
      <section id="no-wallet" class="no-wallet" aria-label="Wallet" hidden></section>
      <section id="way" aria-labelledby="way-title">
        <h3 id="way-title">What happens then</h3>
        <ol class="run">
          <li class="step"><span class="mark" data-state="todo" aria-hidden="true"></span><p><strong>Plan and files.</strong> You see every file before it is written.</p></li>
          <li class="step"><span class="mark" data-state="todo" aria-hidden="true"></span><p><strong>Build, tests, review.</strong> On this computer. The first build takes several minutes.</p></li>
          <li class="step"><span class="mark" data-state="todo" aria-hidden="true"></span><p><strong>Deploy.</strong> To devnet, a public test network. You see the cost first. It is test SOL, not real money.</p></li>
        </ol>
      </section>
    </section>
    <div id="log" class="log" role="log" aria-live="off" aria-label="Conversation"></div>
  </main>

  <footer class="composer">
    <p id="status" class="sr-only" role="status"></p>
    <div id="activity" class="activity" data-state="idle">
      <span id="activity-mark" class="mark" aria-hidden="true"></span>
      <span id="activity-text" class="activity-text"></span>
      <span id="activity-time" class="time" aria-hidden="true"></span>
      <button id="show-question" class="link" type="button" hidden>Show question</button>
      <button id="stop" class="secondary" type="button" hidden>Stop</button>
    </div>
    <form id="form">
      <label for="input" class="sr-only">Your message</label>
      <textarea id="input" rows="2" placeholder="Describe a program" aria-describedby="input-hint"></textarea>
      <p id="input-hint" class="input-hint"></p>
      <div class="composer-row">
        <fieldset class="modes">
          <legend class="sr-only">Mode</legend>
          <label><input type="radio" name="mode" value="agent" checked /><span>Build</span></label>
          <label><input type="radio" name="mode" value="ask" /><span>Ask</span></label>
        </fieldset>
        <button id="clear" class="link" type="button" aria-label="Clear the conversation" hidden>Clear</button>
        <button id="send" class="primary" type="submit">Send</button>
      </div>
    </form>
    <details id="ai" class="ai">
      <summary id="ai-summary">AI</summary>
      <div class="ai-fields">
        <label for="provider">Provider</label>
        <select id="provider"></select>
        <label for="model">Model</label>
        <select id="model"></select>
        <div class="ai-actions">
          <button id="ai-key" class="link" type="button">Change key</button>
          <button id="ai-tools" class="link" type="button">Check tools</button>
        </div>
      </div>
    </details>
  </footer>

  <script type="module" nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}
