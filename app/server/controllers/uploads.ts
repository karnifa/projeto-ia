import {mkdir,writeFile,readFile} from "node:fs/promises";
import {join} from "node:path";
import {projectRoot} from "../lib/state.ts";
import {readBody,sendJson,fail} from "../lib/http.ts";
const dir=join(projectRoot(),"workspace","uploads");
export async function upload(ctx,req,res) {
 const b=await readBody(req,15000000);
 if(!b || typeof b.name!=="string" || typeof b.data!=="string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(b.data)) return fail(res,400,"Arquivo invalido");
 const data=Buffer.from(b.data,"base64");if(data.length>10000000) return fail(res,413,"Limite de 10 MB");
 const name=crypto.randomUUID()+"-"+b.name.replace(/[^a-zA-Z0-9._-]/g,"_");
 await mkdir(dir,{recursive:true});await writeFile(join(dir,name),data);
 sendJson(res,201,{name:b.name,path:"workspace/uploads/"+name,url:"/api/uploads/"+name,image:/\.(png|jpe?g|gif|webp)$/i.test(name)});
}
export async function file(ctx,req,res,params) {
 const name=params[0];if(!/^[a-zA-Z0-9._-]+$/.test(name)||name.includes("..")) return fail(res,400,"Nome invalido");
 try {const data=await readFile(join(dir,name));const ext=name.split(".").pop().toLowerCase();
 const mime={png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",gif:"image/gif",webp:"image/webp"}[ext];
 res.writeHead(200,{"content-type":mime??"application/octet-stream","x-content-type-options":"nosniff","content-disposition":mime?"inline":"attachment","cache-control":"no-store"});res.end(data);
 }catch {fail(res,404,"Arquivo nao encontrado");}
}
