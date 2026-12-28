import { describe, expect, it } from 'vitest';
import { MODULE_DEFINITIONS, MODULE_MAP, MODULE_NAMES, type ModuleName } from '../index.js';

describe('module boundary catalog', () => {
  it('defines every canonical SignalBridge module once', () => {
    expect(MODULE_DEFINITIONS).toHaveLength(MODULE_NAMES.length);
    for (const name of MODULE_NAMES) {
      expect(MODULE_MAP.has(name)).toBe(true);
    }
  });

  it('references only valid modules in dependsOn', () => {
    for (const mod of MODULE_DEFINITIONS) {
      for (const dependency of mod.dependsOn) {
        expect(MODULE_MAP.has(dependency)).toBe(true);
        expect(dependency).not.toBe(mod.name);
      }
    }
  });

  it('forms a directed acyclic graph with no circular dependencies', () => {
    const visiting = new Set<ModuleName>();
    const visited = new Set<ModuleName>();

    const visit = (name: ModuleName): void => {
      if (visited.has(name)) {
        return;
      }
      if (visiting.has(name)) {
        throw new Error(`Circular module dependency detected involving "${name}"`);
      }

      visiting.add(name);
      const definition = MODULE_MAP.get(name);
      if (definition !== undefined) {
        for (const dep of definition.dependsOn) {
          visit(dep);
        }
      }
      visiting.delete(name);
      visited.add(name);
    };

    for (const mod of MODULE_DEFINITIONS) {
      expect(() => {
        visit(mod.name);
      }).not.toThrow();
    }
  });
});
