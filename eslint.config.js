import js from '@eslint/js';
import globals from 'globals';

export default [
    { ignores: ['dist/', '.nx/', '.venv/', '.claude/'] },
    js.configs.recommended,
    {
        rules: {
            curly: ['error', 'multi-line'],
            eqeqeq: 'error',
            'no-var': 'error',
            'prefer-const': 'error',
        },
    },
    {
        files: ['**/*.js'],
        ignores: ['custom-level-loader.js'],
        languageOptions: { globals: globals.node },
    },
    {
        // Runs unbundled in the games' Chromium 66, so newer syntax has to fail here
        files: ['custom-level-loader.js'],
        languageOptions: {
            ecmaVersion: 2018,
            sourceType: 'script',
            globals: { ...globals.browser, requirejs: 'readonly' },
        },
        // Chromium 66 has no `cause` on errors
        rules: { 'preserve-caught-error': 'off' },
    },
];
