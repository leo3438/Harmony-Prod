// ESLint (lint du frontend) : erreurs JavaScript et TypeScript courantes, et règles des hooks React.
import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist', 'coverage'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error', // 5.11 : plus aucun oubli toléré
      // Quelques réponses d'API restent typées en any : tsc vérifie déjà le reste.
      '@typescript-eslint/no-explicit-any': 'off',
      // Un nom qui commence par _ est volontairement ignoré
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
      // L'espace fine insécable avant « % » est voulue
      'no-irregular-whitespace': ['error', { skipTemplates: true }],
    },
  },
)
