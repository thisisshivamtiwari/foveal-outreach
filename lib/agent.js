// Talks to the AI through the Codex or Claude Code app that is already signed in on this computer.
// No API keys: it uses whatever subscription (ChatGPT Plus/Pro or Claude Pro/Max) the CLI is logged in with.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const WIN = process.platform === 'win32';

function run(cmd, args, { input = '', timeoutMs = 15 * 60 * 1000, cwd, onLine } = {}) {
  return new Promise((resolve) => {
    let out = '', err = '', done = false;
    let child;
    try {
      child = spawn(cmd, args, { cwd, shell: WIN, env: process.env });
    } catch (e) {
      return resolve({ code: -1, out: '', err: String(e) });
    }
    const timer = setTimeout(() => { if (!done) { child.kill('SIGTERM'); err += '\n[timed out]'; } }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; if (onLine) String(d).split('\n').filter(Boolean).forEach(onLine); });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { err += String(e); });
    child.on('close', (code) => { done = true; clearTimeout(timer); resolve({ code, out, err }); });
    if (input) child.stdin.write(input);
    child.stdin.end();
  });
}

export async function detectEngines() {
  const res = { codex: false, claude: false, codexLoggedIn: false, preferred: null };
  const cx = await run('codex', ['--version'], { timeoutMs: 20000 });
  if (cx.code === 0) {
    res.codex = true;
    const st = await run('codex', ['login', 'status'], { timeoutMs: 20000 });
    res.codexLoggedIn = st.code === 0 && /logged in/i.test(st.out + st.err);
  }
  const cl = await run('claude', ['--version'], { timeoutMs: 20000 });
  res.claude = cl.code === 0;
  res.preferred = res.codexLoggedIn ? 'codex' : res.claude ? 'claude' : res.codex ? 'codex' : null;
  return res;
}

export function extractJson(text) {
  if (!text) return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidates = [fenced && fenced[1], text];
  for (const c of candidates) {
    if (!c) continue;
    const s = c.indexOf('{'), e = c.lastIndexOf('}');
    if (s >= 0 && e > s) {
      try { return JSON.parse(c.slice(s, e + 1)); } catch { /* try next */ }
    }
  }
  return null;
}

/**
 * Ask the AI. engine: 'codex' | 'claude'. search: allow live web search. images: absolute paths to screenshots.
 * schemaPath: JSON schema the answer must follow (Codex enforces it; Claude is told to follow it).
 */
export async function ask({ engine, prompt, search = false, images = [], schemaPath, workDir, onLog, timeoutMs }) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'foveal-'));
  const outFile = path.join(tmp, 'answer.txt');
  try {
    if (engine === 'codex') {
      const args = [];
      if (search) args.push('--search');
      args.push('exec', '--skip-git-repo-check', '--ephemeral', '-s', 'read-only', '-o', outFile);
      if (schemaPath) args.push('--output-schema', schemaPath);
      for (const img of images) args.push('-i', img);
      args.push('-');
      onLog && onLog(`Asking Codex${search ? ' (with web search)' : ''}…`);
      const r = await run('codex', args, { input: prompt, cwd: workDir, timeoutMs, onLine: () => {} });
      const answer = fs.existsSync(outFile) ? fs.readFileSync(outFile, 'utf8') : r.out;
      if (r.code !== 0 && !answer.trim()) throw new Error(`Codex failed: ${(r.err || r.out).slice(-600)}`);
      return answer;
    }
    if (engine === 'claude') {
      let p = prompt;
      if (images.length) p += `\n\n## Screenshot files (open each with the Read tool before answering)\n${images.map((i) => '- ' + i).join('\n')}`;
      if (schemaPath) p += `\n\n## Answer format\nReply with ONLY one JSON object that follows this JSON schema, no other text:\n${fs.readFileSync(schemaPath, 'utf8')}`;
      const tools = ['Read'].concat(search ? ['WebSearch', 'WebFetch'] : []);
      onLog && onLog(`Asking Claude${search ? ' (with web search)' : ''}…`);
      const r = await run('claude', ['-p', '--output-format', 'text', '--allowedTools', tools.join(','), '--add-dir', workDir || process.cwd()], { input: p, cwd: workDir, timeoutMs });
      if (r.code !== 0 && !r.out.trim()) throw new Error(`Claude failed: ${(r.err || r.out).slice(-600)}`);
      return r.out;
    }
    throw new Error('No AI engine found. Install and sign in to Codex (or Claude Code) first — see README.');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
