import { marked } from 'marked';
import { markedTerminal } from 'marked-terminal';
import chalk from 'chalk';

let width = 0;

function configure() {
  const cols = Math.max(40, (process.stdout.columns || 100) - 4);
  if (cols === width) return;
  width = cols;
  marked.setOptions({});
  marked.use(markedTerminal({
    width: cols,
    reflowText: true,
    tab: 2,
    code: chalk.hex('#E6DB74'),
    codespan: chalk.hex('#E6DB74'),
    firstHeading: chalk.hex('#4D6BFE').bold,
    heading: chalk.hex('#7B93FF').bold,
    strong: chalk.bold,
    em: chalk.italic,
    link: chalk.cyan.underline,
    href: chalk.cyan,
  }));
}

export function renderMarkdown(text) {
  configure();
  try {
    return String(marked.parse(text ?? '')).replace(/\n+$/, '');
  } catch {
    return text;
  }
}
