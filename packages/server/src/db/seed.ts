import { loadConfig } from '../config.js';
import { createDb } from './index.js';
import { createStorageService } from '../storage.js';
import { seedInitialDataset } from './starterSeed.js';

async function main() {
  const config = loadConfig();
  const { db, pool } = createDb(config.DATABASE_URL);
  const storage = createStorageService(config);

  try {
    const result = await seedInitialDataset(db, storage);
    if (result.seeded) {
      console.log(`Seeded starter exhibition "${result.exhibitionSlug}" and default gallerist profile.`);
    } else {
      console.log('Database already contains gallery data — skipping starter seed.');
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
