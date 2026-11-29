(async()=>{
 const fs=require('fs'),YAML=require('yaml');
 const key=YAML.parse(fs.readFileSync('C:/Users/lc13n/.dsh/.credentials.yaml','utf8')).refs.AIKEYGIARE_API_KEY;
 const {stream}=await import('./node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js');
 const model={id:'deepseek-v4.1-flash-1017',name:'DeepSeek Flash',api:'openai-completions',provider:'ai-key-gia-re',baseUrl:'https://chat.aikeygiare.store/api/proxy/text-chat/v1',reasoning:false,input:['text'],contextWindow:1000000,maxTokens:8192,cost:{input:0,output:0,cacheRead:0,cacheWrite:0},compat:{maxTokensField:'max_tokens',supportsDeveloperRole:false,supportsStore:false,requiresReasoningContentOnAssistantMessages:true}};
 const context={systemPrompt:'You are a helpful assistant.',messages:[{role:'user',content:'hello',timestamp:Date.now()}]};
 for(let turn=1;turn<=2;turn++){
  const r=await stream(model,context,{apiKey:key,maxTokens:8192}).result();
  console.log(JSON.stringify({turn,stopReason:r.stopReason,blocks:r.content.map(b=>b.type),textLength:r.content.filter(b=>b.type==='text').reduce((n,b)=>n+b.text.length,0),error:r.errorMessage}));
  if(!r.content.some(b=>b.type==='text'))throw Error('No text returned');
  context.messages.push(r,{role:'user',content:'Dung tieng Viet cho toi nhe.',timestamp:Date.now()});
 }
})().catch(e=>{console.log(e.message);process.exitCode=1;});
