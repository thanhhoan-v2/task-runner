import { execFileSync } from 'node:child_process'

function ps(pid: number, column: string): string {
  try {
    return execFileSync('ps', ['-o', `${column}=`, '-p', String(pid)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return ''
  }
}

/** PID plus start time, so a reused PID is not mistaken for the same process. */
export const processIdentity = (pid: number) => `${pid} ${ps(pid, 'lstart')}`

export const isSameProcessAlive = (identity: string) => processIdentity(Number.parseInt(identity, 10)) === identity

export function killIfCommandMentions(pid: number, text: string): void {
  if (ps(pid, 'command').includes(text)) process.kill(pid, 'SIGTERM')
}
