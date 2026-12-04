// Multi-guia local: PDF/CSV/JSON e ZIP. Nunca carrega bytes dos guias no Supabase.
const MAX_INPUTS=40,MAX_ZIP=30*1024*1024,MAX_EXPANDED=120*1024*1024;
const EXT=/\.(pdf|csv|json)$/i;
const ZIP=/\.zip$/i;
const ZIP_READER="https://cdn.jsdelivr.net/npm/fflate@0.8.2/+esm";

export function acceptedAmbientacaoFile(name) {
 return EXT.test(String(name||"")) && !String(name).split(/[\\/]/).some(s=>s===".."||s==="");
}
export function safeZipEntry(entry) {
 const name=String(entry?.name||"");
 return acceptedAmbientacaoFile(name)&&!name.startsWith("/")&&!name.startsWith("\\")&&!/^[A-Za-z]:/.test(name)
   && Number(entry.originalSize)>=0 && Number(entry.originalSize)<=24*1024*1024
   && Number(entry.compression)!==99;
}
export async function expandAmbientacaoInputs(fileList){
 const files=[...(fileList||[])],out=[],warnings=[];
 if(files.length>MAX_INPUTS)throw new Error("Selecione no máximo "+MAX_INPUTS+" arquivos por importação.");
 for(const file of files){
  const name=String(file.name||"");
  if(EXT.test(name)){
   if(file.size>24*1024*1024){warnings.push(name+": acima de 24 MB");continue;}
   out.push(file);continue;
  }
  if(!ZIP.test(name)){warnings.push(name+": formato não suportado");continue;}
  if(file.size>MAX_ZIP){warnings.push(name+": ZIP acima de 30 MB");continue;}
  let lib;
  try{lib=await import(/* @vite-ignore */ ZIP_READER);}
  catch{warnings.push(name+": leitor ZIP indisponível; selecione os PDFs individualmente");continue;}
  let allowance=MAX_EXPANDED;
  let extracted;
  try{
   const data=new Uint8Array(await file.arrayBuffer());
   extracted=await new Promise((resolve,reject)=>lib.unzip(data,{
    filter(entry){
     if(!safeZipEntry(entry))return false;
     allowance-=entry.originalSize;
     return allowance>=0;
    }
   },(err,entries)=>err?reject(err):resolve(entries)));
  }catch(e){warnings.push(name+": não foi possível abrir ZIP ("+e.message+")");continue;}
  for(const [entry,data] of Object.entries(extracted)){
   const simple=entry.split("/").pop();
   if(!simple||!acceptedAmbientacaoFile(simple))continue;
   if(out.length>=MAX_INPUTS){warnings.push("Limite de "+MAX_INPUTS+" guias atingido");break;}
   out.push(new window.File([data],simple,{type:simple.toLowerCase().endsWith(".pdf")?"application/pdf":"application/octet-stream"}));
  }
  if(!Object.keys(extracted).length)warnings.push(name+": ZIP sem arquivos PDF/CSV/JSON válidos.");
 }
 return {files:out,warnings};
}