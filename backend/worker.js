// Deploy as a Cloudflare Worker. Set REPLICATE_API_TOKEN and STUDIO_PASSWORD as secrets.
const origin="https://augustodmb.github.io";
export default {async fetch(req,env){
 const cors={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type, Authorization","Vary":"Origin"};
 const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
 if(req.method==="OPTIONS")return new Response(null,{headers:cors});
 if(req.method!=="POST")return reply({error:"POST required"},405);
 if(!env.REPLICATE_API_TOKEN||!env.STUDIO_PASSWORD)return reply({error:"Backend sem credenciais configuradas"},503);
 if(req.headers.get("Authorization")!=="Bearer "+env.STUDIO_PASSWORD)return reply({error:"Senha inválida"},401);
 try{
 const b=await req.json(); let url="https://api.replicate.com/v1/";
 let options={headers:{Authorization:"Bearer "+env.REPLICATE_API_TOKEN,"Content-Type":"application/json"}};
 if(b.id){if(!/^[a-z0-9]{10,64}$/.test(b.id))return reply({error:"ID inválido"},400);url+="predictions/"+b.id;}
 else{
 if(typeof b.prompt!=="string"||!b.prompt.trim()||b.prompt.length>4000)return reply({error:"Prompt inválido"},400);
 if(b.image&&(typeof b.image!=="string"||!/^data:image\/(jpeg|png|webp);base64,/.test(b.image)||b.image.length>12000000))return reply({error:"Imagem inválida ou grande demais"},400);
 url+="models/black-forest-labs/"+(b.image?"flux-kontext-pro":"flux-schnell")+"/predictions";
 options.method="POST";options.body=JSON.stringify({input:{prompt:b.prompt,...(b.image?{input_image:b.image,output_format:"png"}:{})}});
 }
 const r=await fetch(url,options);const p=await r.json();
 if(!r.ok)return reply({error:p.detail||"Erro Replicate "+r.status},r.status);
 return reply({id:p.id,status:p.status,output:p.output,error:p.error});
 }catch(e){return reply({error:"Falha de processamento: "+e.message},500);}
}};
