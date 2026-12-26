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
    expect(
      await db.prepare("SELECT revision FROM workspaces").first("revision"),
    ).toBe(1);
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
    await page.route("**/auth/logout", (route) => route.abort());
    let warned = false;
    page.once("dialog", async (dialog) => {
      warned = dialog.message().includes("15 menit");
      await dialog.accept();
    });
    await page
      .getByRole("button", { name: "Keluar", exact: true })
      .first()
      .click();
    await expect(
      page.getByRole("button", { name: "Masuk dengan passkey" }),
    ).toBeVisible();
    expect(warned).toBe(true);
    await expect(page.getByText("Keluarga Nusa")).toHaveCount(0);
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
    await page.getByRole("link", { name: "Dompet" }).click();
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
    await second.getByRole("link", { name: "Dompet" }).click();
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

test("whole rupiah entry, transfer, refund, correction, privacy and history", async ({
  page,
}) => {
  const { mf, code, db } = await runtime(18787);
  try {
    await authenticator(page);
    const btn = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const go = (name: string) =>
      page.getByRole("link", { name, exact: true }).click();
    const capture = async (name: string) => {
      if (process.env.MSF_SHOTS)
        await page.screenshot({
          path: process.env.MSF_SHOTS + "/" + name + ".png",
        });
    };
    const dialog = page.getByRole("dialog");
    const field = (name: string) => dialog.getByLabel(name);
    const checkWidth = async (width: number) => {
      await page.setViewportSize({ width, height: 850 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    };
    const save = async () => {
      await btn("Simpan transaksi").click();
      await expect(dialog).toHaveCount(0);
    };
    const balance = async (pattern: RegExp) =>
      expect(page.locator(".balance strong")).toHaveText(pattern);
    const record = (name: string) =>
      page.locator(".record").filter({ hasText: name }).first();
    await checkWidth(1440);
    await page.goto("/");
    await btn("Gunakan undangan").click();
    await page.getByLabel("Kode undangan").fill(code);
    await btn("Daftarkan passkey").click();
    await go("Dompet");
    for (const [name, sum] of [
      ["Bank", "1000000"],
      ["Tunai", "200000"],
    ] as const) {
      await btn("Tambah dompet").click();
      await field("Nama").fill(name);
      await field("Saldo awal").fill(sum);
      await btn("Simpan").click();
      await expect(dialog).toHaveCount(0);
    }
    await go("Beranda");
    await balance(/1\.200\.000/);
    const start = Date.now();
    await btn("Catat transaksi").click();
    await field("Jumlah (Rp)").pressSequentially("100000");
    await expect(field("Jumlah (Rp)")).toHaveValue("100000");
    await field("Kategori").first().selectOption({ label: "Makanan" });
    await field("Keterangan").fill("Belanja pasar");
    await save();
    await balance(/1\.100\.000/);
    console.log(
      "Automated desktop expense including refresh (ms)",
      Date.now() - start,
    );
    await record("Belanja pasar").click();
    await btn("Duplikat").click();
    await btn("Simpan transaksi").click();
    await expect(dialog.getByRole("alert")).toContainText("serupa");
    await btn("Tutup").click();
    await record("Belanja pasar").click();
    await btn("Ubah transaksi").click();
    await field("Jumlah (Rp)").fill("90000");
    await save();
    await balance(/1\.110\.000/);
    await record("Belanja pasar").click();
    await expect(dialog.getByText(/100\.000/)).toBeVisible();
    await btn("Catat refund").click();
    await field("Jumlah (Rp)").fill("10000");
    await field("Keterangan").fill("Retur buah");
    await save();
    await balance(/1\.120\.000/);
    await checkWidth(375);
    const mobileStart = Date.now();
    await btn("Catat transaksi").click();
    await btn("Transfer").click();
    await field("Jumlah (Rp)").fill("300000");
    await field("Ke dompet").selectOption({ label: "Tunai" });
    await field("Biaya (Rp)").fill("2500");
    await field("Keterangan").fill("Ambil tunai");
    await save();
    await balance(/1\.117\.500/);
    console.log(
      "Automated mobile transfer including refresh (ms)",
      Date.now() - mobileStart,
    );
    await expect(page.locator(".metrics")).toContainText("82.500");
    await expect(
      page.locator(".spending").filter({ hasText: "Makanan" }),
    ).toContainText("80.000");
    await btn("Tampilkan atau sembunyikan saldo").click();
    await expect(page.locator(".overview")).not.toContainText(
      /1\.117\.500|82\.500|300\.000|90\.000|10\.000/,
    );
    await record("Belanja pasar").click();
    await expect(dialog).not.toContainText(/90\.000|100\.000/);
    await expect(btn("Ubah transaksi")).toHaveCount(0);
    await btn("Tutup").click();
    await btn("Tampilkan atau sembunyikan saldo").click();
    for (const width of [320, 375, 390, 768, 1024, 1440])
      await checkWidth(width);
    await page.waitForTimeout(3300);
    await capture("overview");
    await page.locator(".spending").filter({ hasText: "Makanan" }).click();
    await expect(page.locator(".records tbody tr")).toHaveCount(2);
    await page.getByLabel("Pencarian").fill("Retur buah");
    await btn("Terapkan").click();
    await expect(page.locator(".records tbody tr")).toHaveCount(1);
    expect(page.url()).not.toContain("Retur");
    await page.locator(".link-record").click();
    await btn("Batalkan transaksi").click();
    await btn("Konfirmasi pembatalan").click();
    await expect(
      page.getByText("Tidak ada transaksi yang sesuai."),
    ).toBeVisible();
    await go("Beranda");
    await balance(/1\.107\.500/);
    await checkWidth(375);
    await page.waitForTimeout(3300);
    await capture("phone");
    await btn("Catat transaksi").click();
    await field("Jumlah (Rp)").fill("100.50");
    await btn("Simpan transaksi").click();
    expect(
      await field("Jumlah (Rp)").evaluate(
        (e) => (e as HTMLInputElement).validity.valid,
      ),
    ).toBe(false);
    await field("Jumlah (Rp)").fill("27500");
    await expect(btn("Makanan")).toBeVisible();
    await btn("Makanan").click();
    await capture("quick");
    await btn("Tutup").click();
    await go("Aktivitas");
    await btn("Atur ulang").click();
    await expect(record("Belanja pasar")).toBeVisible();
    await btn("English").click();
    await expect(page.getByRole("heading", { name: "Activity" })).toBeVisible();
    for (const width of [320, 375, 768, 1440]) await checkWidth(width);
    expect(
      await db
        .prepare("SELECT count(*) n FROM transactions WHERE status='posted'")
        .first("n"),
    ).toBe(5);
  } finally {
    await mf.dispose();
  }
});

test("a lost response retries once, stale forms recover, and repeated quick entry reconciles", async ({
  page,
}) => {
  const { mf, db, code } = await runtime(18787);
  try {
    await authenticator(page);
    const btn = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const field = (name: string) => page.getByRole("dialog").getByLabel(name);
    const number = field("Jumlah (Rp)");
    const balance = page.locator(".balance strong");
    await page.goto("/");
    await btn("Gunakan undangan").click();
    await page.getByLabel("Kode undangan").fill(code);
    await btn("Daftarkan passkey").click();
    await btn("Kelola dompet").click();
    await btn("Tambah dompet").click();
    await field("Nama").fill("Bank");
    await field("Saldo awal").fill("1000000");
    await btn("Simpan").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("link", { name: "Beranda" }).click();
    await btn("Catat transaksi").click();
    await number.fill("10000");
    await field("Kategori").first().selectOption({ label: "Makanan" });
    await field("Keterangan").fill("Snack");
    const post = page.waitForRequest(
      (r) => r.url().endsWith("/transactions") && r.method() === "POST",
    );
    let lose = true;
    await page.route("**/transactions", async (route) => {
      if (lose && route.request().method() === "POST") {
        lose = false;
        const result = await route.fetch();
        expect(result.status()).toBe(201);
        await route.abort();
      } else await route.continue();
    });
    await btn("Simpan transaksi").click();
    await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
    await btn("Simpan transaksi").click();
    await expect(balance).toHaveText(/990\.000/);
    expect(
      await db
        .prepare("SELECT count(*) n FROM transactions WHERE kind='expense'")
        .first("n"),
    ).toBe(1);
    await page.locator(".record").filter({ hasText: "Snack" }).click();
    await btn("Ubah transaksi").click();
    const req = await post;
    const id = await db
      .prepare("SELECT id FROM transactions WHERE kind='expense'")
      .first<string>("id");
    const corrected = await page.request.patch(req.url() + "/" + id, {
      headers: {
        Origin: "http://localhost:5173",
        Authorization: req.headers().authorization!,
        "Idempotency-Key": crypto.randomUUID(),
      },
      data: { ...req.postDataJSON(), version: 1, amount: "12000" },
    });
    expect(corrected.status()).toBe(200);
    await number.fill("15000");
    await btn("Simpan transaksi").click();
    await btn("Periksa versi terbaru").click();
    await expect(btn("Ubah transaksi")).toHaveCount(0);
    await expect(page.getByRole("dialog").getByText(/12\.000/)).toBeVisible();
    await btn("Tutup").click();
    await expect(balance).toHaveText(/988\.000/);
    let expected = 988000;
    for (const width of [1440, 375]) {
      await page.setViewportSize({ width, height: 820 });
      const timings: number[] = [];
      for (let i = 1; i <= 5; i++) {
        const value = width + i,
          start = Date.now();
        await btn("Catat transaksi").click();
        await number.pressSequentially(String(value));
        await btn("Makanan").click();
        await btn("Simpan transaksi").click();
        expected -= value;
        await expect(balance).toContainText(expected.toLocaleString("id-ID"));
        timings.push(Date.now() - start);
      }
      console.log(
        "Automated expense median including refresh (px, ms)",
        width,
        timings.sort((a, b) => a - b)[2],
      );
    }
    await btn("Catat transaksi").click();
    await btn("Pemasukan").click();
    await number.fill("15000");
    await field("Kategori").first().selectOption({ index: 1 });
    await btn("Simpan & lanjut").click();
    await expect(number).toHaveValue("");
    await expect(balance).toContainText(
      (expected + 15000).toLocaleString("id-ID"),
    );
    await number.fill("2000000");
    await btn("Makanan").click();
    await btn("Simpan transaksi").click();
    await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
      "negatif",
    );
    await page
      .getByRole("textbox", { name: "Catatan", exact: true })
      .fill("Check cash");
    await page.getByRole("dialog").getByRole("checkbox").check();
    await btn("Simpan transaksi").click();
    await expect(balance).toContainText(
      (2000000 - expected - 15000).toLocaleString("id-ID"),
    );
    await expect(balance).toHaveText(/^-/);
  } finally {
    await mf.dispose();
  }
});

import { jakartaDate } from "../packages/shared/src";
import { readFile } from "node:fs/promises";
test("CSV review, browser parsing, scoped export, analytics drill-down and reversal", async ({
  page,
}) => {
  const { mf, code, db } = await runtime(18787);
  try {
    await authenticator(page);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const go = (name: string) =>
      page.getByRole("link", { name, exact: true }).click();
    const fit = async (width: number) => {
      await page.setViewportSize({ width, height: 860 });
      await expect
        .poll(() =>
          page.evaluate(() =>
            Math.max(
              ...[
                document.documentElement,
                ...Array.from(document.querySelectorAll(".content,.panel")),
              ].map((el) => el.scrollWidth - el.clientWidth),
            ),
          ),
        )
        .toBeLessThanOrEqual(1);
    };
    const today = jakartaDate(new Date());
    await page.goto("/");
    await button("Gunakan undangan").click();
    await page.getByLabel("Kode undangan").fill(code);
    await button("Daftarkan passkey").click();
    await button("Kelola dompet").click();
    await button("Tambah dompet").click();
    await page.getByRole("dialog").getByLabel("Nama").fill("Bank");
    await page.getByLabel("Saldo awal").fill("150000");
    await button("Simpan").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await go("Impor");
    await expect(button("Unduh contoh CSV")).toBeVisible();
    await fit(375);
    await page.locator("input[type=file]").setInputFiles({
      name: "example.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        [
          "Date;Amount;Category;Description;Reference",
          today + ";-25.000;Makanan;=1+2;Ref-1",
          today + ";75.000;Gaji;Monthly;Ref-2",
          today + ";-25.000;Makanan;=1+2;Ref-1",
          "2023-02-29;-bad;Makanan;Repair;Ref-3",
        ].join("\r\n"),
      ),
    });
    await button("Simpan pemetaan").click();
    await button("Gunakan templat").click();
    await button("Tinjau baris").click();
    await expect(button("Periksa duplikat")).toBeDisabled();
    await fit(320);
    await page.getByLabel("Lewati #4").check();
    await button("Periksa duplikat").click();
    await expect(page.getByText("Referensi sudah ada")).toBeVisible();
    await expect(page.locator(".review-item input:checked")).toHaveCount(2);
    await fit(375);
    expect(
      await db
        .prepare("SELECT count(*) n FROM transactions WHERE source='csv'")
        .first("n"),
    ).toBe(0);
    await go("Beranda");
    await go("Impor");
    await button("Lanjutkan").click();
    await button("Impor baris terpilih").click();
    await expect(page.getByText(/Impor berhasil/)).toBeVisible();
    await go("Beranda");
    await expect(page.locator(".balance strong")).toHaveText(/200\.000/);
    await go("Analitik");
    await expect(page.locator(".slice").first()).toContainText("25.000");
    await expect(
      page.locator(".plot svg.recharts-surface").first(),
    ).toBeVisible();
    await fit(320);
    await fit(390);
    await fit(1440);
    await page.getByLabel("Kelompok").selectOption("merchant");
    await expect(page.locator(".slice").first()).toContainText(
      "Belum ditandai",
    );
    await page.getByLabel("Kelompok").selectOption("category");
    await expect(page.locator(".slice").first()).toContainText("Makanan");
    await button("Tampilkan atau sembunyikan saldo").click();
    await expect(page.locator(".analytics")).not.toContainText("25.000");
    await expect(page.locator(".plot")).toHaveCount(0);
    await button("Tampilkan atau sembunyikan saldo").click();
    await page.locator(".slice").first().click();
    await expect(page.locator(".records tbody tr")).toHaveCount(1);
    await expect(page.locator(".records")).toContainText("=1+2");
    const pending = page.waitForEvent("download");
    await button("Ekspor CSV").click();
    const file = await pending;
    const text = await readFile(await file.path(), "utf8");
    expect(text).toContain('"\'=1+2"');
    expect(text).not.toContain("Monthly");
    await file.delete();
    await go("Impor");
    await button("Batalkan impor").click();
    await button("Konfirmasi pembatalan impor").click();
    await expect(page.locator(".csv").getByRole("status")).toContainText(
      "Impor dibatalkan",
    );
    await go("Beranda");
    await expect(page.locator(".balance strong")).toHaveText(/150\.000/);
  } finally {
    await mf.dispose();
  }
});
test("monthly budget, savings, reconciliation, closing and read-only history", async ({
  page,
}) => {
  const { mf, code, db } = await runtime(18787);
  try {
    page.setDefaultTimeout(6000);
    await authenticator(page);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const go = (name: string) =>
      page.getByRole("link", { name, exact: true }).click();
    const fit = async (width: number) => {
      await page.setViewportSize({ width, height: 860 });
      await expect
        .poll(() =>
          page.evaluate(() =>
            Math.max(
              ...[
                document.documentElement,
                ...Array.from(
                  document.querySelectorAll(
                    ".content,.panel,.planning,.panels > section",
                  ),
                ),
              ].map((el) => el.scrollWidth - el.clientWidth),
            ),
          ),
        )
        .toBeLessThanOrEqual(1);
    };
    await page.goto("/");
    await button("Gunakan undangan").click();
    await page.getByLabel("Kode undangan").fill(code);
    await button("Daftarkan passkey").click();
    await button("Kelola dompet").click();
    await button("Tambah dompet").click();
    await page.getByRole("dialog").getByLabel("Nama").fill("Bank");
    await page.getByLabel("Saldo awal").fill("150000");
    await button("Simpan").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // Backdate the synthetic fixture only, before the first review.
    const day = jakartaDate(new Date());
    const last = new Date(day.slice(0, 7) + "-01T00:00:00Z");
    last.setUTCDate(0);
    const past = last.toISOString().slice(0, 10);
    await db.batch([
      db.prepare("UPDATE wallets SET opened=?").bind(past),
      db
        .prepare("UPDATE transactions SET day=? WHERE kind='opening'")
        .bind(past),
    ]);
    await go("Rencana");
    await page.getByLabel("Batas bulanan (Rp)").fill("200000");
    await page.getByLabel("Tambah kategori").selectOption({ label: "Makanan" });
    await page.getByLabel("Makanan (Rp)").fill("120000");
    await button("Simpan anggaran").click();
    await expect(page.locator(".meter").first()).toContainText("200.000");
    await fit(320);
    await go("Tabungan");
    await page.getByLabel("Nama target").fill("Sekolah");
    await page.getByLabel("Target total (Rp)").fill("500000");
    await page.getByLabel("Tanggal target").fill(day);
    await button("Buat target").click();
    await page.getByText("Catat alokasi", { exact: true }).click();
    await page.getByLabel("Nominal (Rp)").fill("25000");
    await button("Simpan alokasi").click();
    await expect(page.locator(".meter")).toContainText("5,00%");
    await page.getByText("Riwayat semua bulan").click();
    await expect(page.locator("details[open]")).toContainText("25.000");
    await fit(390);
    await button("Tampilkan atau sembunyikan saldo").click();
    await expect(page.locator(".planning")).not.toContainText(
      /Sekolah|25\.000/,
    );
    await button("Tampilkan atau sembunyikan saldo").click();
    await go("Tinjauan");
    await button("Bulan sebelumnya").click();
    await expect(page.getByLabel("Bulan", { exact: true })).toHaveValue(
      past.slice(0, 7),
    );
    await page.getByLabel("Catatan bulanan").fill("Saldo diperiksa");
    await button("Tambah catatan").click();
    await expect(page.getByText("Saldo diperiksa")).toBeVisible();
    const lock = button("Kunci bulan");
    for (const value of ["149999", "150000"]) {
      await page.getByLabel("Saldo aktual").fill(value);
      await button("Cocokkan saldo").click();
      if (value === "149999") {
        await expect(page.getByText(/Aktual .*Selisih/)).toBeVisible();
        await expect(lock).toBeDisabled();
      } else await expect(lock).toBeEnabled();
    }
    await fit(320);
    await fit(1440);
    for (const box of await page
      .locator(".planning input[type=checkbox]")
      .all())
      await box.check();
    await lock.click();
    await expect(page.getByText(/Ditutup oleh/)).toBeVisible();
    await expect(page.getByLabel("Catatan bulanan")).toHaveCount(0);
    await page.getByLabel("Alasan membuka kembali").fill("Periksa koreksi");
    await page.getByLabel(/Izinkan perubahan/).check();
    await button("Buka kembali").click();
    await expect(page.getByLabel("Catatan bulanan")).toBeVisible();
    await page.locator('a[href*="version="]').first().click();
    await expect(page.getByText(/Kembali ke tinjauan terbaru/)).toBeVisible();
    await expect(page.getByText("Saldo diperiksa")).toBeVisible();
    await expect(page.locator(".planning form")).toHaveCount(0);
    await button("English").click();
    await expect(page.getByText("Closing history")).toHaveCount(0);
    await expect(page.getByText("Wallet reconciliation")).toBeVisible();
    await fit(375);
    await go("Overview");
    await expect(page.locator(".overview .meter")).toContainText("200.000");
    await expect(page.locator(".balance strong")).toContainText("150.000");
    await expect(
      page.locator(".plot svg.recharts-surface").first(),
    ).toBeVisible();
  } finally {
    await mf.dispose();
  }
});

test("agent key, three structured expenses, human approval, duplicate rejection and revocation", async ({
  page,
}) => {
  const { mf, db, code } = await runtime(18787);
  try {
    await authenticator(page);
    page.setDefaultTimeout(8000);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const go = (name: string) =>
      page.getByRole("link", { name, exact: true }).click();
    const fit = async (width: number) => {
      await page.setViewportSize({ width, height: 850 });
      await expect
        .poll(() =>
          page.evaluate(() =>
            Math.max(
              ...[
                document.documentElement,
                ...Array.from(
                  document.querySelectorAll(
                    ".content,.panel,.agents,.agents-layout",
                  ),
                ),
              ].map((el) => el.scrollWidth - el.clientWidth),
            ),
          ),
        )
        .toBeLessThanOrEqual(1);
    };
    await page.goto("/");
    await button("Gunakan undangan").click();
    await page.getByLabel("Kode undangan").fill(code);
    await button("Daftarkan passkey").click();
    await button("Kelola dompet").click();
    await button("Tambah dompet").click();
    await page.getByRole("dialog").getByLabel("Nama").fill("Utama");
    await page.getByLabel("Saldo awal").fill("1000000");
    await button("Simpan").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await go("Agen");
    await button("Kunci API").click();
    await fit(320);
    await page.getByLabel("Nama agen").fill("Fixture");
    await expect(
      page.locator(".agents input[type=checkbox]:checked"),
    ).toHaveCount(1);
    await page.getByLabel("Daftar kategori").check();
    await page.getByLabel("Nama dompet").check();
    await button("Buat kunci").click();
    const key = await page.getByLabel("Kunci rahasia").inputValue();
    await button("Selesai dan sembunyikan").click();
    await expect(page.getByLabel("Kunci rahasia")).toHaveCount(0);
    expect(
      await page.evaluate(() =>
        JSON.stringify([localStorage, sessionStorage]).includes("msf_"),
      ),
    ).toBe(false);
    const request = async (path: string, data?: unknown) =>
      mf.dispatchFetch("http://localhost/api/v1/agent" + path, {
        method: data ? "POST" : "GET",
        headers: {
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify(data),
      });
    const catalog = async (path: string) =>
      (
        (await (await request(path)).json()) as {
          data: { name: string; id: string }[];
        }
      ).data;
    const walletId = (await catalog("/wallets"))[0]!.id,
      categories = await catalog("/categories");
    const items = [
      ["Beli popok", "Anak", "150000"],
      ["Makan siang", "Makanan", "75000"],
      ["Bayar listrik", "Listrik", "350000"],
    ].map(([description, name, amountIdr]) => ({
      kind: "expense",
      description,
      amountIdr,
      categoryId: categories.find((c) => c.name === name)!.id,
      walletId,
      effectiveDate: jakartaDate(new Date()),
    }));
    expect((await request("/drafts/batch", { items })).status).toBe(201);
    await button("Draf agen").click();
    await expect(page.locator(".agent-card")).toHaveCount(3);
    await fit(320);
    await button("Tampilkan atau sembunyikan saldo").click();
    await expect(page.locator(".agent-card")).toHaveCount(0);
    await button("Tampilkan atau sembunyikan saldo").click();
    await expect(page.locator(".agent-card")).toHaveCount(3);
    const first = page.locator(".agent-card").filter({ hasText: "Beli popok" });
    await first.getByText("Ubah draf").click();
    await first.getByLabel("Deskripsi").fill("Beli popok bayi");
    await first.getByRole("button", { name: "Simpan draf" }).click();
    await expect(first).toContainText("Beli popok bayi");
    await fit(375);
    await fit(1440);
    for (const box of await page
      .locator(".agent-card input[type=checkbox]")
      .all())
      await box.check();
    await expect(page.locator(".agents-layout > form")).toContainText(
      "575.000",
    );
    await button("Setujui dan catat").click();
    const posted = () =>
      db
        .prepare("SELECT count(*) n FROM transactions WHERE source='agent'")
        .first("n");
    expect(await posted()).toBe(0);
    await page.getByLabel(/Saya sudah memeriksa/).check();
    await button("Setujui dan catat").click();
    await expect(page.getByText("Tidak ada draf tertunda")).toBeVisible();
    expect(await posted()).toBe(3);
    await go("Beranda");
    await expect(page.locator(".balance strong")).toHaveText(/425\.000/);
    expect((await request("/drafts", items[0])).status).toBe(201);
    await go("Agen");
    await expect(page.locator(".agent-warning")).toBeVisible();
    await page.locator(".agent-card input[type=checkbox]").check();
    await page.getByLabel("Keputusan").selectOption("reject");
    await page.getByLabel(/Saya menolak/).check();
    await button("Tolak draf").click();
    await expect(page.getByText("Tidak ada draf tertunda")).toBeVisible();
    expect(await posted()).toBe(3);
    await button("Kunci API").click();
    await page.getByText("Kelola kunci").click();
    await page
      .getByRole("combobox", { name: "Tindakan", exact: true })
      .selectOption("revoke");
    await page.getByLabel("Nonaktifkan kunci lama segera").check();
    await button("Konfirmasi tindakan").click();
    await expect(page.getByText(/Dicabut · v1/)).toBeVisible();
    expect((await request("/wallets")).status).toBe(401);
    await button("English").click();
    await expect(button("API keys")).toBeVisible();
    await fit(390);
  } finally {
    await mf.dispose();
  }
});
test("keyboard access, language and private offline fallback", async ({
  page,
  context,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "English" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  for (const width of [320, 375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 750 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  expect(
    await page.evaluate(async () =>
      (
        await Promise.all(
          (await caches.keys()).map(async (name) =>
            (await (await caches.open(name)).keys()).map(
              (r) => new URL(r.url).pathname,
            ),
          ),
        )
      ).flat(),
    ),
  ).toEqual(["/offline-v1.html"]);
  await context.setOffline(true);
  try {
    await page.goto("/planning");
    await expect(
      page.getByRole("heading", { name: "Anda sedang luring" }),
    ).toBeVisible();
    await expect(page.locator("form,input")).toHaveCount(0);
  } finally {
    await context.setOffline(false);
  }
});
