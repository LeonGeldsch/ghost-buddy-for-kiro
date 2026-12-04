import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/", "out/", "node_modules/"] },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    // The extension, the build script and the tests run in Node.
    files: ["src/**/*.ts", "scripts/**/*.ts", "test/**/*.ts"],
    languageOptions: { globals: globals.node },
  },
  {
    // The panel runs in the webview (a browser), bundled by esbuild.
    files: ["media/panel/**/*.ts"],
    languageOptions: { globals: globals.browser },
  },
  {
    // Tests run in Node, also the ones next to panel code in media/panel/.
    files: ["**/*.test.ts"],
    languageOptions: { globals: globals.node },
  },
  {
    // Test doubles stand in for loosely typed APIs (vscode, the DOM).
    files: ["test/**/*.ts", "**/*.test.ts"],
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
  {
    // Rules that need the types: promises that are never awaited or handled.
    // VS Code's API returns many (postMessage, executeCommand); a dropped one
    // hides its error.
    files: ["**/*.ts"],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/no-floating-promises": [
        "error",
        // The test runner awaits what test() returns.
        {
          // VS Code's API returns Thenable, not Promise.
          checkThenables: true,
          allowForKnownSafeCalls: [
            { from: "package", package: "node:test", name: ["test", "after"] },
          ],
        },
      ],
      "@typescript-eslint/no-misused-promises": "error",
      "@typescript-eslint/await-thenable": "error",
    },
  },
  {
    rules: {
      // "_name" marks a parameter required by a callback signature but unused.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", caughtErrors: "none" },
      ],
    },
  },
);
