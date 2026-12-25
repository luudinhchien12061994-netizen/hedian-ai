export function llmConfigured(){
  return Boolean(process.env.LLM_BASE_URL?.trim() && process.env.LLM_API_KEY?.trim());
}

function firstObject(content:unknown):Record<string,unknown>|null {
  if(typeof content!=="string" || content.length>65536)return null;
  const text=content.replace(/^\s*```(?:json)?\s*|\s*```\s*$/gi,"");
  for(let start=text.indexOf("{");start>=0;start=text.indexOf("{",start+1)){
    let depth=0,quoted=false;
    for(let i=start;i<text.length;i++){
      const ch=text[i];
      if(quoted&&ch==="\\"){i++;continue;}
      if(ch==='"')quoted=!quoted;
      if(quoted)continue;
      if(ch==="{")depth++;
      if(ch==="}"&&--depth===0){
        try{return JSON.parse(text.slice(start,i+1));}catch{break;}
      }
    }
  }
  return null;
}

export async function modelJson(http:typeof fetch,instruction:string,input:string,tool?:{name:string;description:string;parameters:Record<string,unknown>}){
  if(!llmConfigured())return null;
  try{
    const base=process.env.LLM_BASE_URL!.trim().replace(/\/$/,"");
    const model=process.env.LLM_MODEL||"default";
    const disableThinking=/deepseek/i.test(base)||/deepseek/i.test(model);
    const signal=AbortSignal.timeout(8000);
    const request=(formatted:boolean)=>http(base.endsWith("/chat/completions")?base:base+"/chat/completions",{
      method:"POST",redirect:"error",signal,
      headers:{"content-type":"application/json",authorization:`Bearer ${process.env.LLM_API_KEY}`},
      body:JSON.stringify({model,temperature:0.1,messages:[{role:"system",content:instruction},{role:"user",content:input}],
        ...(disableThinking?{thinking:{type:"disabled"}}:{}),
        ...(tool?{tools:[{type:"function",function:tool}],tool_choice:{type:"function",function:{name:tool.name}}}:formatted?{response_format:{type:"json_object"}}:{})})
    });
    let response=await request(true);
    if(!tool&&(response.status===400||response.status===422))response=await request(false);
    if(!response.ok)return null;
    const message=(await response.json() as any)?.choices?.[0]?.message;
    if(!tool)return firstObject(message?.content);
    const call=message?.tool_calls?.[0]?.function;
    return call?.name===tool.name?firstObject(call.arguments):null;
  }catch{return null;}
}
