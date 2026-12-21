# Contributing to nightshift-crew

Thanks for helping improve nightshift-crew — AI agents that clear
SonarQube issues overnight, verified by the quality gate.

## Development setup

**Prerequisites:** Node.js >= 22.18 (see `engines` in
`package.json`).

```bash
npm install
npm run build   # compile TypeScript to dist/
npm test        # run the Vitest suite
```

Useful commands while developing:

```bash
npm run night   # node dist/cli.js run
npm run watch   # node dist/cli.js watch
```

Copy `nightshift.config.example.json` to your own config file and
fill in your values — never commit real credentials or tokens.

## Making changes

1. Fork the repo and create a branch from `main`
   (`fix/...`, `feat/...` or `docs/...`).
2. Keep changes focused: one fix or feature per pull request.
3. Add or update tests in `test/` for behaviour changes, and make
   sure `npm test` and `npm run build` pass.
4. Update `README.md` / `docs/` if you change CLI flags, config
   options or behaviour.
5. Open a pull request describing what changed and how you verified
   it (test output, example run, etc.).

## Reporting issues

Include your Node version, the command you ran, relevant config
(with secrets removed), and the full error output.
