const fs = require('node:fs');
const root = 'C:/kien/tools/deepseek-harness/packages/llm/llm-pi-ai/';
const changes = [
 ['src/adapter.ts', '        ...options.maxTokens === undefined ? {} : { maxTokens: options.maxTokens },', `        ...options.maxTokens === undefined ? {} : { maxTokens: options.maxTokens },
        // Local relay policy: let the server choose its output limit.
        ...options.provider !== 'aikeygiare' || model.api !== 'openai-completions' ? {} : {
          onPayload: (payload: unknown) => {
            const body = { ...payload as Record<string, unknown> }
            delete body.max_tokens
            delete body.max_completion_tokens
            delete body.max_output_tokens
            return body
          },
        },`],
 ['lib/index.js', '\t\t\t\t\t...options.maxTokens === void 0 ? {} : { maxTokens: options.maxTokens },', `\t\t\t\t\t...options.maxTokens === void 0 ? {} : { maxTokens: options.maxTokens },
                    // Local relay policy: let the server choose its output limit.
                    ...options.provider !== 'aikeygiare' || model.api !== 'openai-completions' ? {} : {
                        onPayload: (payload) => {
                            const body = { ...payload };
                            delete body.max_tokens;
                            delete body.max_completion_tokens;
                            delete body.max_output_tokens;
                            return body;
                        },
                    },`]
];
for (const [file, before] of changes) {
 const text = fs.readFileSync(root + file, 'utf8');
 if (text.split(before).length !== 2) throw new Error('Expected one anchor in ' + file);
}
for (const [file, before, after] of changes) {
 const target = root + file;
 fs.copyFileSync(target, target + '.before-unlimited-output.bak', fs.constants.COPYFILE_EXCL);
 fs.writeFileSync(target, fs.readFileSync(target, 'utf8').replace(before, after));
 console.log('Patched ' + file);
}
