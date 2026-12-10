// Small helpers shared by the scripts: model path, CLI flags, memory sampling.
import { execSync } from 'node:child_process'
import { homedir } from 'node:os'

// BotPsy-0.8B Q8_0 (qwen35), from https://huggingface.co/qvac/BotPsy-0.8B-GGUFs
// Override with BOTPSY_GGUF=/path/to/botpsy-0.8b-q8_0.gguf
export const MODEL_PATH = process.env.BOTPSY_GGUF ||
  `${homedir()}/.qvac/models/f3560e7c7d301dc6_botpsy-0.8b-q8_0.gguf`

export function arg (name, fallback) {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback
}
export const flag = (name) => process.argv.includes(`--${name}`)

export const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)

// Resident memory of this process and every child (the SDK runs the engine in a
// worker process), in GB.
export function treeRssGB () {
  const rows = execSync('ps -A -o pid=,ppid=,rss=').toString().trim().split('\n')
    .map((l) => l.trim().split(/\s+/).map(Number))
  const kids = new Map()
  for (const [pid, ppid] of rows) { if (!kids.has(ppid)) kids.set(ppid, []); kids.get(ppid).push(pid) }
  const rss = new Map(rows.map(([pid, , r]) => [pid, r]))
  let total = 0; const stack = [process.pid]
  while (stack.length) { const p = stack.pop(); total += rss.get(p) || 0; for (const c of kids.get(p) || []) stack.push(c) }
  return total / 1048576
}

export function swapGB () {
  const m = execSync('sysctl -n vm.swapusage').toString().match(/used = ([\d.]+)M/)
  return m ? Number(m[1]) / 1024 : 0
}

// Samples the process tree every 2 s and keeps the peak.
export function memorySampler () {
  const swap0 = swapGB()
  const s = { peakRssGB: 0, peakSwapAddedGB: 0 }
  const tick = () => {
    try {
      s.peakRssGB = Math.max(s.peakRssGB, treeRssGB())
      s.peakSwapAddedGB = Math.max(s.peakSwapAddedGB, swapGB() - swap0)
    } catch {}
  }
  tick()
  const timer = setInterval(tick, 2000)
  return { stats: s, stop: () => { clearInterval(timer); tick(); return s } }
}
