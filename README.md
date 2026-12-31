# You I could not save, walk with me

Companion gallery for the exhibition [You I could not save, walk with me](https://youicouldnotsavewalkwithme.org/): every photograph with its caption in English and Malayalam, and a camera scanner that recognises the photographs on the wall.

A static site built with [Hugo](https://gohugo.io/).

## Where things are

| To change | Edit |
| --- | --- |
| Captions, and the order of the photographs | the Google Sheet, then `npm run sync` |
| Which event the site shows | `config.sheet` in `package.json` |
| Spelling fixes to the English captions | `data/corrections.yaml` |
| Home page heading and scanner text | `content/_index.md`, `content/scan.md` |
| Site title, description, footer links, opening photograph | `hugo.yaml` |
| Layout and styles | `layouts/`, `assets/css/main.css` |

## The Google Sheet

Each tab of the exhibition's Google Sheet is one event, with one row per photograph in the order they hang. The site uses three columns: `file_id` (the photograph's Google Drive link), `english_description` and `malayalam_description`.

To show a new event, or pick up changes to the current one:

1. For a new event, open its tab and copy the address, ending in `gid=…`, into `config.sheet` in `package.json`.
2. Run `npm run sync`. It downloads any new photographs to `assets/photos/`, saves the tab as `assets/photos.csv`, and lists rows without a caption. If something is wrong it says which row, and leaves the site's data as it was.
3. Check the site with `npm run dev`, then commit and push.

The sheet and its photographs must be shared as "Anyone with the link". Hugo makes the pages from `assets/photos.csv` (`content/photos/_content.gotmpl`), so the published site never depends on Google. Don't edit that file by hand: the next sync replaces it. Photographs are saved under their Drive id, so to replace one, upload it as a new file and change its link in the sheet.

## Run it

Needs Node and Hugo (the version in `.hvm`).

    npm install
    npm run dev

## Publish

Pushing to `main` builds and publishes the site through GitHub Actions. In the repository, Settings → Pages → Source must be "GitHub Actions".

## The scanner

`/scan/` works on its own, so a QR code at the venue can point straight to it. Browsers only allow the camera over HTTPS (or on localhost).

- `tools/index-photos.mjs` finds distinctive points in every photograph and writes an index (about 2.5 MB). `npm run dev` and the deploy workflow run it for you.
- The phone finds the same kind of points in the camera view, and accepts a photograph only when enough of them line up as one flat picture at the centre of the square (`assets/js/features.js`). Camera images never leave the phone.
- `SURE` and `LIKELY` in `assets/js/scan-worker.js` set how much agreement is needed. Raise them if wrong captions appear; lower them if photographs are hard to pick up.
- Where the same photograph hangs twice with different captions, the scanner shows the longer one.
