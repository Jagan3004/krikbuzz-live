import crypto from 'node:crypto';
import { AppConfig } from '../config.js';
import { createSeedMatches } from '../cricket/squads.js';
import { PostgresStore } from './postgresStore.js';
import { SqliteStore } from './sqliteStore.js';
import { Store } from './store.js';
import { hashPassword } from '../auth/authService.js';

export async function createStore(config: AppConfig): Promise<Store> {
  const store: Store = config.databaseUrl
    ? new PostgresStore(config.databaseUrl)
    : new SqliteStore(config.sqlitePath);

  await store.init();
  await seedDatabase(store, config);
  return store;
}

export async function seedDatabase(store: Store, config: AppConfig): Promise<void> {
  for (const match of createSeedMatches()) {
    await store.upsertMatchSeed(match);
  }

  // Seed server-controlled admin user (never creatable via /api/auth/signup)
  const existingAdmin = await store.findUserByEmail(config.adminEmail);
  if (!existingAdmin) {
    await store.createUser({
      id: crypto.randomUUID(),
      email: config.adminEmail,
      name: config.adminName,
      passwordHash: hashPassword(config.adminPassword),
      role: 'admin',
    });
  }

  // Seed a demo fan account for easy manual exploration
  const demoFanEmail = 'fan@krikbuzz.live';
  const existingFan = await store.findUserByEmail(demoFanEmail);
  if (!existingFan) {
    await store.createUser({
      id: crypto.randomUUID(),
      email: demoFanEmail,
      name: 'Cricket Fan',
      passwordHash: hashPassword('Fan@1234'),
      role: 'fan',
    });
  }
}

export { ConflictError, ValidationError, type Store } from './store.js';
