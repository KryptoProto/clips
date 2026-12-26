# clips

The sign-in page, styles and script for clips.alyxyeen.com. The page itself is served after signing in, and nothing private is in this repo.

- `index.html`, `signin.js`, `signin.css`: the sign-in page.
- `app.js`, `style.css`: the page after signing in.
- `version.json`: the version stamp. "Check for updates" in the site menu compares it with the stamp in `index.html`.

After any change, raise the stamp in `version.json` and in the `site-version` tag in `index.html` to today's Denver date and a count, such as `2026-12-26.1`. Run `sh check-version.sh` before publishing.

The Gabarito font is under the SIL Open Font License, in `fonts/LICENSE.txt`.
