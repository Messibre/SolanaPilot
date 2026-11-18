import { test, expect } from "./fixtures";
import { APP_URL } from "./support/env";

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

test.describe("sign-in UI (T-086, F-01/F-02/F-22)", () => {
  test("wallet: Sign in -> Phantom -> signed in -> reload keeps it -> Sign out", async ({ page, fakeWallet, db }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Sign in" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: /phantom/i }).click();

    const menuButton = page.getByRole("button", { name: /account menu/i });
    await expect(menuButton).toHaveText(new RegExp(short(fakeWallet.address)));
    await expect(dialog).toBeHidden();

    // Real DB: user + solana identity created by the real Auth.js callback.
    await expect.poll(() => db.identity.count({ where: { provider: "solana", providerAccountId: fakeWallet.address } })).toBe(1);

    await page.reload();
    await expect(page.getByRole("button", { name: /account menu/i })).toBeVisible();

    await page.getByRole("button", { name: /account menu/i }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /account menu/i })).toHaveCount(0);
  });

  test("failed signature shows a visible error and never signs in", async ({ page, fakeWallet, db, logGuard }) => {
    logGuard.allow(/CredentialsSignin|errors\.authjs\.dev#credentialssignin/i);
    await page.goto("/");
    await fakeWallet.corruptNextSignature();
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Sign in" });
    await dialog.getByRole("button", { name: /phantom/i }).click();

    await expect(dialog.getByRole("alert")).toHaveText(/signature could not be verified/i);
    await expect(page.getByRole("button", { name: /account menu/i })).toHaveCount(0);
    expect(await db.user.count()).toBe(0);
  });

  test("cancelled signature shows a clear message", async ({ page, fakeWallet }) => {
    await page.goto("/");
    await fakeWallet.rejectNextSignature();
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Sign in" });
    await dialog.getByRole("button", { name: /phantom/i }).click();
    await expect(dialog.getByRole("alert")).toHaveText(/cancelled/i);
  });

  test("no wallet installed: clear message, wallet buttons disabled", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Sign in" });
    await expect(dialog.getByText(/no solana wallet found/i)).toBeVisible();
    await expect(dialog.getByRole("button", { name: /phantom/i })).toBeDisabled();
    await expect(dialog.getByRole("button", { name: "Continue with GitHub" })).toBeEnabled();
  });

  test("GitHub button goes to the GitHub authorize URL with the expected client_id and redirect_uri", async ({ page }) => {
    let authorizeUrl: URL | null = null;
    await page.route("https://github.com/login/oauth/authorize**", async (route) => {
      authorizeUrl = new URL(route.request().url());
      await route.fulfill({ status: 200, contentType: "text/html", body: "<title>GitHub (stubbed)</title>" });
    });
    await page.goto("/");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("dialog", { name: "Sign in" }).getByRole("button", { name: "Continue with GitHub" }).click();

    await expect.poll(() => authorizeUrl?.toString() ?? "").toContain("github.com/login/oauth/authorize");
    const url = authorizeUrl as unknown as URL;
    expect(url.searchParams.get("client_id")).toBe("e2e-github-client-id");
    expect(url.searchParams.get("redirect_uri")).toBe(`${APP_URL}/api/auth/callback/github`);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  });

  test("keyboard only: open, trap focus, Escape returns focus, then sign in", async ({ page, fakeWallet }) => {
    await page.goto("/");
    const signIn = page.getByRole("button", { name: "Sign in", exact: true });
    for (let i = 0; i < 40 && !(await signIn.evaluate((el) => el === document.activeElement)); i++) {
      await page.keyboard.press("Tab");
    }
    await expect(signIn).toBeFocused();
    await page.keyboard.press("Enter");

    const dialog = page.getByRole("dialog", { name: "Sign in" });
    const github = dialog.getByRole("button", { name: "Continue with GitHub" });
    const close = dialog.getByRole("button", { name: "Close sign-in dialog" });
    await expect(github).toBeFocused(); // initial focus

    // Trap: Shift+Tab from the first focusable wraps to the last enabled one, Tab wraps back.
    await close.focus();
    await page.keyboard.press("Shift+Tab");
    await expect(dialog.getByRole("button", { name: /phantom/i })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(signIn).toBeFocused(); // focus returned to the opener

    await page.keyboard.press("Enter");
    await expect(github).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: /phantom/i })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: /account menu/i })).toHaveText(new RegExp(short(fakeWallet.address)));
  });

  test("My Programs and Activity buttons open the same dialog", async ({ page }) => {
    for (const path of ["/programs", "/activity"]) {
      await page.goto(path);
      await page.getByRole("main").getByRole("button", { name: "Sign in" }).click();
      await expect(page.getByRole("dialog", { name: "Sign in" })).toBeVisible();
      await page.keyboard.press("Escape");
    }
  });
});
