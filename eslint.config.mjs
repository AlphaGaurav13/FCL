import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import prettierConfig from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/*.tsbuildinfo',
      'eslint.config.mjs',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },
  // Node.js runtime packages & apps
  {
    files: ['packages/shared/**/*.ts', 'apps/api/**/*.ts', 'apps/worker/**/*.ts'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
  // Shared package cannot depend on any app
  {
    files: ['packages/shared/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@signalbridge/api',
                '@signalbridge/web',
                '@signalbridge/worker',
                '**/apps/**',
              ],
              message: 'packages/shared must not depend on any application package.',
            },
          ],
        },
      ],
    },
  },
  // API & worker cannot depend on web
  {
    files: ['apps/api/**/*.ts', 'apps/worker/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@signalbridge/web', '**/apps/web/**'],
              message: 'Backend applications must not import from apps/web.',
            },
          ],
        },
      ],
    },
  },
  // API domain modules must only import other modules through their public index.ts entry point
  {
    files: ['apps/api/src/modules/*/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^\\.\\./(?!\\.\\./)[^/]+/(?!index(\\.js|\\.ts)?$)',
              message:
                'Cross-module imports must go through the target module public index.ts entry point.',
            },
          ],
        },
      ],
    },
  },
  // Mongoose schema definitions use plain object literals where TS types declare SchemaTypeOptions class
  {
    files: ['apps/api/src/modules/*/*.model.ts'],
    rules: {
      '@typescript-eslint/no-unsafe-class-instance-assignment': 'off',
    },
  },
  // Frontend React app rules + boundary check
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    languageOptions: {
      globals: { ...globals.browser },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@signalbridge/api',
                '@signalbridge/worker',
                '**/apps/api/**',
                '**/apps/worker/**',
              ],
              message: 'apps/web may only import contracts from @signalbridge/shared.',
            },
          ],
        },
      ],
    },
  },
  // Relax strict type-checked rules slightly for test files where mocks/assertions are common
  {
    files: ['**/*.test.{ts,tsx}', '**/tests/**/*.{ts,tsx}', '**/__tests__/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
    },
  },
  // Plain config files (vitest/vite configs)
  {
    files: ['**/*.config.{ts,js,mjs}'],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
    },
  },
  prettierConfig,
);
