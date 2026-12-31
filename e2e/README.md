# Browser checks

These create and claim real drops on Stellar Testnet. Start the app with `PORT=3001 npm run judge`, then run from the project root:

```sh
npm ci --prefix e2e
npx --prefix e2e playwright install chromium
npm run flow --prefix e2e
ASSET=USDC npm run flow --prefix e2e
npm run payouts --prefix e2e
npm run recovery --prefix e2e
npm run states --prefix e2e
```

`ASSET=EURC` also works, with smaller amounts because little EURC is for sale on testnet. `BASE_URL=http://localhost:8787 npm run limits --prefix e2e` bursts the relay on `npm run preview` or the public URL, using a new connection for each request. It takes about four minutes, so run it apart from the others.

`BASE_URL=http://localhost:8787 npm run relay --prefix e2e` attacks the wallet-claim route and the account lookup: forged and reused challenges, expired and repeated claims, and too many tries. It also pays for one real claim. It needs a Workers build and takes about two minutes. Run it apart from the others.

`npm run pages --prefix e2e` checks the security headers, title and social preview tags on every page of a Workers build. Add `BROWSER=webkit` or `BROWSER=firefox` for Safari's and Firefox's engines, after `npx --prefix e2e playwright install webkit firefox`. It tries one blocked request on purpose.

`flow` funds a drop, reads the QR, claims with a virtual passkey, then checks on Horizon and RPC who paid the fee. `payouts` funds a CSV list and checks that each link pays only its own address. `recovery` makes links again from the dashboard and in another browser, also for links from earlier versions, funds the same drop twice in one second, opens a passkey account on a second device and funds 30 different amounts. It needs a Workers build. `states` captures every screen and error at 390 and 1440 pixels. All four write to docs/screenshots. Links and QR codes in them contain neither the private key nor the claim id, and logs leave both out too. Set BASE_URL to test another origin, such as `http://localhost:8787` for `npm run preview` or the public URL.
