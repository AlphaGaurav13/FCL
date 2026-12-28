import { MODULE_MAP, type ModuleDefinition, type ModuleName } from '@signalbridge/shared';

export interface ApiModuleBoundary {
  readonly definition: ModuleDefinition;
}

export function defineModuleBoundary(name: ModuleName): ApiModuleBoundary {
  const definition = MODULE_MAP.get(name);
  if (definition === undefined) {
    throw new Error(`Unknown SignalBridge module boundary: ${name}`);
  }
  return { definition };
}
