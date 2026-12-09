import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";
import tseslint from "typescript-eslint";

// Guardrails aimed at the failure modes of generated code: escape hatches
// (any, casts, non-null), unhandled union cases, defensive branches the
// types already rule out, and functions that grow without bound.
const config = [
  ...nextVitals,
  ...nextTypescript,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname }
    },
    rules: {
      "@typescript-eslint/switch-exhaustiveness-check": [
        "error",
        { requireDefaultForNonUnion: true, considerDefaultExhaustiveForUnions: false }
      ],
      // `as const` stays legal; `as Foo` casts do not.
      "@typescript-eslint/consistent-type-assertions": ["error", { assertionStyle: "never" }],
      // `onClick={() => setOpen(true)}` is the idiom, not a bug.
      "@typescript-eslint/no-confusing-void-expression": ["error", { ignoreArrowShorthand: true }],
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      "@typescript-eslint/prefer-nullish-coalescing": "error",
      "@typescript-eslint/prefer-optional-chain": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "no-nested-ternary": "error",
      "no-else-return": ["error", { allowElseIf: false }],
      "no-param-reassign": "error",
      "no-implicit-coercion": "error",
      "eqeqeq": "error",
      "object-shorthand": "error",
      "prefer-const": "error",
      "complexity": ["error", 10],
      "max-depth": ["error", 3],
      "max-params": ["error", 4],
      "max-lines": ["error", { max: 300, skipBlankLines: true, skipComments: true }],
      "max-lines-per-function": ["error", { max: 80, skipBlankLines: true, skipComments: true }],
      "no-console": ["error", { allow: ["error"] }]
    }
  },
  {
    // A component's markup is one function; give it room, not unlimited room.
    files: ["**/*.tsx"],
    rules: { "max-lines-per-function": ["error", { max: 160, skipBlankLines: true, skipComments: true }] }
  },
  {
    files: ["**/*.test.ts"],
    rules: {
      "max-lines-per-function": "off",
      "max-lines": "off",
      "@typescript-eslint/no-non-null-assertion": "off"
    }
  },
  {
    files: ["**/*.mjs", "**/*.cjs", "*.config.ts"],
    ...tseslint.configs.disableTypeChecked
  },
  { ignores: [".next/**", "node_modules/**", "coverage/**", "dist/**", "next-env.d.ts"] }
];

export default config;
