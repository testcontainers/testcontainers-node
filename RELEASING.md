# Releasing

Release Drafter keeps a draft GitHub release up to date as PRs merge. To release, publish the draft on GitHub.

That runs the `Node.js Package` workflow (`.github/workflows/npm-publish.yml`), which sets every package to the release version, builds them, pushes the version commit to `main` and publishes them to npm. It uses [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/), so there is no npm token.

## Releasing a new module

npm only lets you add a trusted publisher to a package that already exists, so publish a new module's first version by hand. Do it in the 2 days before the release, because npm deletes a trusted publisher that hasn't published anything within 2 days.

From an up-to-date `main`:

```bash
npm ci
npm run build -w packages/testcontainers -w packages/modules/<module>
npm login
npm publish -w packages/modules/<module>
npx npm@latest trust github @testcontainers/<module> --file npm-publish.yml --repo testcontainers/testcontainers-node --allow-publish --yes
```

Then release as usual. The release publishes the module at the same version as every other package.

If a module isn't on npm yet, the release stops before anything is pushed or published. Run the commands above, then re-run the job.

## If a release fails while publishing

The workflow stops at the first package that fails to publish, and the job can't be re-run because the version commit is already on `main`. From an up-to-date `main`, run `npm ci`, `npm run build --ws` and `npm login`, then `npm publish -w <package directory>` for that package and each one after it.

If the failure was a missing trusted publisher, add it in the 2 days before the next release.

## First-time setup

These steps move releases from an npm token to trusted publishing. They only need doing once.

1. In the 2 days before the first release, run `npm login` and add a trusted publisher to every package. When npm asks for 2FA in the browser, tick "skip two-factor authentication for the next 5 minutes". The sleep keeps the loop under npm's rate limit.

   ```bash
   for name in $(jq -r .name packages/testcontainers/package.json packages/modules/*/package.json); do
     npx npm@latest trust github "$name" --file npm-publish.yml --repo testcontainers/testcontainers-node --allow-publish --yes || echo "FAILED $name"
     sleep 2
   done
   ```

2. If any package failed, run its command again.
3. Publish the draft release.
4. Once the release run passes, delete the `NPM_TOKEN` repository secret and the token on npmjs.com.
