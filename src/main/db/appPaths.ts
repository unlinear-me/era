import path from 'path'
import { app } from 'electron'

// A build from source keeps its data apart from an installed era. Imported first by the main
// entry, because other modules (the logger) resolve userData as soon as they load.
if (!app.isPackaged) {
  app.setPath('userData', path.join(app.getPath('appData'), 'era (dev)'))
}
