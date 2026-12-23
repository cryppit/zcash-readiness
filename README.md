# Zcash readiness

Is your Zcash wallet ready? One page for each Zcash network change, read from public source. Keyless and read-only:
nothing here asks for a key, an address or an account.

Live at https://cryppit.github.io/zcash-readiness/

| Board | Question | Where |
|---|---|---|
| Sapling exit | Which wallets can show and move Sapling funds out before the proposed 12 January 2027 pause | [`sapling/`](sapling/) |
| NU8 | Which wallets, signers, libraries and nodes build transactions for NU8 | [nu8-readiness](https://github.com/cryppit/nu8-readiness) |
| NU7 | Which wallets and services were ready for NU7 | [nu7-readiness](https://github.com/cryppit/nu7-readiness) |

The NU8 and NU7 boards keep their own addresses, so links to them keep working.

## How the Sapling exit board is checked

Each row in [`data/sapling.json`](data/sapling.json) is read by hand from the wallet's public source, release notes or
docs. Every answer other than "unknown" must cite evidence that supports it, and every GitHub link must be pinned to a
tag or commit, never a branch, so a claim can't silently stop being true. `data.test.js` enforces both on every push,
before the page is published. "Unknown" means we couldn't confirm it from public source, not that the wallet can't.

Source-checked is not the same as a real send: we read the code, we don't move funds.

## Run it

```
node --test sapling.test.js data.test.js
python3 -m http.server 8000   # then open http://localhost:8000/
```

MIT licence. Run by [Cryppit](https://github.com/cryppit). Not financial advice, and not affiliated with any wallet.
