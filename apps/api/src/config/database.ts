import mongoose from 'mongoose';
import type { DependencyStatus } from '@signalbridge/shared';

const READY_STATE_MAP: Record<number, DependencyStatus> = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

let lifecycleRegistered = false;

export function getMongoStatus(): DependencyStatus {
  return READY_STATE_MAP[mongoose.connection.readyState] ?? 'disconnected';
}

function redactMongoUri(uri: string): string {
  return uri.replace(/\/\/.*@/, '//***:***@');
}

function registerConnectionLifecycleHandlers(): void {
  if (lifecycleRegistered) {
    return;
  }
  lifecycleRegistered = true;

  mongoose.connection.on('error', (error: unknown) => {
    const message = error instanceof Error ? error.message : 'Unknown MongoDB error';
    console.error(`[db] MongoDB connection error: ${message}`);
  });

  mongoose.connection.on('disconnected', () => {
    if (process.env.NODE_ENV !== 'test') {
      console.warn('[db] MongoDB disconnected.');
    }
  });

  mongoose.connection.on('reconnected', () => {
    if (process.env.NODE_ENV !== 'test') {
      console.info('[db] MongoDB reconnected.');
    }
  });
}

export async function connectMongo(
  uri: string,
  options: { serverSelectionTimeoutMS?: number } = {},
): Promise<void> {
  mongoose.set('strictQuery', true);
  registerConnectionLifecycleHandlers();

  try {
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: options.serverSelectionTimeoutMS ?? 5000,
      maxPoolSize: 10,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown MongoDB connection error';
    throw new Error(`Failed to connect to MongoDB (${redactMongoUri(uri)}): ${message}`, {
      cause: error,
    });
  }
}

export async function disconnectMongo(): Promise<void> {
  if (mongoose.connection.readyState !== mongoose.ConnectionStates.disconnected) {
    await mongoose.disconnect();
  }
}
