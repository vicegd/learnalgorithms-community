# Security Policy

## Scope

This policy covers:

- the website [learnalgorithms.dev](https://learnalgorithms.dev) and its source code;
- the API at `api.learnalgorithms.dev` (see [api/THREAT-MODEL.md](api/THREAT-MODEL.md)).

## Reporting a vulnerability

Please **do not open a public issue** for security problems.

Report them privately by email to hello@learnalgorithms.dev. Include:

- the affected page, endpoint or file;
- the steps to reproduce the problem and its possible impact;
- any proof of concept, if you have one.

You will receive an acknowledgement within **7 days**. Confirmed vulnerabilities are fixed as soon as possible, and you will be credited unless you prefer otherwise.

## Security measures

- **Static website and API:** no user accounts and no personal data. A Content Security Policy restricts the sources of scripts, styles, fonts, images and connections.
- **Dependencies:** Dependabot keeps npm packages and GitHub Actions up to date.
- **Secrets:** no credentials are stored in the repository.
- **Contact:** [`/.well-known/security.txt`](https://learnalgorithms.dev/.well-known/security.txt) (RFC 9116).
