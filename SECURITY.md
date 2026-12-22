# Security Policy

## Supported versions

Only the latest published version of `@swan-lake/mcp` is supported.

## Reporting a vulnerability

Use GitHub private vulnerability reporting:

https://github.com/flycran/swan-lake/security/advisories/new

Please include:

- affected version or commit
- MCP client and operating system
- tool name and parameters, with sensitive values redacted
- steps to reproduce
- impact, such as credential disclosure, arbitrary code execution, or denial of service
- whether `LANHU_COOKIE` or private design data is involved

Do not include real cookies, tokens, or private design links. Use placeholders and redacted screenshots.

## What to expect

- We will acknowledge the report within 3 business days.
- We will confirm and triage within 7 business days.
- Critical and high severity issues are targeted for a fix within 30 days.
- We will coordinate disclosure and credit the reporter if they want.

## Scope

This policy covers the published `@swan-lake/mcp` package and the `swan-lake` CLI.

Development-only scripts and preview tools that are not part of the published package are out of scope.

The Lanhu service itself, account authorization issues, and social engineering are also out of scope.
