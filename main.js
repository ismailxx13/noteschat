const { app, BrowserWindow, session, desktopCapturer } = require('electron');
const path = require('path');
const { serverUrl } = require('./package.json');
app.whenReady().then(async () => {
  let url = serverUrl;
  if (!url) { // no hosted server set: run one inside the app (this PC only)
    process.env.DATA_DIR = path.join(app.getPath('userData'), 'data');
    process.env.HOST = '127.0.0.1';
    await require('./server.js').ready;
    url = 'http://localhost:3000';
  }
  // Screen share: shares the primary screen, with system audio on Windows
  session.defaultSession.setDisplayMediaRequestHandler((req, cb) =>
    desktopCapturer.getSources({ types: ['screen'] }).then(s => cb({ video: s[0], audio: 'loopback' })));
  const w = new BrowserWindow({ width: 1200, height: 800, autoHideMenuBar: true });
  w.loadURL(url);
});
app.on('window-all-closed', () => app.quit());
