const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');
const file = path.join(require('node:os').homedir(), '.dsh', 'cordis.patch.yml');
const patches = YAML.parse(fs.readFileSync(file, 'utf8'));
function upsert(entry) {
  const i = patches.findIndex(p => p.id === entry.id);
  if (i < 0) patches.push(entry); else patches[i] = entry;
}
for (const id of ['llm-deepseek', 'llm-deepseek-account', 'web-search-deepseek', 'web-deepseek-api']) {
  upsert({ id, disabled: true });
}
upsert({ id: 'session-title-llm', config: {
  targetWords: 5, targetCjkCharacters: 10, maxInputBytes: 4096,
  maxOutputTokens: 4096, timeoutMs: 60000,
  provider: 'ai-key-gia-re', model: 'deepseek-v4.1-flash-1017'
} });
fs.writeFileSync(file, YAML.stringify(patches));
console.log('Disabled official chat and search routes; title model uses AI Key Gia Re.');
