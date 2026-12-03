import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { access, readFile, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const installHashPath = path.join(projectRoot, 'node_modules', '.install-hash')
const packageLockPath = path.join(projectRoot, 'package-lock.json')
const packageJsonPath = path.join(process.cwd(), 'package.json')

class StartupError extends Error {
  constructor(message, fix) {
    super(message)
    this.fix = fix
  }
}

function nodeVersionIsSupported(version) {
  const [major, minor] = version.split('.').map(Number)
  return (major === 20 && minor >= 19) ||
    (major === 22 && minor >= 13) ||
    major >= 24
}

function runNpm(args, options = {}) {
  return new Promise((resolve, reject) => {
    const [command, commandArgs] = getNpmCommand(args)
    const child = spawn(command, commandArgs, {
      cwd: projectRoot,
      stdio: options.stdio ?? 'inherit',
    })

    child.once('error', () => {
      reject(new StartupError(
        'Could not run npm.',
        'Install Node.js with npm, then open a new terminal and run npm start again.',
      ))
    })
    child.once('exit', (code) => {
      if (code === 0) {
        resolve()
      } else {
        reject(new StartupError(
          `npm ${args.join(' ')} failed${code === null ? '' : ` (exit code ${code})`}.`,
          'Check the npm output above, then fix the reported install or startup issue and retry.',
        ))
      }
    })
  })
}

function getNpmCommand(args) {
  if (process.env.npm_execpath) {
    return [process.execPath, [process.env.npm_execpath, ...args]]
  }
  if (process.platform === 'win32') {
    return [process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `npm ${args.join(' ')}`]]
  }
  return ['npm', args]
}

async function fileExists(filePath) {
  try {
    await access(filePath)
    return true
  } catch (error) {
    if (error.code === 'ENOENT') return false
    throw error
  }
}

async function getPackageLockHash() {
  if (!(await fileExists(packageLockPath))) return 'no-package-lock'

  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(packageLockPath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.once('error', reject)
    stream.once('end', () => resolve(hash.digest('hex')))
  })
}

async function installIfNeeded() {
  const hasNodeModules = await fileExists(path.join(projectRoot, 'node_modules'))
  const packageLockHash = await getPackageLockHash()
  let installedHash = ''

  if (hasNodeModules && await fileExists(installHashPath)) {
    installedHash = (await readFile(installHashPath, 'utf8')).trim()
  }

  if (!hasNodeModules || installedHash !== packageLockHash) {
    console.log('Installing project dependencies...')
    if (await fileExists(packageLockPath)) {
      try {
        await runNpm(['ci'])
      } catch {
        console.log('npm ci failed; falling back to npm install.')
        await runNpm(['install'])
      }
    } else {
      await runNpm(['install'])
    }
    await writeFile(installHashPath, `${await getPackageLockHash()}\n`, 'utf8')
  }
}

function openBrowser(url) {
  const commands = {
    win32: ['cmd.exe', ['/d', '/s', '/c', `start "" "${url}"`]],
    darwin: ['open', [url]],
    linux: ['xdg-open', [url]],
  }
  const command = commands[process.platform]

  if (!command) {
    console.log('Open the URL above in your browser.')
    return
  }

  const browser = spawn(command[0], command[1], {
    cwd: projectRoot,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  })
  browser.once('error', () => {
    console.log('Could not open a browser automatically; open the URL above manually.')
  })
  browser.unref()
}

function startDevServer() {
  return new Promise((resolve, reject) => {
    const [command, commandArgs] = getNpmCommand(['run', 'dev'])
    const child = spawn(command, commandArgs, {
      cwd: projectRoot,
      stdio: ['inherit', 'pipe', 'pipe'],
    })
    let urlPrinted = false

    const printLine = (line) => {
      console.log(line)
      const cleanLine = line.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
      const match = cleanLine.match(/\bLocal:\s+(https?:\/\/\S+)/i)
      if (match && !urlPrinted) {
        urlPrinted = true
        const url = match[1].replace(/[)\]]+$/, '')
        console.log(`App is ready at ${url}`)
        console.log('Keep this terminal open while using the app.')
        openBrowser(url)
        resolve()
      }
    }

    for (const stream of [child.stdout, child.stderr]) {
      createInterface({ input: stream }).on('line', printLine)
    }

    child.once('error', () => {
      reject(new StartupError(
        'Could not start the Vite development server.',
        'Run npm install, then run npm start again.',
      ))
    })
    child.once('exit', (code) => {
      if (code !== 0) {
        reject(new StartupError(
          `The Vite development server stopped${code === null ? '' : ` (exit code ${code})`}.`,
          'Check the server output above. Confirm the Node version, then retry npm start.',
        ))
      } else if (!urlPrinted) {
        reject(new StartupError(
          'The Vite server exited before reporting its URL.',
          'Check the server output above, then retry npm start.',
        ))
      }
    })
  })
}

async function main() {
  if (!(await fileExists(packageJsonPath))) {
    throw new StartupError(
      'package.json was not found in the current folder.',
      'Change to the gatelogiq-device-governance folder, then run npm start again.',
    )
  }

  if (!nodeVersionIsSupported(process.versions.node)) {
    throw new StartupError(
      `Node.js ${process.versions.node} is not supported by this project.`,
      'Install Node.js 20.19+, 22.13+, or 24+, then run npm start again.',
    )
  }

  await installIfNeeded()
  console.log('Starting the GateLogiq development server...')
  await startDevServer()
}

main().catch((error) => {
  console.error(`\nCould not start GateLogiq: ${error.message}`)
  if (error.fix) console.error(`Fix: ${error.fix}`)
  process.exitCode = 1
})
