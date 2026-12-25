import { spawnSync } from 'node:child_process'
import electron from 'electron'

// Терминал редактора может запускать Electron в режиме Node.js без окна.
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const child = spawnSync(electron, ['.', ...process.argv.slice(2)], { env, stdio: 'inherit' })
if (child.error) throw child.error
process.exitCode = child.status ?? 1
