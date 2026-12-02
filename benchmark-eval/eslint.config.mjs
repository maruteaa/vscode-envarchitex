import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist-eval/**',
      'out/**',
      'node_modules/**',
      '.vscode-test/**',
      '.test-workspace/**',
      'benchmarks/fixtures/**',
      'dataset/**',
      'build-eval.mjs'
    ]
  },
  ...tseslint.configs.recommended,
  {
    files: ['accuracy/**/*.ts', 'benchmarks/**/*.ts', 'blackbox/**/*.ts'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module'
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }
      ],
      '@typescript-eslint/no-explicit-any': 'off',
      'no-throw-literal': 'warn',
      semi: 'warn'
    }
  }
);
