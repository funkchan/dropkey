# Browser checks

These create and claim real drops on Stellar Testnet. Start the app with `PORT=3001 npm run judge`, then run from the project root:

```sh
npm ci --prefix e2e
npx --prefix e2e playwright install chromium
npm run flow --prefix e2e
ASSET=USDC npm run flow --prefix e2e
npm run states --prefix e2e
```

`flow` funds a drop, reads the QR, claims with a virtual passkey, then checks on Horizon and RPC who paid the fee. `states` captures every screen and error at 390 and 1440 pixels. Both write to docs/screenshots with the private key removed from links and QR codes. Set BASE_URL to test another origin.
