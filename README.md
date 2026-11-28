# .github

Organization-wide files for **9nansoft**.

- [`profile/README.md`](profile/README.md) — the profile shown at <https://github.com/9nansoft>
- [`scripts/update-activity.mjs`](scripts/update-activity.mjs) — builds the activity section and `profile/activity.svg`;
  run daily by [`.github/workflows/update-activity.yml`](.github/workflows/update-activity.yml).
  Needs the `ORG_READ_TOKEN` secret: a fine-grained token owned by 9nansoft with read access to all repositories
  (Contents: read, Metadata: read). Private repositories appear only as totals.
