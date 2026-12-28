import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { afterEach, describe, expect, it } from 'vitest';
import { connectMongo, disconnectMongo, getMongoStatus } from '../src/config/database.js';
import { UserModel } from '../src/modules/users/index.js';

describe('MongoDB connection and persistence', () => {
  const baseUri = process.env.MONGODB_TEST_URI ?? 'mongodb://127.0.0.1:27017';
  const dbName = `signalbridge_db_test_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const uri = `${baseUri.replace(/\/$/, '')}/${dbName}`;

  afterEach(async () => {
    if (mongoose.connection.readyState !== mongoose.ConnectionStates.disconnected) {
      await mongoose.connection.dropDatabase();
      await disconnectMongo();
    }
  });

  it('connects to MongoDB and persists User records across disconnect and reconnect', async () => {
    await connectMongo(uri);
    expect(getMongoStatus()).toBe('connected');

    await UserModel.create({
      name: 'Persistence Test',
      email: 'persist@example.com',
      passwordHash: '$argon2id$placeholder',
    });

    // Simulate application restart.
    await disconnectMongo();
    expect(getMongoStatus()).toBe('disconnected');

    await connectMongo(uri);
    expect(getMongoStatus()).toBe('connected');

    const found = await UserModel.findOne({ email: 'persist@example.com' }).lean();
    expect(found).not.toBeNull();
    expect(found?.name).toBe('Persistence Test');
  });

  it('fails clearly without falling back when MongoDB is unreachable and redacts credentials', async () => {
    await expect(
      connectMongo('mongodb://demoUser:superSecretPass@127.0.0.1:59999/unavailable', {
        serverSelectionTimeoutMS: 500,
      }),
    ).rejects.toThrow(
      /Failed to connect to MongoDB \(mongodb:\/\/\*\*\*:\*\*\*@127\.0\.0\.1:59999/,
    );
  });
});
