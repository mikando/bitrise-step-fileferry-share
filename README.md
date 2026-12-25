# Share a build artifact with FileFerry

Give a QA tester an expiring link to an APK, IPA, test report or archive without inviting them to your Bitrise workspace. The Step uploads a single file in chunks, checks SHA-256 with FileFerry and exports `FILEFERRY_DOWNLOAD_URL` for the next Step.

## Share an Android build

1. In a [FileFerry client](https://fileferry.tinysmartapps.com/), open **Settings → Upload token** and copy your token.
2. Add it to **Bitrise Secrets** as `FILEFERRY_TOKEN`. Keep it unavailable to untrusted pull requests.
3. Choose a Linux or macOS stack with Bash and Node.js 22 or later. Add this entry under `steps` after the Android build that produces your APK.

```yaml
- git::https://github.com/mikando/bitrise-step-fileferry-share.git@1.0.0:
    inputs:
      - file_path: "$BITRISE_APK_PATH"
      - keep_for_days: "7"
```

For an iOS build, use `$BITRISE_IPA_PATH`. A download link does not change signing or device provisioning requirements. For multiple files, create an archive first.

## Inputs

| Input | Default | Use |
| --- | --- | --- |
| `file_path` | Required | One non-empty file. Relative paths resolve under `BITRISE_SOURCE_DIR` or the current working directory. Absolute paths must be inside the source or deploy directory. |
| `upload_token` | `$FILEFERRY_TOKEN` | FileFerry upload token from Bitrise Secrets. |
| `keep_for_days` | `1` | Whole days from 1 through 365. |
| `download_password` | Empty | Set to a separate Bitrise Secret for password protection. An empty value shares without a password. |
| `direct_download` | `false` | Set to `true` to request a direct download. |
| `logo_url` | Empty | Public HTTPS address of your logo. |

## Use the link

Map `$FILEFERRY_DOWNLOAD_URL` into a later notification Step for the intended recipients. The link is marked sensitive. Avoid printing it or putting it into public build summaries. Send the password separately if you enable protection.

A new upload consumes FileFerry credits. Use the same FileFerry account to check your balance and manage links. If a build stops after uploading, check **Shared files** before retrying.

## Run the example

The [sample workflow](bitrise.yml) packages a small Android test report, shares it for one day and verifies that the next Step receives the URL. The first two commands run without a token.

```sh
bitrise run audit-this-step
bitrise run test
# With FILEFERRY_TOKEN in your local .bitrise.secrets.yml
bitrise run share-qa-bundle --secret-filtering
```

The local workflow uses Bitrise CLI, Bash, Git, rsync, tar and Node.js 22 or later. Run `node --test tests/*.test.mjs` for the uploader tests alone. No npm installation is needed.

[Report an issue](https://github.com/mikando/bitrise-step-fileferry-share/issues) · [MIT license](LICENSE)
