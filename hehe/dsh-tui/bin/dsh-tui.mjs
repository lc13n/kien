#!/usr/bin/env node
import React from 'react';
import path from 'node:path';
import { render } from 'ink';
import { App } from '../src/app.mjs';

const argv = process.argv.slice(2);
const opts = { cwd: process.cwd() };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--resume' || a === '-r') opts.resume = argv[++i];
  else if (a === '--cwd' || a === '-C') opts.cwd = path.resolve(argv[++i]);
  else if (a === '--provider') opts.provider = argv[++i];
  else if (a === '--model' || a === '-m') opts.model = argv[++i];
  else if (a === '--yolo') opts.yolo = true;
  else if (a === '--help' || a === '-h') {
    console.log(`dsh-tui — terminal UI for DeepSeek Harness

Usage: dsh-tui [prompt] [options]
  -r, --resume <id>     resume a saved session
  -C, --cwd <dir>       workspace directory (default: current)
  -m, --model <id>      model id (with --provider)
      --provider <id>   provider id (default: agent-default-model in ~/.dsh/cordis.patch.yml)
      --yolo            auto-approve tool permissions
Env: DSH_BIN=<path to @deepseek-ai/dsh/lib/bin.js>`);
    process.exit(0);
  } else opts.prompt = opts.prompt ? `${opts.prompt} ${a}` : a;
}

render(React.createElement(App, { opts }), { exitOnCtrlC: false });
