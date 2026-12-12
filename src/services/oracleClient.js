import {supabase,isSupabaseConfigured} from './supabase.js';
export async function oracleHeaders(){
    if(!isSupabaseConfigured)throw new Error('Configura l’accesso alla Taverna per usare l’Oracolo.');
    let {data}=await supabase.auth.getSession();
    if(!data?.session){const result=await supabase.auth.signInAnonymously();if(result.error)throw new Error('Accedi alla Taverna per usare l’Oracolo.');data=result.data;}
    return {'Content-Type':'application/json',Authorization:`Bearer ${data.session.access_token}`};
}
export async function postOracle(url,payload,{signal}={}){
    const headers=await oracleHeaders();
    const response=await fetch(url,{method:'POST',headers,body:JSON.stringify(payload),signal});
    const data=await response.json().catch(()=>({}));
    if(!response.ok||data.ok!==true)throw new Error(data.error||'L’Oracolo non è raggiungibile. Riprova tra poco.');
    return data;
}
export function readOracleImage(file){
    if(!['image/jpeg','image/png','image/webp'].includes(file?.type)||file.size>2*1024*1024)throw new Error('Scegli una foto JPG, PNG o WebP fino a 2 MB.');
    return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('Immagine non leggibile.'));reader.readAsDataURL(file);});
}

const PDF_TEXT_LIMIT=12000;
// Il server accetta solo JSON piccolo: il PDF resta sul dispositivo,
// nel browser si estrae il testo e parte solo quello, tagliato.
// PDF senza testo leggibile (solo scansione): niente da inviare all’Oracolo.
export async function readOraclePdfText(file){
    if(file?.type!=='application/pdf'&&!file?.name?.toLowerCase().endsWith('.pdf'))throw new Error('Scegli un PDF.');
    if(file.size>10*1024*1024)throw new Error('PDF troppo grande. Massimo 10 MB.');
    const {GlobalWorkerOptions,getDocument}=await import('pdfjs-dist');
    const {default:workerUrl}=await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    GlobalWorkerOptions.workerSrc=workerUrl;
    const pdf=await getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false}).promise;
    let text='';
    for(let pageNo=1;pageNo<=pdf.numPages&&text.length<PDF_TEXT_LIMIT;pageNo++){
        const page=await pdf.getPage(pageNo),content=await page.getTextContent();
        text+='\n'+content.items.map(item=>`${item.str||''}${item.hasEOL?'\n':' '}`).join('');
    }
    await pdf.destroy?.();
    text=text.replace(/\s+/g,' ').trim().slice(0,PDF_TEXT_LIMIT);
    if(text.length<40)throw new Error('In questo PDF non trovo testo leggibile: se è una scansione, allega una foto della pagina.');
    return text;
}
