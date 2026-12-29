const {app, BrowserWindow, session} = require('electron')
const path = require('node:path')

function openWindow() {
  const win = new BrowserWindow({
    title: 'Resonance', width: 1080, height: 770, minWidth: 680, minHeight: 580,
    backgroundColor: '#151716', autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
  })
  win.webContents.setWindowOpenHandler(() => ({action: 'deny'}))
  win.webContents.on('will-navigate', e => e.preventDefault())
  win.loadFile(path.join(__dirname, 'Resonance.html'))
}
app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((wc, permission, respond) => respond(false))
  openWindow()
  app.on('activate', () => {
    if (!BrowserWindow.getAllWindows().length) openWindow()
  })
})
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
