# MemsAlbum

MemsAlbum is a browser-based photo album maker. Create an album with custom front and back covers, 10 photo pages and 20 captioned photo slots. Choose Classic, Digi cam, Photobooth or Polaroid to change the cover and photo treatments.

## GitHub Pages preview

[Open the MemsAlbum guest preview](https://ndozer.github.io/album-maker-website/). You can add photos, edit covers, try all four styles and [compare upgrade packs](https://ndozer.github.io/album-maker-website/upgrade.html). For sign-in and saved albums, run the full app below. The preview keeps edits in the current tab.

## Run locally

Requires Node.js 24 or newer. No package installation is needed.

```sh
git clone https://github.com/Ndozer/album-maker-website.git
cd album-maker-website
npm start
```

Open [Album Maker](http://localhost:8000/album.html). Use the on-screen arrows, page picker, arrow keys or a horizontal swipe to turn pages.

## Save albums in Memory Bank

You can edit an album as a guest. Create an account or sign in to save it to your private Memory Bank, where you can reopen or delete albums and manage your account.

The server stores accounts and albums in `data/albums.sqlite` by default. Set `ALBUM_DB` to use a different database file. Use persistent storage for the database when you deploy. The local `.env` file and default database directory are excluded from Git.

## Enable Google sign-in

Create a Google OAuth web application and add the exact authorized redirect URI `http://localhost:8000/api/google/callback` for local development. Copy `.env.example` to `.env` and set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Restart the server. For a deployed app, set `APP_ORIGIN` to your public HTTPS origin and register that origin's `/api/google/callback` URI in Google Cloud. The server listens on localhost by default. Set `BIND_HOST` and `PORT` to suit your hosting setup.

Google and email/password accounts are separate. When an email/password account already exists for a Google email address, use the existing password to sign in. Email/password accounts can change their password while signed in. This project has no email delivery for address verification or password recovery.

## Deploy the full app

[Deploy MemsAlbum to Render](https://render.com/deploy?repo=https%3A%2F%2Fgithub.com%2FNdozer%2Falbum-maker-website) opens the deployment setup in your Render account. Review the cost before creating the service. The Blueprint uses a paid web service and a 1 GB persistent disk so accounts and albums survive restarts and deploys.

Open the URL shown in your Render dashboard after the service is live. Email/password sign-in works once the server is running. To enable Google sign-in, register that URL's `/api/google/callback` in Google Cloud and add the client ID and secret in Render's environment settings.

## Upgrades

The upgrade page previews the original one-time £2 and £4 page packs. A payment provider and page-pack fulfillment still need to be configured before enabling purchases.

## Tests

```sh
npm test
```

The tests exercise signup and login validation, password storage, session rotation and expiration, cross-origin protection, login rate limiting, password changes, private album access and the Google callback with a mocked provider.
