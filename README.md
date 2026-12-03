# kyc-parity-report

Static research report for the kyc-helper.org document renderer reconstruction.

Deployed to Cloudflare Workers as a static asset site. `public/` holds the entire site:
`index.html`, `styles.css`, `app.js`, `data.json`.

```bash
cd site
cf deploy --dry-run     # verify build locally
cf deploy               # deploy
```

`data.json` is generated from the offline parity harness results in the parent research
repository. No document generation happens at request time.
