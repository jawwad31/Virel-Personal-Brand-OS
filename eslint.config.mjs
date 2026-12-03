import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".open-next/**",
    ".wrangler/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Manual local Supabase fixture helper; it is not application or test code.
    "test-setup.js",
    // Design reference files (wireframes, mockups, the design-system bundle); not app code.
    "ui-reference/**",
  ]),
]);

export default eslintConfig;
