# Releasing

Release Drafter keeps a draft GitHub release up to date as PRs merge. To release, publish the draft on GitHub.

That runs the `Node.js Package` workflow (`.github/workflows/npm-publish.yml`), which sets every package to the release version, builds them, pushes the version commit to `main` and publishes them to npm. It uses [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/), so there is no npm token.

## Releasing a new module

npm only lets you add a trusted publisher to a package that already exists, so create the package with an empty placeholder version first. The release then builds and publishes the real module. Do this just before the release: until then the placeholder is what people install, and npm deletes a trusted publisher that hasn't published anything within 2 days.

1. Publish the placeholder:

   ```bash
   npm login
   cd "$(mktemp -d)"
   echo '{"name":"@testcontainers/<module>","version":"0.0.0","description":"Placeholder"}' > package.json
   npm publish --access public
   ```

2. Wait until `npm view @testcontainers/<module> version` prints `0.0.0`, which can take a few minutes. Then deprecate the placeholder and add the trusted publisher:

   ```bash
   npm deprecate @testcontainers/<module>@0.0.0 "Placeholder, install a newer version"
   npx npm@latest trust github @testcontainers/<module> --file npm-publish.yml --repo testcontainers/testcontainers-node --allow-publish --yes
   ```

3. Release as usual. The module is published at the same version as every other package.

If a module isn't on npm yet, the release stops before anything is pushed or published. Follow steps 1 and 2, then re-run the job.

## If a release fails while publishing

The workflow stops at the first package that fails to publish, so that package and the ones after it are missing the new version. The job can't be re-run, because the version commit is already on `main`. Fix the cause, then publish a new patch release.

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
5. Stop npm tokens from publishing any package. The workflow still publishes without 2FA, and a maintainer can still publish with it. npm may ask for 2FA for each package.

   ```bash
   for name in $(jq -r .name packages/testcontainers/package.json packages/modules/*/package.json); do
     npm access set mfa=publish "$name" || echo "FAILED $name"
     sleep 2
   done
   ```
