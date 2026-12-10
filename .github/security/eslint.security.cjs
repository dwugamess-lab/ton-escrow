// Security lint rules for the deal chat server (chat-server/src), the Mini App (app/src) and the keeper bot and
// admin scripts (scripts/).
// Run by .github/workflows/chat-security-scan.yml. The lint tools have their own package.json and lock file in
// this folder (npm ci here), so nothing is added to the app or the chat server.
// Findings are warnings for a person to sort (most "object injection" hits are false alarms).
const tseslint = require('typescript-eslint');
const security = require('eslint-plugin-security');
const nounsanitized = require('eslint-plugin-no-unsanitized');
const sdl = require('@microsoft/eslint-plugin-sdl');
const react = require('eslint-plugin-react');

const warn = (plugin, prefix, names) =>
    Object.fromEntries(names.filter((n) => plugin.rules[n]).map((n) => [`${prefix}/${n}`, 'warn']));

module.exports = [
    {
        files: ['chat-server/src/**/*.ts', 'app/src/**/*.ts', 'app/src/**/*.tsx', 'scripts/**/*.ts'],
        languageOptions: {
            parser: tseslint.parser,
            parserOptions: { ecmaFeatures: { jsx: true }, sourceType: 'module' },
        },
        plugins: { security, 'no-unsanitized': nounsanitized, '@microsoft/sdl': sdl, react },
        settings: { react: { version: '18.3' } },
        rules: {
            ...warn(security, 'security', Object.keys(security.rules)),
            ...warn(sdl, '@microsoft/sdl', [
                'no-inner-html', 'no-document-write', 'no-insecure-url', 'no-postmessage-star-origin',
                'no-insecure-random', 'no-html-method', 'no-cookies', 'no-document-domain', 'no-unsafe-alloc',
            ]),
            'no-unsanitized/method': 'warn',
            'no-unsanitized/property': 'warn',
            'react/no-danger': 'warn',
            'react/no-danger-with-children': 'warn',
            'react/jsx-no-target-blank': ['warn', { allowReferrer: false, enforceDynamicLinks: 'always' }],
            'react/jsx-no-script-url': 'warn',
            'react/iframe-missing-sandbox': 'warn',
            'no-eval': 'warn',
            'no-implied-eval': 'warn',
            'no-new-func': 'warn',
            'no-script-url': 'warn',
        },
    },
];
