// Finds colours written outside the tokens (docs/05-design.md section 2).
const NAMES = 'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose'
const UTIL = 'text|bg|border|ring|outline|fill|stroke|divide|from|to|via|decoration|accent|caret|shadow|placeholder'
const PATTERNS: [string, RegExp][] = [
  ['built-in Tailwind colour', new RegExp(`(?<![\\w-])(?:[a-z-]+:)*(?:${UTIL})-(?:(?:${NAMES})-\\d{2,3}|white|black)(?![\\w-])`)],
  ['hex colour', /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/],
  ['inline colour style', /style=\{\{[^}]*\b(?:color|background|backgroundColor|borderColor|fill|stroke)\b/],
]

/** What is wrong in a file's text: one entry per kind found. */
export function paletteViolations(text: string): string[] {
  return PATTERNS.filter(([, re]) => re.test(text)).map(([what]) => what)
}
