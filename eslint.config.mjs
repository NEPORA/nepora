import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['js/vault.js', 'js/live.js', 'src/vault/artifact.js', '**/node_modules/', 'app/.node/', 'scripts/'] },
  js.configs.recommended,
  { languageOptions: { ecmaVersion: 'latest', globals: { ...globals.browser, ...globals.node } }, rules: { 'no-empty': ['error', { allowEmptyCatch: true }], 'no-unused-vars': ['error', { caughtErrors: 'none', args: 'none' }], 'preserve-caught-error': 'off' } },
  { files: ['js/*.js', 'app/public/*.js'], languageOptions: { sourceType: 'script', globals: { setGate: 'readonly' } } },
];
