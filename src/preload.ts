import { contextBridge, ipcRenderer, webUtils } from 'electron'
const commands = new Set(
  'status guide tariff profile credentials forget settings open chooseRules preview csv dictionary classify hints plan start pause stop resume cache history restore removal remove findInn clear discard page detail search cancelSearch refreshActivities decide exportPlan save saveLog stats'.split(
    ' ',
  ),
)
contextBridge.exposeInMainWorld('desktop', {
  call: (cmd: string, data: unknown) => {
    if (!commands.has(cmd)) throw Error('Недоступная команда')
    return ipcRenderer.invoke('desktop', cmd, data)
  },
  drop: (file: File) => ipcRenderer.invoke('desktop', 'drop', webUtils.getPathForFile(file)),
  progress: (cb: (s: unknown) => void) => {
    const listener = (_: unknown, s: unknown) => cb(s)
    ipcRenderer.on('progress', listener)
    return () => ipcRenderer.removeListener('progress', listener)
  },
})
