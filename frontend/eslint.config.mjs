import { defineConfig } from "eslint/config";
import next from "@next/eslint-plugin-next";
import typescript from "@typescript-eslint/parser";
import hooks from "eslint-plugin-react-hooks";

export default defineConfig([
  {
    ignores: [".next/**", "next-env.d.ts"],
  },
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      parser: typescript,
    },
    plugins: {
      "@next/next": next,
      "react-hooks": hooks,
    },
    rules: {
      ...next.configs.recommended.rules,
      ...hooks.configs.recommended.rules,
      // Report existing compiler readiness findings without blocking lint.
      "react-hooks/preserve-manual-memoization": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/set-state-in-effect": "warn",
    },
  },
]);
