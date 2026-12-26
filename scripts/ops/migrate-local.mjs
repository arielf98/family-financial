import { development, withDatabase, migrate } from "./local.mjs";
import { temporary, files, requireSafe } from "./tools.mjs";
process.umask(0o077);
async function run(dir) {
  await withDatabase(dir, async (db) => {
    const applied = await migrate(db);
    requireSafe((await migrate(db)) === 0, "MIGRATION_REPLAY");
    console.log("Local D1 migrations applied", applied, "of", files.length);
  });
}
try {
  if (process.env.CI) await temporary(run);
  else await run(development);
} catch {
  console.error("Local D1 migration or integrity check failed.");
  process.exitCode = 1;
}
