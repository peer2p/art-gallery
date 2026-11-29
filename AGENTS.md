# Agent & Engineering Guidelines

All contributors and AI agents working on this repository **must** follow these rules without exception:

## 1. English-Only Source Code
- All source code — including variable names, function names, types, file names, CSS classes, code comments, JSDoc, test descriptions, and log messages — **must be written strictly in English**.

## 2. Mandatory Internationalization (i18n) for All Human-Facing Text
- **Zero hardcoded human-readable text** is allowed in HTML templates, UI components, API user messages, or emails.
- Every visible string (labels, buttons, headings, placeholders, validation errors, status messages, email subjects/bodies) **must** be resolved through the shared i18n system in `@art-gallery/shared` (`t(key, params)`).
- Supported locales are **English (`en`)** and **German (`de`)**.
- Any other browser language or `Accept-Language` header **must fall back to English (`en`)**.
- Every new translation key **must** be added to both `en` and `de` dictionaries (enforced by TypeScript types and Vitest parity tests).

## 3. Mandatory Vitest Test Coverage
- All existing and new functionality across `packages/shared`, `packages/server`, `packages/viewer`, and `packages/backoffice` **must** have automated **Vitest** tests (`*.test.ts`).
- Before completing any change, run `npm run type-check` and `npm test` and verify that all checks and tests pass.
