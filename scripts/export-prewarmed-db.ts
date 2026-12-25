import { backup, DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";

const root = resolve(import.meta.dirname, "..");
const sourcePath = resolve(root, "data/hedian.db");
const outputPath = resolve(root, "deploy/hedian-seed.db");
const snapshotPath = resolve(tmpdir(), `hedian-snapshot-${randomUUID()}.db`);
const schemaPath = resolve(root, "apps/api/src/schema.sql");
const expiredBefore = new Date().toISOString();
const emptyTables = [
  "rooms", "room_members", "room_votes", "compute_jobs", "compute_results",
  "sse_events", "idempotency_keys", "community_clones",
];

if (!existsSync(sourcePath)) throw new Error(`SQLite source not found: ${sourcePath}`);
mkdirSync(dirname(outputPath), { recursive: true });

let source: DatabaseSync | undefined;
let seed: DatabaseSync | undefined;
let snapshot: DatabaseSync | undefined;
try {
  source = new DatabaseSync(sourcePath, { readOnly: true });
  await backup(source, snapshotPath);
  snapshot = new DatabaseSync(snapshotPath, { readOnly: true });
  if (existsSync(outputPath)) rmSync(outputPath);
  seed = new DatabaseSync(outputPath);
  seed.exec("PRAGMA foreign_keys=ON;");
  seed.exec(readFileSync(schemaPath, "utf8"));

  const copyRows = (table: string, where = "") => {
    const rows = snapshot!.prepare(`SELECT * FROM ${table} ${where}`).all() as Record<string, unknown>[];
    if (!rows.length) return 0;
    const columns = Object.keys(rows[0]);
    const insert = seed!.prepare(`INSERT INTO ${table} (${columns.join(",")}) VALUES (${columns.map(() => "?").join(",")})`);
    for (const row of rows) insert.run(...columns.map((column) => row[column] as never));
    return rows.length;
  };

  seed.exec("BEGIN IMMEDIATE");
  try {
    copyRows("app_secrets", "WHERE name='cache_hmac'");
    copyRows("cache_ttl_policy");
    copyRows("cache_entries", "WHERE endpoint IN ('qianyu-isochrone','qianyu-profile','geocode','regeo','poi','personal-map') AND expires_at > '" + expiredBefore + "'");
    copyRows("qianyu_ledger");
    copyRows("quota_usage");
    const cards = snapshot.prepare("SELECT * FROM community_cards WHERE card_id LIKE 'showcase_%' AND visibility='public' ORDER BY created_at LIMIT 5").all() as Record<string, unknown>[];
    if (cards.length !== 5) throw new Error(`Expected 5 public showcase cards, found ${cards.length}`);
    const cardColumns = Object.keys(cards[0]);
    const cardInsert = seed.prepare(`INSERT INTO community_cards (${cardColumns.join(",")}) VALUES (${cardColumns.map(() => "?").join(",")})`);
    for (const row of cards) {
      // Showcase content is standalone in the seed; its original job is deliberately omitted.
      row.source_job_id = null;
      cardInsert.run(...cardColumns.map((column) => row[column] as never));
    }
    seed.exec("COMMIT");
  } catch (error) {
    seed.exec("ROLLBACK");
    throw error;
  }

  const count = (table: string) => Number(seed!.prepare(`SELECT count(*) n FROM ${table}`).get()!.n);
  const isochrone = Number(seed.prepare("SELECT count(*) n FROM cache_entries WHERE endpoint='qianyu-isochrone'").get()!.n);
  const profile = Number(seed.prepare("SELECT count(*) n FROM cache_entries WHERE endpoint='qianyu-profile'").get()!.n);
  const quota = seed.prepare("SELECT coalesce(sum(CASE WHEN action='consume' THEN credits ELSE 0 END),0) consumed, coalesce(sum(CASE WHEN action='reserve' THEN credits ELSE -credits END),0) reserved FROM qianyu_ledger").get()!;
  const emptyCounts = Object.fromEntries(emptyTables.map((table) => [table, count(table)]));
  const summary = {
    app_secrets: count("app_secrets"),
    cache_ttl_policy: count("cache_ttl_policy"),
    cache_entries: count("cache_entries"),
    qianyu_isochrone: isochrone,
    qianyu_profile: profile,
    qianyu_ledger: count("qianyu_ledger"),
    quota_usage: count("quota_usage"),
    community_cards: count("community_cards"),
    ...emptyCounts,
    consumed: Number(quota.consumed),
    reserved: Number(quota.reserved),
  };
  console.log(JSON.stringify(summary));
  if (isochrone < 4 || profile < 5 || summary.consumed !== 5254 || summary.reserved !== 0 ||
      Object.values(emptyCounts).some((n) => n !== 0)) {
    throw new Error("Seed database did not satisfy required row-count checks");
  }
} finally {
  seed?.close();
  snapshot?.close();
  source?.close();
  if (existsSync(snapshotPath)) rmSync(snapshotPath);
}
