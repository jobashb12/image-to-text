# Image to Text

Turns pictures and screenshots into text you can copy. It is free, needs no account or AI service, and images never leave the visitor's device: all reading happens in the browser.

Built with Next.js (App Router), React and Tesseract.js.

## Run it on your computer

Needs Node 20.9 or newer.

```
npm install
npm run dev
```

Open http://localhost:3000. On a phone on the same Wi-Fi, open the `Network` address shown in the terminal. For the faster production version, use `npm run build` and then `npm start`.

## Put it on Vercel

The app has no server code, database or environment variables. Import the repository in Vercel and keep the default settings, or run `npx vercel` in this folder.

The first visit downloads about 9 MB (engine and English), and about 19 MB more when an image needs the careful engine. Urdu adds up to 9 MB. Browsers keep these files for a week.

## Use

- Drop images anywhere on the page, press Ctrl+V, or choose files. Several at once is fine.
- Reads English and Urdu. "Detect automatically" suits most images; picking the exact language is more reliable and often faster.
- Sideways and upside-down images are turned upright automatically.
- Words the reader was unsure of are listed under the text. Press one to find it.

## Accuracy

Clear printed text, screenshots and subtitles read best. Handwriting, blur and decorative fonts will have mistakes. Urdu in Naskh-style fonts reads well, but Nastaliq (the usual newspaper and book style) was only about 80% correct in testing. Check symbols in copied code, above all `` ` ``, `!`, `_`, `|` and `l`/`1`.

## Files

- `lib/ocr.js`: image clean-up and reading. A quick model looks first; a slower, careful one reads anything the quick one is unsure of
- `lib/store.ts`: the list of images and the reading queue
- `components/`: the page
- `app/version/`: lets an open tab notice that a newer version is live
- `public/vendor/`: Tesseract.js 7 and its language files: `lang/` (careful) and `lang-fast/` (quick). Apache 2.0
- `next.config.ts`: security and caching headers
