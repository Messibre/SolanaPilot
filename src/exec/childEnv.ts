/**
 * Environment for child processes. AI-written code runs in them (build scripts, tests), so they get
 * only the variables the tools need, never API keys or tokens the user has exported in their shell.
 * Boundary constraint: Zero vscode imports allowed.
 */

const PASSED_THROUGH = new Set([
  "PATH", "PATHEXT", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "TERM", "TZ",
  "TMPDIR", "TEMP", "TMP",
  // Windows needs these to start programs at all.
  "SYSTEMROOT", "WINDIR", "COMSPEC", "SYSTEMDRIVE", "USERPROFILE", "HOMEDRIVE", "HOMEPATH",
  "APPDATA", "LOCALAPPDATA", "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMDATA",
  "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE",
  // Toolchain locations and company proxies.
  "CARGO_HOME", "RUSTUP_HOME", "XDG_CACHE_HOME", "XDG_DATA_HOME",
  "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "ALL_PROXY", "SSL_CERT_FILE", "SSL_CERT_DIR",
  "NODE_EXTRA_CA_CERTS", "CARGO_HTTP_CAINFO",
]);

export function buildChildEnv(
  parent: Record<string, string | undefined>,
  extra: Record<string, string> = {}
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(parent)) {
    if (value !== undefined && PASSED_THROUGH.has(name.toUpperCase())) {
      env[name] = value;
    }
  }
  return { ...env, ...extra };
}
