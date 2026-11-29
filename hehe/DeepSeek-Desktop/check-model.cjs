(async () => {
 const fs=require('fs'),YAML=require('yaml');
 const key=YAML.parse(fs.readFileSync('C:/Users/lc13n/.dsh/.credentials.yaml','utf8')).refs.AIKEYGIARE_API_KEY;
 const {stream}=await import('./node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js');
 const model={id:'deepseek-v4.1-flash-1017',name:'DeepSeek Flash',api:'openai-completions',provider:'ai-key-gia-re',baseUrl:'https://chat.aikeygiare.store/api/proxy/text-chat/v1',reasoning:false,input:['text'],contextWindow:1000000,maxTokens:128000,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}};
 for(const compat of [undefined,{maxTokensField:'max_tokens',supportsDeveloperRole:false,supportsStore:false,requiresReasoningContentOnAssistantMessages:true}]) {
  const s=stream({...model,compat},{systemPrompt:'You are a helpful assistant.',messages:[{role:'user',content:'Reply hello briefly.',timestamp:Date.now()}]},{apiKey:key,maxTokens:1024});
  const r=await s.result();
  console.log(JSON.stringify({compat:!!compat,stopReason:r.stopReason,blocks:r.content.map(b=>b.type),error:r.errorMessage}));
 }
})().catch(e=>{console.log(e.message);process.exitCode=1;});
