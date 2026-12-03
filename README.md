# Quick start

Requirements: Node.js 20.19+, 22.13+, or 24+. On a fresh checkout:

```sh
git clone https://github.com/jayaram6697/gatelogiq-device-governance.git
cd gatelogiq-device-governance
npm start
```

For an existing checkout, run `git pull` and then `npm start`. The starter installs dependencies when needed and opens the app at [http://localhost:5173/](http://localhost:5173/) (or the next available port). Keep the terminal open while using the app.

**Live demo:** [GateLogiq](https://gatelogiq-device-governance.medicheralajayaram.workers.dev)

**Demo logins**

| Account | Email | Password |
| --- | --- | --- |
| Platform Super Admin | `superadmin@gatelogiq.com` | `Demo@12345` |
| Customer IT Admin | `itadmin@acme-demo.com` | `Demo@12345` |

**Troubleshooting `ERR_CONNECTION_REFUSED`**

- Run `npm install` if dependencies are missing, then run `npm start` again.
- Keep the terminal running; closing it stops the development server.
- Check `node -v` and use a supported Node version listed above.
- If port 5173 is occupied, Vite automatically selects another port; use the URL printed in the terminal.
- The `api/` project is optional for the UI demo.

---

# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type-aware lint rules:

```js
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...

      // Remove tseslint.configs.recommended and replace with this
      tseslint.configs.recommendedTypeChecked,
      // Alternatively, use this for stricter rules
      tseslint.configs.strictTypeChecked,
      // Optionally, add this for stylistic rules
      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```

You can also install [eslint-plugin-react-x](https://npmx.dev/package/eslint-plugin-react-x) and [eslint-plugin-react-dom](https://npmx.dev/package/eslint-plugin-react-dom) for React-specific lint rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```
