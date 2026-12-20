import { json, saveEntry } from './_waitlist.mjs';
export const config={path:'/v1/waitlist'};
export default async (req)=>{
 if(req.method!=='POST')return json({error:'method_not_allowed'},405);
 const b=await req.json().catch(()=>null); const issues=[];
 const email=String(b?.email??'').trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))issues.push({path:'email',message:'invalid'});
 if(b?.consent!==true)issues.push({path:'consent',message:'required'});
 const postcode=b?.postcode?String(b.postcode).trim().replace(' ',''):undefined;
 if(postcode&&!/^\d{5}$/.test(postcode))issues.push({path:'postcode',message:'invalid'});
 const pick=(k,vals)=>vals.includes(b?.[k])?b[k]:undefined;
 if(issues.length)return json({error:'validation_failed',message:'Check the highlighted fields.',issues},422);
 await saveEntry({email,locale:b.locale==='en'?'en':'sv',postcode,interest:pick('interest',['documents','photos','both']),frequency:pick('frequency',['weekly','monthly','occasionally']),fulfilment:pick('fulfilment',['locker','delivery','either']),city:b.city?String(b.city).trim().slice(0,80):undefined});
 return json({message:'ok'},202);
};
