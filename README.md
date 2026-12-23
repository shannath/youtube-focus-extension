# Focus for YouTube

A Chrome extension that removes YouTube's feeds and recommendations. You search, or you open a playlist.

## Install

1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose this folder.
4. Click the puzzle-piece icon in the toolbar and pin **Focus for YouTube**.
5. Reload any YouTube tabs that were already open.

Keep this folder where it is: Chrome loads the extension from it each time it starts.

## Use

Click the toolbar icon to turn focus mode on or off. Open YouTube tabs change straight away.

While it is on:

- **Home, Subscriptions, Gaming and other feeds** show a search box and your playlists.
- **Watch pages** have no suggested videos, end-screen tiles or info cards, and autoplay is off.
- **Playlists** still show their list and play in order.
- **Search results** leave out Shorts, mixes, promoted videos and "people also watched" rows.
- **Shorts links** open as a normal video, without the endless scroll.

## Privacy

It runs only on www.youtube.com, stores two on/off settings in your browser, and sends nothing anywhere.
Your playlists are read from your own YouTube Playlists page.

## If YouTube changes its layout

Hidden items are listed by section in `content.css`. Page and autoplay behaviour is in `content.js`.
After editing, click the reload icon on the extension's card in `chrome://extensions`.
