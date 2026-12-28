import { connectMongo, disconnectMongo } from '../config/database.js';
import { loadApiEnv } from '../config/env.js';
import { EventIngestionService } from '../modules/events/index.js';
import { buildSyntheticDemoEvents } from '../modules/events/fixtures.js';
import { OrganizationModel } from '../modules/organizations/index.js';

/**
 * Seeds clearly marked synthetic demo events for local development.
 * Usage: SEED_ORG_ID=<objectId> pnpm --filter @signalbridge/api seed:events
 */
async function main(): Promise<void> {
  const env = loadApiEnv();
  await connectMongo(env.MONGODB_URI);

  try {
    const requestedOrgId = process.env.SEED_ORG_ID?.trim();
    const org =
      requestedOrgId !== undefined && requestedOrgId.length > 0
        ? await OrganizationModel.findById(requestedOrgId).lean()
        : await OrganizationModel.findOne({ isActive: true }).sort({ createdAt: 1 }).lean();

    if (org === null) {
      throw new Error(
        'No active organization found. Register a user and create an organization first, or set SEED_ORG_ID.',
      );
    }

    const service = new EventIngestionService();
    const fixtures = buildSyntheticDemoEvents();
    const result = await service.ingestBatch(fixtures, {
      organizationId: org._id.toString(),
      requestId: 'seed-events-cli',
      ingestionChannel: 'synthetic_seed_script',
    });

    console.info(
      `[seed:events] Seeded synthetic demo events for org="${org.name}" (${org._id.toString()}): accepted=${result.accepted}, duplicates=${result.duplicates}, rejected=${result.rejected}`,
    );
  } finally {
    await disconnectMongo();
  }
}

main().catch((error: unknown) => {
  console.error('[seed:events] Failed:', error);
  process.exit(1);
});
