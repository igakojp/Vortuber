# Security

## Reporting a problem

Please report security problems privately through GitHub:
**Security > Report a vulnerability** on this repository. Do not open a public issue.

## Design rules

- The local server listens on `127.0.0.1` only and rejects requests whose `Host` or
  `Origin` is not VorTuber itself.
- Camera and microphone data never leave the PC; only pose numbers go to the OBS page.
- Downloaded libraries and models are checked against pinned SHA-256 hashes before use.
- The code must never contain or request passwords, login cookies or tokens.
- Vortex files and personal data (`avatars/`, `user-data/`) are excluded by `.gitignore`.
- Future features that open the PC to the network (phone remote) will be off by default
  and require pairing.
