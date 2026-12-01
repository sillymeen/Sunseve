import tseslint from '@typescript-eslint/eslint-plugin';
import parser from '@typescript-eslint/parser';
export default [{
  files: ['src/**/*.ts', 'scripts/**/*.ts', 'tests/**/*.ts'],
  ignores: ['dist/**', 'vitest.config.ts'],
  languageOptions: { parser, parserOptions: { project: './tsconfig.json' } },
  plugins: { '@typescript-eslint': tseslint },
  rules: { '@typescript-eslint/no-explicit-any': 'off', '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }] }
}];
