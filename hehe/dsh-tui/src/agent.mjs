import { spawn } from 'node:child_process';
import { Readable, Writable } from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import yaml from 'js-yaml';
import * as acp from '@agentclientprotocol/sdk';

const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');

export function findDshBin() {
  if (process.env.DSH_BIN && fs.existsSync(process.env.DSH_BIN)) return process.env.DSH_BIN;
  const npx = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'npm-cache', '_npx');
  const candidates = [];
  if (fs.existsSync(npx)) {
    for (const dir of fs.readdirSync(npx)) {
      const bin = path.join(npx, dir, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
      if (fs.existsSync(bin)) candidates.push({ bin, mtime: fs.statSync(bin).mtimeMs });
    }
  }
  candidates.sort((a, b) => b.mtime - a.mtime);
  if (candidates[0]) return candidates[0].bin;
  throw new Error('Cannot find DSH. Run `npx @deepseek-ai/dsh web` once, or set DSH_BIN to .../@deepseek-ai/dsh/lib/bin.js');
}

// The acp profile hardcodes provider deepseek-official; reuse the user's global default instead.
export function readDefaultModel() {
  try {
    const entries = yaml.load(fs.readFileSync(path.join(DSH_HOME, 'cordis.patch.yml'), 'utf8')) || [];
    const hit = entries.find(e => e && e.id === 'agent-default-model' && e.config);
    if (hit?.config.provider && hit?.config.model) return { provider: hit.config.provider, model: hit.config.model };
  } catch {}
  return null;
}

function writeOverlay(selection) {
  const file = path.join(os.tmpdir(), `dsh-tui-overlay-${process.pid}.yml`);
  fs.writeFileSync(file, yaml.dump([{ id: 'acp', config: selection }]));
  return file;
}

export async function startAgent({ onUpdate, onPermission, onStderr, onExit, provider, model }) {
  const bin = findDshBin();
  const selection = provider && model ? { provider, model } : readDefaultModel();
  const args = [bin, '--profile', 'acp'];
  let overlay;
  if (selection) { overlay = writeOverlay(selection); args.push('--patch', overlay); }

  const child = spawn(process.execPath, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const logFile = path.join(os.tmpdir(), 'dsh-tui.log');
  const log = fs.createWriteStream(logFile, { flags: 'w' });
  child.stderr.on('data', d => { log.write(d); onStderr?.(d.toString()); });
  child.on('exit', code => { if (overlay) fs.rmSync(overlay, { force: true }); onExit?.(code); });

  const stream = acp.ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout));
  const conn = new acp.ClientSideConnection(() => ({
    async sessionUpdate(params) { onUpdate(params); },
    async requestPermission(params) { return onPermission(params); },
  }), stream);

  const init = await conn.initialize({ protocolVersion: acp.PROTOCOL_VERSION, clientCapabilities: {} });
  return { conn, child, init, bin, selection, logFile };
}

export function flattenModelOptions(configOptions = []) {
  const opt = configOptions.find(o => o.id === 'model' || o.category === 'model');
  if (!opt) return { current: null, choices: [] };
  const choices = [];
  for (const o of opt.options || []) {
    if (Array.isArray(o.options)) for (const c of o.options) choices.push({ value: c.value, label: `${c.name}  (${o.name || o.group})` });
    else choices.push({ value: o.value, label: o.name });
  }
  const cur = choices.find(c => c.value === opt.currentValue);
  return { configId: opt.id, current: cur?.label.split('  (')[0] ?? String(opt.currentValue), currentValue: opt.currentValue, choices };
}
