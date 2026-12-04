# Album Maker Website

A small browser-based photo album creator. Choose photos from your device, flip through the album, and add text to the front and back covers. The repository also includes login, sign-up, and upgrade-plan demo pages.

## Run locally

This is a static website; it does not require Python, Node.js, a build step, or a backend. Use a local HTTP server rather than opening the page directly with `file://`, so the scripts and browser features load consistently.

### Option 1: Python

1. Install Python 3 if it is not already available.
2. Clone the repository and enter its folder:

   ```bash
   git clone https://github.com/Ndozer/album-maker-website.git
   cd album-maker-website
   ```

3. Start a local server:

   ```bash
   python -m http.server 8000
   ```

   On some systems, use `python3 -m http.server 8000` instead.
4. Open [http://localhost:8000/album.html](http://localhost:8000/album.html) in a modern browser.
5. Stop the server with `Ctrl+C` in the terminal when you are done.

### Option 2: Visual Studio Code

1. Open the repository folder in Visual Studio Code.
2. Install the **Live Server** extension if needed.
3. Right-click `album.html` and select **Open with Live Server**.

## Use the album

- Select a photo slot to choose an image from your device. Images are previewed in the page; they are not uploaded or saved to a server.
- Click or drag the pages to turn them. The left and right arrow keys also navigate pages.
- Enter front- and back-cover text in the two fields below the album, then choose **Edit**.
- Use **Login** and **Upgrade** to open the corresponding demo pages.

## Dependencies and limitations

The page-flip effect uses jQuery and Turn.js, loaded from public CDNs when `album.html` runs. An internet connection is needed for those libraries and the Poppins font. The sign-in forms do not authenticate users, and the upgrade/payment buttons are demonstrations only; no account or payment service is configured.
