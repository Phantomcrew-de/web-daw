import globals from "globals";

export default [
    {
        files: ["src/js/**/*.js"],
        ignores: ["src/js/landing.js", "src/js/help.js"],
        languageOptions: {
            ecmaVersion: 2023,
            sourceType: "module",
            globals: { ...globals.browser }
        },
        rules: {
            "no-unused-vars": ["error", { args: "none", caughtErrors: "none" }],
            "no-undef": "error",
            "no-eval": "error",
            "no-implied-eval": "error",
            "no-new-func": "error",
            "no-restricted-properties": ["error",
                { property: "innerHTML", message: "XSS-Gefahr: textContent oder DOM-API verwenden." },
                { property: "outerHTML", message: "XSS-Gefahr." }
            ],
            "no-restricted-syntax": ["error",
                { selector: "CallExpression[callee.property.name='insertAdjacentHTML']", message: "XSS-Gefahr." },
                { selector: "CallExpression[callee.property.name='write'][callee.object.name='document']", message: "XSS-Gefahr." }
            ]
        }
    },
    {
        files: ["src/js/landing.js", "src/js/help.js"],
        languageOptions: { ecmaVersion: 2023, sourceType: "script", globals: { ...globals.browser } }
    },
    {
        files: ["electron/**/*.cjs", "scripts/**/*.cjs"],
        languageOptions: { ecmaVersion: 2023, sourceType: "commonjs", globals: { ...globals.node } }
    },
    {
        files: ["scripts/**/*.mjs", "tests/**/*.mjs"],
        languageOptions: { ecmaVersion: 2023, sourceType: "module", globals: { ...globals.node, ...globals.browser } }
    }
];
