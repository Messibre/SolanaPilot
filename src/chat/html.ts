export interface WebviewHtmlOptions {
  cspSource: string;
  styleUri: string;
  scriptUri: string;
  nonce: string;
}

/** The panel's page. All content after loading is added by media/chat.js as text, never as HTML. */
export function buildChatHtml(options: WebviewHtmlOptions): string {
  const { cspSource, styleUri, scriptUri, nonce } = options;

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
  <link rel="stylesheet" href="${styleUri}">
</head>
<body>
  <h1 class="sr-only">SolanaPilot</h1>
  <main id="feed" class="feed" tabindex="-1">
    <section id="setup" class="setup" aria-labelledby="setup-title" hidden>
      <h2 id="setup-title">Set up in three steps</h2>
      <ol id="setup-steps" class="setup-steps"></ol>
    </section>
    <section id="welcome" class="welcome" aria-labelledby="welcome-title">
      <h2 id="welcome-title">What do you want to build?</h2>
      <p>Describe your idea. SolanaPilot plans it, writes the code, builds and tests it, and puts it on devnet. You approve each step.</p>
      <ul id="examples" class="examples"></ul>
    </section>
    <div id="log" class="log" role="log" aria-label="Conversation"></div>
  </main>

  <footer class="composer">
    <p id="status" class="status" role="status"></p>
    <form id="form">
      <label for="input" class="sr-only">Your message</label>
      <textarea id="input" rows="2" placeholder="Describe a program"></textarea>
      <div class="composer-row">
        <fieldset class="modes">
          <legend class="sr-only">Mode</legend>
          <label><input type="radio" name="mode" value="agent" checked /><span>Build</span></label>
          <label><input type="radio" name="mode" value="ask" /><span>Ask</span></label>
        </fieldset>
        <button id="clear" class="quiet" type="button">Clear</button>
        <button id="stop" class="secondary" type="button" hidden>Stop</button>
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
        <button id="ai-key" class="secondary" type="button">Change key</button>
        <button id="ai-tools" class="secondary" type="button">Check tools</button>
      </div>
    </details>
  </footer>

  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}
