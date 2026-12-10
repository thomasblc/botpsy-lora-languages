// Tool-call parsing for prompts that carry the tools in their own text (the compact prompt):
// completion() gets no tools, so the SDK returns the raw answer and parses nothing. This module
// runs the SDK's own parser on that answer: parseToolCalls() of the @qvac/inference package that
// @qvac/sdk ships with (the code the SDK runs when tools are passed natively, qwen35 dialect,
// with the tool validation that drops unknown tool names). Read only, nothing is patched.
// The parser is not a public export, so it is loaded by file path, resolved from the installed SDK.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

function findParser () {
  let dir = dirname(fileURLToPath(import.meta.resolve('@qvac/sdk')))
  let sdkRoot = null
  while (dir !== dirname(dir)) {
    const pj = join(dir, 'package.json')
    if (existsSync(pj) && JSON.parse(readFileSync(pj, 'utf8')).name === '@qvac/sdk') { sdkRoot = dir; break }
    dir = dirname(dir)
  }
  if (!sdkRoot) throw new Error('could not find the @qvac/sdk package root')
  // Node resolution from the SDK root: its own node_modules first, then the parent folders.
  let d = sdkRoot
  while (d !== dirname(d)) {
    const p = join(d, 'node_modules/@qvac/inference/dist/utils/tools/parser.js')
    if (existsSync(p)) {
      const version = JSON.parse(readFileSync(join(d, 'node_modules/@qvac/inference/package.json'), 'utf8')).version
      return { path: p, version, sdkVersion: JSON.parse(readFileSync(join(sdkRoot, 'package.json'), 'utf8')).version }
    }
    d = dirname(d)
  }
  throw new Error('could not find @qvac/inference next to @qvac/sdk')
}

const found = findParser()
const { parseToolCalls } = await import(pathToFileURL(found.path).href)
export const PARSER = { what: 'parseToolCalls() of @qvac/inference (qwen35 dialect), loaded from the installed SDK', inferenceVersion: found.version, sdkVersion: found.sdkVersion }

const TOOL_CALL_BLOCK = /<tool_call>[\s\S]*?(<\/tool_call>|$)/g

// raw: the answer text. Returns { calls, errors, content } where content is the answer with the
// tool-call markup removed (what the SDK puts in contentText when it parses a call).
export function parseAnswer (raw, tools) {
  const { toolCalls, errors } = parseToolCalls(String(raw || ''), tools, 'qwen35')
  return {
    calls: toolCalls.map((c) => ({ name: c.name, arguments: c.arguments })),
    errors: errors.map((e) => `${e.code}: ${e.message}`),
    content: toolCalls.length ? String(raw).replace(TOOL_CALL_BLOCK, '').trim() : String(raw || '')
  }
}
