// OFFHOUSE AI Studio 0.3 — Cloudflare Worker
// Configure REPLICATE_API_TOKEN e STUDIO_PASSWORD em Settings > Variables and Secrets (Secret).
const ALLOWED_ORIGIN = "https://augustodmb.github.io";
const VERSION = "0.4.0";
const CLARITY_VERSION = "dfad41707589d68ecdccd1dfa600d55a208f9310748e44bfe35b4a6291453d5e";
function cors() {return {"Access-Control-Allow-Origin":ALLOWED_ORIGIN,"Access-Control-Allow-Methods":"GET, POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type, Authorization","Vary":"Origin","Cache-Control":"no-store"};}
function json(payload,status=200){return new Response(JSON.stringify(payload),{status,headers:{"Content-Type":"application/json; charset=utf-8",...cors()}});}
function safeError(e){return typeof e==="string"?e:JSON.stringify(e);}
export default {
 async fetch(request,env){
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors()});
  if(request.method==="GET")return json({service:"OFFHOUSE AI Studio / ENHANCER",version:VERSION,configured:!!(env.REPLICATE_API_TOKEN&&env.STUDIO_PASSWORD)});
  if(request.method!=="POST")return json({error:"Método não permitido"},405);
  if(!env.STUDIO_PASSWORD)return json({error:"Configure REPLICATE_API_TOKEN e STUDIO_PASSWORD como Secrets no Worker."},503);
  if(request.headers.get("Authorization")!=="Bearer "+env.STUDIO_PASSWORD)return json({error:"Senha do Studio inválida."},401);
  try{
   const body=await request.json();
   if(body.action==="status")return json({ok:true,version:VERSION,enhancer:true,providers:{replicate:!!env.REPLICATE_API_TOKEN,openai:!!env.OPENAI_API_KEY,gemini:!!env.GEMINI_API_KEY}});
   if(body.action==="download"){
    const url=new URL(body.url);
    if(url.protocol!=="https:" || !(url.hostname==="replicate.delivery"||url.hostname.endsWith(".replicate.delivery")||url.hostname==="replicate.com"||url.hostname.endsWith(".replicate.com")))
     return json({error:"Domínio da imagem não permitido."},400);
    const upstream=await fetch(url.href,{redirect:"follow"});
    if(!upstream.ok)return json({error:"Falha ao obter imagem da Replicate: "+upstream.status},502);
    const ct=upstream.headers.get("Content-Type")||"image/png";
    if(!ct.startsWith("image/")&&!ct.startsWith("application/octet-stream"))return json({error:"Resposta não é uma imagem."},502);
    return new Response(upstream.body,{status:200,headers:{...cors(),"Content-Type":ct}});
   }
   if(body.action==="enhance" && ["openai","gemini"].includes(body.provider)){
    const match=typeof body.image==="string"&&body.image.length<=12000000&&body.image.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
    if(!match)return json({error:"Imagem inválida."},400);
    const prompt="Enhance the supplied architectural image. Preserve geometry, composition, camera, materials and object positions. Improve realistic lighting and fine textures without redesign. "+String(body.prompt||"").slice(0,2000);
    let r, data, encoded, mime="image/png";
    if(body.provider==="openai"){
      if(!env.OPENAI_API_KEY)return json({error:"Configure OPENAI_API_KEY no Worker."},503);
      const bytes=Uint8Array.from(atob(match[2]),c=>c.charCodeAt(0));
      const form=new FormData();form.append("model",env.OPENAI_IMAGE_MODEL||"gpt-image-2");form.append("image",new Blob([bytes],{type:"image/"+match[1]}),"source."+match[1]);form.append("prompt",prompt);form.append("size","auto");
      r=await fetch("https://api.openai.com/v1/images/edits",{method:"POST",headers:{Authorization:"Bearer "+env.OPENAI_API_KEY},body:form});
      data=await r.json();encoded=data.data?.[0]?.b64_json;
    }else{
      if(!env.GEMINI_API_KEY)return json({error:"Configure GEMINI_API_KEY no Worker."},503);
      r=await fetch("https://generativelanguage.googleapis.com/v1beta/interactions",{method:"POST",headers:{"x-goog-api-key":env.GEMINI_API_KEY,"Content-Type":"application/json"},body:JSON.stringify({model:env.GEMINI_IMAGE_MODEL||"gemini-3.1-flash-image",input:[{type:"text",text:prompt},{type:"image",data:match[2],mime_type:"image/"+match[1]}]})});
      data=await r.json();const part=data.steps?.flatMap(s=>s.content||[]).find(p=>p.type==="image"&&p.data);encoded=part?.data;mime=part?.mime_type||mime;
    }
    if(!r.ok)return json({error:data.error?.message||"Erro do provedor HTTP "+r.status},502);
    if(!encoded)return json({error:"Provedor não retornou imagem."},502);
    return json({status:"succeeded",inlineImage:"data:"+mime+";base64,"+encoded});
   }
   if(!env.REPLICATE_API_TOKEN)return json({error:"Configure REPLICATE_API_TOKEN no Worker."},503);
   const headers={"Authorization":"Bearer "+env.REPLICATE_API_TOKEN,"Content-Type":"application/json"};
   let endpoint="",method="GET",payload=null;
   if(body.action==="poll"){
    if(typeof body.id!=="string"||!/^[a-zA-Z0-9_-]{8,80}$/.test(body.id))return json({error:"ID de processamento inválido."},400);
    endpoint="https://api.replicate.com/v1/predictions/"+body.id;
   }else if(body.action==="enhance"){
    if(typeof body.image!=="string"||!/^data:image\/(jpeg|png|webp);base64,/.test(body.image)||body.image.length>12000000)
     return json({error:"Envie uma imagem JPEG, PNG ou WEBP até cerca de 8 MB."},400);
    const engine=["precision","texture","realistic"].includes(body.engine)?body.engine:"precision";
    const scale=[2,4].includes(Number(body.scale))?Number(body.scale):2;
    const creativity=Math.min(1,Math.max(0,Number(body.creativity)||0));
    const resemblance=Math.min(1.6,Math.max(0.3,Number(body.resemblance)||0.8));
    method="POST";
    if(engine==="precision"){
      endpoint="https://api.replicate.com/v1/models/nightmareai/real-esrgan/predictions";
      payload={input:{image:body.image,scale,face_enhance:false}};
    }else{
      endpoint="https://api.replicate.com/v1/predictions";
      const prompt=typeof body.prompt==="string"?body.prompt.slice(0,2000):"";
      const base=engine==="realistic"?
       "Ultra photorealistic architectural photography. Natural lighting, physically accurate materials, realistic subtle reflections, finely detailed textures. Preserve architectural layout, geometry, perspective, proportions, windows and furniture.":
       "Architectural material detail enhancement. Fine wood grain, stone, fabric, vegetation and concrete microtextures. Natural believable materials. Preserve all original architecture, layout, object positions and perspective.";
      payload={version:CLARITY_VERSION,input:{
        image:body.image,prompt:(base+" "+prompt).trim(),
        negative_prompt:"changed architecture, extra windows, altered doors, modified furniture, distorted geometry, different camera angle, text, logos, artificial oversharpening",
        scale_factor:scale,creativity, resemblance,dynamic:6,num_inference_steps:18
      }};
    }
   }else return json({error:"Ação desconhecida. Atualize a interface do Studio."},400);
   const r=await fetch(endpoint,{method,headers,...(payload?{body:JSON.stringify(payload)}:{})});
   let response;try{response=await r.json();}catch{return json({error:"Resposta inesperada da Replicate (HTTP "+r.status+")."},502);}
   if(!r.ok)return json({error:safeError(response.detail||response.error||("Erro Replicate "+r.status)),upstreamStatus:r.status},r.status===401?502:r.status);
   return json({id:response.id,status:response.status,output:response.output,error:response.error||null});
  }catch(error){return json({error:"Falha do Worker: "+String(error.message||error)},500);}
 }
};
