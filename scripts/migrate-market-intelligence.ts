import fs from 'fs';
import path from 'path';
import { MirageDB } from '../server/db';
import {
  migrateMarketIntelligenceData,
  rollbackMarketIntelligenceMigration,
  type MarketIntelligenceBackupSnapshot,
} from '../server/marketIntelligenceService';

function runCli() {
  const args = process.argv.slice(2);
  const rollbackIdx = args.indexOf('--rollback');

  const db = new MirageDB();

  if (rollbackIdx !== -1) {
    const backupFile = args[rollbackIdx + 1];
    if (!backupFile) {
      console.error('Usage: npx tsx scripts/migrate-market-intelligence.ts --rollback <backup-file.json>');
      process.exit(1);
    }
    const resolved = path.resolve(backupFile);
    if (!fs.existsSync(resolved)) {
      console.error(`Backup file not found: ${resolved}`);
      process.exit(1);
    }
    const snapshot = JSON.parse(fs.readFileSync(resolved, 'utf8')) as MarketIntelligenceBackupSnapshot;
    rollbackMarketIntelligenceMigration(db, snapshot);
    db.persistToDisk();
    console.log(
      JSON.stringify(
        {
          action: 'rollback',
          restored_from: resolved,
          competitors_count: db.competitors.size,
          competitor_prices_count: db.competitorPrices.size,
          tracked_products_count: db.trackedProductIds.size,
        },
        null,
        2
      )
    );
    return;
  }

  const report = migrateMarketIntelligenceData(db, {
    createBackup: true,
    force: args.includes('--force'),
  });
  db.persistToDisk();
  console.log(JSON.stringify({ action: 'migrate', ...report }, null, 2));
}

runCli();
