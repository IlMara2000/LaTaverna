import {callOracle,validImage} from '../_lib/oracle.js';
import {callMagicDeckChat,callMagicSpecialist,MAGIC_SPECIALISTS} from '../_lib/llm.js';
import {authorizeOracle} from '../_lib/oracleAccess.js';
import {sanitizeMagicDeckContext} from '../_lib/magicDeckContext.js';
import {crossOriginForbidden,isSameOriginRequest,methodNotAllowed,publicErrorMessage,readJsonBody,sendJson,sanitizeText} from '../_lib/http.js';

// Una sola funzione serve due modalità: la chat Oracolo generale e la mini chat
// di deck building Magic. Vercel Hobby limita a 12 serverless function, quindi
// la rotta Magic vive qui invece di essere un file api/ separato.
export default async function handler(request,response){
    response.setHeader('Cache-Control','no-store');
    if(request.method!=='POST')return methodNotAllowed(response,['POST']);
    if(!isSameOriginRequest(request))return crossOriginForbidden(response);
    try{
        const body=await readJsonBody(request,3*1024*1024);
        const prompt=sanitizeText(body.prompt,3000);
        const magic=body.mode==='magic';
        if(!prompt||(body.image&&!validImage(body.image)))return sendJson(response,400,{ok:false,error:magic?'Scrivi la richiesta per l’Oracolo Magic.':'Scrivi una domanda e scegli un’immagine JPG, PNG o WebP fino a 2 MB.'});
        const quota=await authorizeOracle(request);
        if(magic){
            // Il contesto si ripulisce qui, la storia dentro callMagicDeckChat.
            const specialist=body.specialist && MAGIC_SPECIALISTS[body.specialist] ? body.specialist : null;
            const result=specialist
                ? await callMagicSpecialist({prompt,history:body.history,context:sanitizeMagicDeckContext(body.context),specialist})
                : await callMagicDeckChat({prompt,history:body.history,context:sanitizeMagicDeckContext(body.context)});
            return sendJson(response,200,{ok:true,reply:result.reply,provider:'nvidia',model:result.model,specialist:result.specialist||null,...quota});
        }
        const result=await callOracle({prompt,image:body.image,documentText:body.documentText,history:body.history,mode:body.mode==='scan'?'scan':'chat'});
        return sendJson(response,200,{ok:true,...result,...quota});
    }catch(error){
        if(error.statusCode===429)response.setHeader('Retry-After',String(Math.ceil((error.retryAfterMs||5000)/1000)));
        return sendJson(response,error.statusCode||503,{ok:false,error:error.name==='TimeoutError'?'L’Oracolo sta impiegando troppo tempo. Riprova.':publicErrorMessage(error,'L’Oracolo non è disponibile.')});
    }
}
