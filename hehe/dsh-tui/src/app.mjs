import React, { useEffect, useReducer, useRef, useState } from 'react';
import { Box, Static, Text, useApp, useInput } from 'ink';
import TextInput from 'ink-text-input';
import Spinner from 'ink-spinner';
import chalk from 'chalk';
import { renderMarkdown } from './markdown.mjs';
import { startAgent, flattenModelOptions } from './agent.mjs';

const h = React.createElement;
const ACCENT = '#4D6BFE';
let seq = 0;
const uid = () => `i${++seq}`;

const LOGO = [
  ' ██████╗ ███████╗██╗  ██╗',
  ' ██╔══██╗██╔════╝██║  ██║',
  ' ██║  ██║███████╗███████║',
  ' ██║  ██║╚════██║██╔══██║',
  ' ██████╔╝███████║██║  ██║',
  ' ╚═════╝ ╚══════╝╚═╝  ╚═╝',
];
const GRADIENT = ['#4D6BFE', '#5A6EFE', '#6872FE', '#7676FF', '#857AFF', '#947EFF'];

const HELP = [
  ['/help', 'show this help'],
  ['/new', 'start a new session'],
  ['/sessions', 'pick a saved session to resume'],
  ['/resume <id>', 'resume a session by id'],
  ['/model', 'switch model'],
  ['/yolo', 'toggle auto-approve tool permissions'],
  ['/clear', 'clear the screen'],
  ['/exit', 'quit'],
  ['Esc / Ctrl+C', 'interrupt the running turn'],
  ['↑ / ↓', 'input history'],
];

// ---------- transcript reducer ----------
const initialTranscript = { done: [{ id: 'banner', type: 'banner' }], live: [], staticKey: 0 };

function flush(s) {
  const L = s.live;
  let i = 0;
  while (i < L.length) {
    const it = L[i];
    const settled = it.type === 'tool' ? !['pending', 'in_progress'].includes(it.status) : i < L.length - 1;
    if (!settled) break;
    i++;
  }
  return i ? { ...s, done: [...s.done, ...L.slice(0, i)], live: L.slice(i) } : s;
}

function transcript(s, a) {
  switch (a.type) {
    case 'push':
      return flush({ ...s, live: [...s.live, { id: uid(), ...a.item }] });
    case 'note':
      return { ...s, done: [...s.done, ...s.live, { id: uid(), ...a.item }], live: [] };
    case 'chunk': {
      const live = [...s.live];
      const last = live[live.length - 1];
      if (last && last.type === a.kind && a.messageId && last.messageId === a.messageId) {
        live[live.length - 1] = { ...last, text: last.text + a.text };
      } else {
        live.push({ id: uid(), type: a.kind, messageId: a.messageId, text: a.text });
      }
      return flush({ ...s, live });
    }
    case 'toolUpdate': {
      const u = a.update;
      const patch = {};
      for (const k of ['status', 'content', 'title', 'rawInput', 'rawOutput']) if (u[k] != null) patch[k] = u[k];
      const live = s.live.map(it => (it.type === 'tool' && it.toolCallId === u.toolCallId ? { ...it, ...patch } : it));
      return flush({ ...s, live });
    }
    case 'settle':
      return { ...s, done: [...s.done, ...s.live], live: [] };
    case 'clear':
      return { done: [], live: [], staticKey: s.staticKey + 1 };
    default:
      return s;
  }
}

// ---------- rendering helpers ----------
function summarizeInput(input) {
  if (!input || typeof input !== 'object') return '';
  const v = input.command ?? input.cmd ?? input.file_path ?? input.path ?? input.url ?? input.query ?? input.pattern;
  const s = typeof v === 'string' ? v : JSON.stringify(input);
  const one = s.replace(/\s+/g, ' ');
  return one.length > 90 ? one.slice(0, 89) + '…' : one;
}

function toolOutput(content) {
  if (!Array.isArray(content)) return '';
  const parts = [];
  for (const c of content) {
    if (c.type === 'content' && c.content?.type === 'text') parts.push(c.content.text);
    else if (c.type === 'diff') {
      const add = (c.newText || '').split('\n').length;
      const del = (c.oldText || '').split('\n').length;
      parts.push(`Updated ${c.path} (+${add} -${c.oldText ? del : 0})`);
    }
  }
  return parts.join('\n').replace(/\r/g, '').trimEnd();
}

function Banner({ cwd }) {
  return h(Box, { flexDirection: 'column', marginBottom: 1 },
    ...LOGO.map((line, i) => h(Text, { key: i, color: GRADIENT[i] }, line)),
    h(Text, null, ' '),
    h(Text, { bold: true }, 'Tips for getting started:'),
    h(Text, { color: 'gray' }, '1. Ask questions, edit files, or run commands.'),
    h(Text, { color: 'gray' }, '2. Be specific for the best results.'),
    h(Text, { color: 'gray' }, '3. /sessions to resume, /model to switch, /help for more.'),
    cwd ? h(Text, { color: 'gray' }, `cwd: ${cwd}`) : null,
  );
}

function Bullet({ color, children, glyph = '⏺' }) {
  return h(Box, { flexDirection: 'row' },
    h(Box, { width: 2, flexShrink: 0 }, h(Text, { color }, glyph)),
    h(Box, { flexDirection: 'column', flexGrow: 1 }, children));
}

function ToolItem({ item }) {
  const running = ['pending', 'in_progress'].includes(item.status);
  const color = running ? 'yellow' : item.status === 'failed' ? 'red' : 'green';
  const out = toolOutput(item.content);
  const lines = out ? out.split('\n') : [];
  const shown = lines.slice(0, 6);
  return h(Box, { flexDirection: 'column', marginBottom: 1 },
    h(Box, { flexDirection: 'row' },
      h(Box, { width: 2, flexShrink: 0 }, running ? h(Text, { color }, h(Spinner, { type: 'dots' })) : h(Text, { color }, '⏺')),
      h(Text, null, chalk.bold(item.title || item.kind || 'tool'), chalk.gray(`(${summarizeInput(item.rawInput)})`))),
    shown.length
      ? h(Box, { flexDirection: 'row' },
          h(Box, { width: 5, flexShrink: 0 }, h(Text, { color: 'gray' }, '  ⎿ ')),
          h(Box, { flexDirection: 'column' },
            ...shown.map((l, i) => h(Text, { key: i, color: item.status === 'failed' ? 'red' : 'gray' }, l || ' ')),
            lines.length > shown.length ? h(Text, { color: 'gray', dimColor: true }, `… +${lines.length - shown.length} lines`) : null))
      : running ? null : h(Text, { color: 'gray' }, '  ⎿  (no output)'));
}

function Item({ item, cwd }) {
  if ((item.type === 'assistant' || item.type === 'thought') && !item.text.trim()) return null;
  switch (item.type) {
    case 'banner': return h(Banner, { cwd });
    case 'user':
      return h(Box, { marginBottom: 1 }, h(Text, { color: 'gray' }, '> ', chalk.white(item.text)));
    case 'assistant':
      return h(Box, { marginBottom: 1 }, h(Bullet, { color: 'white' }, h(Text, null, renderMarkdown(item.text))));
    case 'thought': {
      const t = item.text.trim().split('\n');
      const short = t.slice(0, 4).join('\n') + (t.length > 4 ? ` … (+${t.length - 4} lines)` : '');
      return h(Box, { marginBottom: 1 }, h(Bullet, { color: 'magenta', glyph: '✻' }, h(Text, { color: 'gray', italic: true }, short)));
    }
    case 'tool': return h(ToolItem, { item });
    case 'error': return h(Box, { marginBottom: 1 }, h(Bullet, { color: 'red' }, h(Text, { color: 'red' }, item.text)));
    case 'info':
    default:
      return h(Box, { marginBottom: 1 }, h(Text, { color: 'gray' }, item.text));
  }
}

function Picker({ title, choices, onPick, onCancel, hint }) {
  const [idx, setIdx] = useState(0);
  useInput((input, key) => {
    if (key.upArrow) setIdx(i => (i - 1 + choices.length) % choices.length);
    else if (key.downArrow) setIdx(i => (i + 1) % choices.length);
    else if (key.return) onPick(choices[idx]);
    else if (key.escape) onCancel();
    else if (/^[1-9]$/.test(input) && Number(input) <= choices.length) onPick(choices[Number(input) - 1]);
  });
  const start = Math.max(0, Math.min(idx - 5, choices.length - 10));
  const view = choices.slice(start, start + 10);
  return h(Box, { flexDirection: 'column', borderStyle: 'round', borderColor: 'yellow', paddingX: 1 },
    h(Text, { bold: true, color: 'yellow' }, title),
    hint ? h(Text, { color: 'gray' }, hint) : null,
    ...view.map((c, i) => {
      const n = start + i;
      const sel = n === idx;
      return h(Text, { key: n, color: sel ? ACCENT : undefined }, `${sel ? '❯' : ' '} ${n + 1}. ${c.label}`);
    }),
    h(Text, { color: 'gray' }, '↑/↓ select · Enter confirm · Esc cancel'));
}

// ---------- main app ----------
export function App({ opts }) {
  const { exit } = useApp();
  const [tx, dispatch] = useReducer(transcript, initialTranscript);
  const [status, setStatus] = useState('booting');
  const [busy, setBusy] = useState(false);
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [input, setInput] = useState('');
  const [usage, setUsage] = useState(null);
  const [model, setModel] = useState(null);
  const [sessionId, setSessionId] = useState(null);
  const [yolo, setYolo] = useState(Boolean(opts.yolo));
  const [overlay, setOverlay] = useState(null);
  const [hint, setHint] = useState('');
  const agent = useRef(null);
  const sessionRef = useRef(null);
  const yoloRef = useRef(yolo);
  const history = useRef([]);
  const histIdx = useRef(-1);
  const lastCtrlC = useRef(0);
  const cwd = opts.cwd;

  yoloRef.current = yolo;

  const note = (text, type = 'info') => dispatch({ type: 'note', item: { type, text } });

  function onUpdate({ update: u }) {
    switch (u.sessionUpdate) {
      case 'agent_message_chunk':
        if (u.content?.type === 'text') dispatch({ type: 'chunk', kind: 'assistant', messageId: u.messageId, text: u.content.text });
        break;
      case 'agent_thought_chunk':
        if (u.content?.type === 'text') dispatch({ type: 'chunk', kind: 'thought', messageId: u.messageId, text: u.content.text });
        break;
      case 'tool_call':
        dispatch({ type: 'push', item: { type: 'tool', toolCallId: u.toolCallId, title: u.title, kind: u.kind, status: u.status || 'pending', rawInput: u.rawInput, content: u.content } });
        break;
      case 'tool_call_update':
        dispatch({ type: 'toolUpdate', update: u });
        break;
      case 'usage_update':
        setUsage({ used: u.used, size: u.size });
        break;
      case 'config_option_update':
        if (u.configOptions) setModel(flattenModelOptions(u.configOptions));
        break;
      default:
        break;
    }
  }

  function onPermission(params) {
    const options = params.options || [];
    if (yoloRef.current) {
      const allow = options.find(o => o.kind === 'allow_once') || options.find(o => o.kind?.startsWith('allow')) || options[0];
      if (allow) return Promise.resolve({ outcome: { outcome: 'selected', optionId: allow.optionId } });
    }
    return new Promise(resolve => {
      const tc = params.toolCall || {};
      setOverlay({
        title: `Allow ${tc.title || 'tool'}?`,
        hint: summarizeInput(tc.rawInput),
        choices: options.map(o => ({ value: o.optionId, label: o.name })),
        onPick: c => { setOverlay(null); resolve({ outcome: { outcome: 'selected', optionId: c.value } }); },
        onCancel: () => { setOverlay(null); resolve({ outcome: { outcome: 'cancelled' } }); },
      });
    });
  }

  async function openSession(resumeId, resumeCwd) {
    const { conn } = agent.current;
    const res = resumeId
      ? await conn.resumeSession({ sessionId: resumeId, cwd: resumeCwd || cwd, mcpServers: [] })
      : await conn.newSession({ cwd, mcpServers: [] });
    const id = resumeId || res.sessionId;
    sessionRef.current = id;
    setSessionId(id);
    setUsage(null);
    if (res?.configOptions) setModel(flattenModelOptions(res.configOptions));
    note(resumeId ? `Resumed session ${id}` : `New session ${id}`);
  }

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        agent.current = await startAgent({
          provider: opts.provider,
          model: opts.model,
          onUpdate,
          onPermission,
          onStderr: () => {},
          onExit: code => { if (alive) { setStatus('dead'); note(`DSH exited (code ${code}). /exit to quit.`, 'error'); } },
        });
        await openSession(opts.resume, opts.resumeCwd);
        if (alive) setStatus('ready');
        if (opts.prompt) {
          dispatch({ type: 'note', item: { type: 'user', text: opts.prompt } });
          runPrompt(opts.prompt);
        }
      } catch (e) {
        setStatus('error');
        note(`Failed to start DSH: ${e?.data?.details || e.message}`, 'error');
      }
    })();
    return () => { alive = false; agent.current?.child.kill(); };
  }, []);

  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [busy]);

  async function runPrompt(text) {
    const { conn } = agent.current;
    setBusy(true);
    setStartedAt(Date.now());
    setNow(Date.now());
    try {
      const r = await conn.prompt({ sessionId: sessionRef.current, prompt: [{ type: 'text', text }] });
      dispatch({ type: 'settle' });
      if (r.stopReason === 'cancelled') note('Interrupted by user', 'error');
      else if (r.stopReason && r.stopReason !== 'end_turn') note(`Stopped: ${r.stopReason}`);
    } catch (e) {
      dispatch({ type: 'settle' });
      note(`Error: ${e?.data?.details || e.message}`, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function pickSession() {
    const res = await agent.current.conn.listSessions({});
    const sessions = res.sessions || [];
    if (!sessions.length) return note('No saved sessions.');
    setOverlay({
      title: 'Resume a session',
      choices: sessions.map(s => ({
        value: s,
        label: `${(s.title || '(untitled)').slice(0, 50)}  ${chalk.gray((s.updatedAt || '').replace('T', ' ').slice(0, 16))}  ${chalk.gray(s.sessionId.slice(0, 8))}`,
      })),
      onPick: c => { setOverlay(null); dispatch({ type: 'clear' }); openSession(c.value.sessionId, c.value.cwd).catch(e => note(e.message, 'error')); },
      onCancel: () => setOverlay(null),
    });
  }

  function pickModel() {
    if (!model?.choices?.length) return note('No model options advertised by DSH.');
    setOverlay({
      title: 'Select model',
      hint: `current: ${model.current}`,
      choices: model.choices,
      onPick: async c => {
        setOverlay(null);
        try {
          const r = await agent.current.conn.setSessionConfigOption({ sessionId: sessionRef.current, configId: model.configId, value: c.value });
          if (r?.configOptions) setModel(flattenModelOptions(r.configOptions));
          note(`Model → ${c.label}`);
        } catch (e) { note(`Model switch failed: ${e?.data?.details || e.message}`, 'error'); }
      },
      onCancel: () => setOverlay(null),
    });
  }

  function quit() {
    agent.current?.child.kill();
    exit();
    if (sessionId) setTimeout(() => process.stdout.write(chalk.gray(`\nResume with: dsh-tui --resume ${sessionId}\n`)), 50);
  }

  function submit(raw) {
    const text = raw.trim();
    setInput('');
    if (!text) return;
    history.current.unshift(text);
    histIdx.current = -1;

    if (text.startsWith('/')) {
      const [cmd, ...rest] = text.split(/\s+/);
      switch (cmd) {
        case '/help':
          return note(HELP.map(([k, v]) => `  ${chalk.hex(ACCENT)(k.padEnd(14))} ${v}`).join('\n'));
        case '/exit': case '/quit': return quit();
        case '/clear':
          process.stdout.write('\x1b[2J\x1b[3J\x1b[H');
          return dispatch({ type: 'clear' });
        case '/yolo':
          setYolo(v => !v);
          return note(`Auto-approve ${!yolo ? 'ON — tool calls run without asking' : 'OFF'}`);
        case '/new':
          if (busy) return note('Busy — interrupt first (Esc).');
          dispatch({ type: 'clear' });
          return openSession().catch(e => note(e.message, 'error'));
        case '/sessions':
          if (busy) return note('Busy — interrupt first (Esc).');
          return pickSession().catch(e => note(e.message, 'error'));
        case '/resume':
          if (!rest[0]) return pickSession().catch(e => note(e.message, 'error'));
          dispatch({ type: 'clear' });
          return openSession(rest[0]).catch(e => note(e?.data?.details || e.message, 'error'));
        case '/model': return pickModel();
        default:
          if (status !== 'ready' || busy) return note(`Unknown command ${cmd}`);
      }
    }
    if (status !== 'ready') return note('DSH is not ready yet.');
    if (busy) return note('Still working — wait or press Esc to interrupt.');
    dispatch({ type: 'note', item: { type: 'user', text } });
    runPrompt(text);
  }

  useInput((ch, key) => {
    if (key.ctrl && ch === 'c') {
      if (busy) { agent.current.conn.cancel({ sessionId: sessionRef.current }); return; }
      if (Date.now() - lastCtrlC.current < 1500) return quit();
      lastCtrlC.current = Date.now();
      setHint('Press Ctrl+C again to exit');
      setTimeout(() => setHint(''), 1500);
      return;
    }
    if (overlay) return;
    if (key.escape && busy) { agent.current.conn.cancel({ sessionId: sessionRef.current }); return; }
    if (key.upArrow && history.current.length) {
      histIdx.current = Math.min(histIdx.current + 1, history.current.length - 1);
      setInput(history.current[histIdx.current]);
    } else if (key.downArrow) {
      histIdx.current = Math.max(histIdx.current - 1, -1);
      setInput(histIdx.current < 0 ? '' : history.current[histIdx.current]);
    }
  });

  const elapsed = Math.max(0, Math.round((now - startedAt) / 1000));
  const ctx = usage ? `${(usage.used / 1000).toFixed(1)}k/${usage.size >= 1e6 ? usage.size / 1e6 + 'M' : Math.round(usage.size / 1000) + 'k'} (${Math.round((usage.used / usage.size) * 100)}%)` : '—';

  return h(Box, { flexDirection: 'column' },
    h(Static, { key: tx.staticKey, items: tx.done }, item => h(Item, { key: item.id, item, cwd })),
    ...tx.live.map(item => h(Item, { key: item.id, item, cwd })),
    status === 'booting'
      ? h(Text, { color: ACCENT }, h(Spinner, { type: 'dots' }), ' Starting DeepSeek Harness…')
      : null,
    busy && !overlay
      ? h(Box, { marginBottom: 1 }, h(Text, { color: '#FF9F43' }, h(Spinner, { type: 'star' }), ` Working… `, chalk.gray(`(${elapsed}s · esc to interrupt)`)))
      : null,
    overlay ? h(Picker, { ...overlay, key: overlay.title }) : null,
    !overlay
      ? h(Box, { borderStyle: 'round', borderColor: busy ? 'gray' : ACCENT, paddingX: 1 },
          h(Text, { color: ACCENT }, '❯ '),
          h(TextInput, { value: input, onChange: setInput, onSubmit: submit, placeholder: busy ? 'working…' : 'Ask anything, or /help', focus: !overlay }))
      : null,
    h(Box, { justifyContent: 'space-between', paddingX: 1 },
      h(Text, { color: 'gray' },
        chalk.hex(ACCENT)('⏺ '), model?.current || '…',
        `  ·  ctx ${ctx}`,
        sessionId ? `  ·  ${sessionId.slice(0, 8)}` : '',
        yolo ? chalk.yellow('  ·  auto-approve') : ''),
      h(Text, { color: 'gray' }, hint || '/help')),
  );
}
