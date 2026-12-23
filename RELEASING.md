# Publish Propylon

Pull requests and pushes to `main` run checks. A published, stable GitHub Release also triggers publication to npm. Pushing a tag alone does not publish.

## First release

1. In [GitHub environments](https://github.com/riomar0001/propylon/settings/environments), create an environment called `npm`. Restrict deployment to release tags and add a reviewer if available.
2. Verify the package name is available to your npm account. For the first publish, add a short-lived npm granular token with publish access and 2FA bypass as the environment secret `NPM_TOKEN`. Keep it out of repository files.
3. Follow the release steps below. After success, revoke the bootstrap token and delete the secret.
4. Before the next release, configure [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) in the package settings. Select GitHub Actions, owner `riomar0001`, repository `propylon`, workflow `release.yml`, environment `npm`. Complete the first trusted publish within the activation window shown by npm.

## Release a version

1. Use the current package version for the first release. For subsequent releases run `npm version patch --no-git-tag-version` or choose the appropriate version increment. Commit both package files and merge through review.
2. Wait for checks on `main`. Create a [GitHub Release](https://github.com/riomar0001/propylon/releases/new) from that commit. Name the tag `v` followed by the exact package version, for example `v0.1.0`. Publish the release.
3. Check the [workflow run](https://github.com/riomar0001/propylon/actions/workflows/release.yml). It runs tests, builds the docs and compares the installed tarball demo with the expected output. The publish job uses that same archive.
4. Verify the published version with `npm view propylon version`. If a run fails, check whether the version already exists before retrying. Published versions cannot be overwritten.
