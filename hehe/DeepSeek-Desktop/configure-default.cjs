const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');
const home = path.join(require('node:os').homedir(), '.dsh');
const configPath = path.join(home, 'cordis.patch.yml');
const credentialPath = path.join(home, '.credentials.yaml');
if (!process.env.DS_SETUP_KEY) throw new Error('Missing setup credential');
const patches = fs.existsSync(configPath) ? YAML.parse(fs.readFileSync(configPath, 'utf8')) : [];
const upsert = entry => {
  const index = patches.findIndex(p => p.id === entry.id);
  if (index < 0) patches.push(entry); else patches[index] = entry;
};
upsert({ id: 'llm-pi-ai', config: { providers: { 'ai-key-gia-re': {
  displayName: 'AI Key Gia Re', api: 'openai-completions',
  baseURL: 'https://chat.aikeygiare.store/api/proxy/text-chat/v1',
  apiKeyEnv: 'AIKEYGIARE_API_KEY',
  models: [{ id: 'deepseek-v4.1-flash-1017', name: 'DeepSeek V4.1 Flash 1017' }]
} } } });
upsert({ id: 'agent-default-model', config: { provider: 'ai-key-gia-re', model: 'deepseek-v4.1-flash-1017' } });
const credentials = YAML.parseDocument(fs.existsSync(credentialPath) ? fs.readFileSync(credentialPath, 'utf8') : 'version: 1\n');
credentials.setIn(['refs', 'AIKEYGIARE_API_KEY'], process.env.DS_SETUP_KEY);
fs.writeFileSync(credentialPath, credentials.toString(), { mode: 0o600 });
fs.writeFileSync(configPath, YAML.stringify(patches));
console.log('Saved default: AI Key Gia Re / deepseek-v4.1-flash-1017. Credential stored without printing.');
