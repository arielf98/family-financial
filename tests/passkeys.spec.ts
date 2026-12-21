import { test, expect, type Page } from "@playwright/test";
import { runtime } from "./runtime";
async function authenticator(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send(
    "WebAuthn.addVirtualAuthenticator",
    {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    },
  );
  return { cdp, authenticatorId };
}
test("local passkey enrollment, replay, logout and discoverable login", async ({
  page,
}) => {
  const { mf, code, db } = await runtime(18787);
  try {
    const { cdp, authenticatorId } = await authenticator(page);
    await page.goto("/");
    await page.getByRole("button", { name: "Gunakan undangan" }).click();
    await page.getByLabel("Kode undangan").fill(code);
    const verify = page.waitForResponse(
      (r) =>
        r.url().endsWith("/auth/verify") && r.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Daftarkan passkey" }).click();
    const answer = await verify;
    expect(answer.status()).toBe(200);
    const token = (await answer.json()).data.token;
    const headers = {
      Origin: "http://localhost:5173",
      Authorization: "Bearer " + token,
    };
    const replay = await page.request.post(answer.url(), {
      headers,
      data: answer.request().postDataJSON(),
    });
    expect(replay.status()).toBe(401);
    await expect(page.getByText("Keluarga Nusa").first()).toBeVisible();
    expect(
      await db.prepare("SELECT count(*) n FROM categories").first("n"),
    ).toBeGreaterThan(45);
    await page
      .getByRole("button", { name: "Keluar", exact: true })
      .first()
      .click();
    await expect(
      page.getByRole("button", { name: "Masuk dengan passkey" }),
    ).toBeVisible();
    expect(
      (
        await page.request.get(new URL("session", answer.url()).href, {
          headers,
        })
      ).status(),
    ).toBe(401);
    await cdp.send("WebAuthn.setUserVerified", {
      authenticatorId,
      isUserVerified: false,
    });
    await page.getByRole("button", { name: "Masuk dengan passkey" }).click();
    await expect(page.getByRole("alert")).toBeVisible({ timeout: 8000 });
    await cdp.send("WebAuthn.setUserVerified", {
      authenticatorId,
      isUserVerified: true,
    });
    // Expire a real signed login ceremony before the verifier receives it.
    await page.route("**/auth/verify", async (route) => {
      if (route.request().method() === "POST")
        await db
          .prepare(
            "UPDATE challenges SET expires=unixepoch()-1 WHERE purpose='login'",
          )
          .run();
      await route.continue();
    });
    const expired = page.waitForResponse(
      (r) =>
        r.url().endsWith("/auth/verify") && r.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Masuk dengan passkey" }).click();
    expect((await expired).status()).toBe(401);
    await page.unroute("**/auth/verify");
    await expect(page.getByRole("alert")).toBeVisible();
    await page.getByRole("button", { name: "Masuk dengan passkey" }).click();
    await expect(page.getByText("Keluarga Nusa").first()).toBeVisible();
  } finally {
    await mf.dispose();
  }
});
test("responsive family, real wallet, category, invitation and removal", async ({
  page,
  browser,
}) => {
  const { mf, code } = await runtime(18787);
  try {
    await authenticator(page);
    const btn = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const save = async () => {
      await btn("Simpan").click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    };
    const capture = async (filename: string) => {
      if (process.env.MSF_SHOTS)
        await page.screenshot({
          path: process.env.MSF_SHOTS + "/" + filename + ".png",
        });
    };
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    await capture("login");
    await btn("Gunakan undangan").click();
    await page.getByLabel("Kode undangan").fill(code);
    await btn("Daftarkan passkey").click();
    await btn("Tambah dompet").click();
    await page.getByLabel("Nama").fill("Rekening utama");
    await page.getByLabel("Saldo awal").fill("1250000");
    await save();
    await expect(page.getByText("Rekening utama")).toBeVisible();
    await expect(page.getByText(/1\.250\.000/)).toHaveCount(2);
    await btn("Tampilkan atau sembunyikan saldo").click();
    await expect(page.getByText(/1\.250\.000/)).toHaveCount(0);
    await btn("Tampilkan atau sembunyikan saldo").click();
    await btn("Ubah Rekening utama").click();
    await page.getByLabel("Nama").fill("Rekening bersama");
    await save();
    await expect(page.getByText("Rekening bersama")).toBeVisible();
    await capture("wallet");
    for (const width of [320, 375, 390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 850 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole("link", { name: "Kategori" }).click();
    await btn("Tambah kategori").click();
    await page.getByLabel("Nama").fill("Kopi");
    await page.getByLabel("Induk").selectOption({ label: "Makanan" });
    await save();
    await expect(page.getByText("Kopi", { exact: true })).toBeVisible();
    await btn("Ubah Kopi").click();
    await page.getByLabel("Nama").fill("Kedai kopi");
    await save();
    await btn("Gabung Kedai kopi").click();
    await page.getByLabel("Kategori tujuan").selectOption({ label: "Camilan" });
    await page.getByRole("checkbox").check();
    await btn("Konfirmasi").click();
    await expect(page.getByText("Kedai kopi", { exact: true })).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, 0));
    await capture("mobile");
    await page.getByRole("link", { name: "Keluarga" }).click();
    await btn("Undang anggota").click();
    await page.getByLabel("Nama").fill("Bima");
    await btn("Buat undangan").click();
    const invite = await page.getByLabel("Kode undangan").inputValue();
    await btn("Selesai").click();
    const second = await browser.newPage();
    await authenticator(second);
    await second.goto("http://localhost:5173/");
    await second.getByRole("button", { name: "Gunakan undangan" }).click();
    await second.getByLabel("Kode undangan").fill(invite);
    await second.getByRole("button", { name: "Daftarkan passkey" }).click();
    await expect(second.getByText("Rekening bersama")).toBeVisible();
    await expect(
      second.getByRole("button", { name: "Tambah dompet" }),
    ).toHaveCount(0);
    await page.bringToFront();
    await page.getByRole("link", { name: "Dompet" }).click();
    await page.getByRole("link", { name: "Keluarga" }).click();
    await btn("Cabut akses").click();
    await btn("Konfirmasi").click();
    await expect(page.getByText("Bima")).toHaveCount(0);
    await second.bringToFront();
    await second.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await expect(
      second.getByRole("button", { name: "Masuk dengan passkey" }),
    ).toBeVisible();
    await second.close();
    await btn("English").click();
    await expect(page.getByRole("heading", { name: "Family" })).toBeVisible();
  } finally {
    await mf.dispose();
  }
});
test("second authenticator can recover a session, invitations are single-use and secrets stay out of storage", async ({
  page,
}) => {
  const { mf, code, db } = await runtime(18787);
  try {
    const first = await authenticator(page);
    await page.setViewportSize({ width: 320, height: 740 });
    const response = await page.goto("/");
    expect(response?.headers()["content-security-policy"]).toContain(
      "frame-ancestors 'none'",
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await button("Gunakan undangan").click();
    await page.getByLabel("Kode undangan").fill(code);
    await button("Daftarkan passkey").click();
    await page.getByRole("link", { name: "Keluarga" }).click();
    await expect(button("Tambah passkey")).toBeVisible();
    const options = await page.request.post(
      "http://127.0.0.1:18787/api/v1/auth/options",
      {
        headers: { Origin: "http://localhost:5173" },
        data: { purpose: "register", code },
      },
    );
    expect(options.status()).toBe(401);
    const storage = await page.evaluate(() => [
      Object.keys(localStorage).sort(),
      Object.keys(sessionStorage),
      document.cookie,
    ]);
    expect(storage).toEqual([["lang", "theme"], [], ""]);
    await first.cdp.send("WebAuthn.removeVirtualAuthenticator", {
      authenticatorId: first.authenticatorId,
    });
    await authenticator(page);
    await button("Tambah passkey").click();
    await expect(page.getByText("Passkey tersimpan")).toBeVisible();
    expect(await db.prepare("SELECT count(*) n FROM passkeys").first("n")).toBe(
      2,
    );
    await page.reload();
    await button("Masuk dengan passkey").click();
    await expect(button("Keluar dari semua perangkat")).toBeVisible();
    expect(await db.prepare("SELECT count(*) n FROM sessions").first("n")).toBe(
      2,
    );
    await button("Keluar dari semua perangkat").click();
    await expect(button("Masuk dengan passkey")).toBeVisible();
    expect(await db.prepare("SELECT count(*) n FROM sessions").first("n")).toBe(
      0,
    );
  } finally {
    await mf.dispose();
  }
});
