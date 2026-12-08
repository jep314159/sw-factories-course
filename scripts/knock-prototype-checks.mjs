// PROTOTYPE, throwaway: runs checks 2-4 against the dev server on :5200.
// Run: node --env-file=.env scripts/knock-prototype-checks.mjs
import crypto from "node:crypto";
const E=process.env, B="https://api.knock.app/v1", APP="http://localhost:5200";
const pem=Buffer.from(E.KNOCK_SIGNING_KEY,"base64").toString();
const u=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
const sign=s=>{const n=Math.floor(Date.now()/1e3),d=u({alg:"RS256",typ:"JWT"})+"."+u({sub:s,iat:n,exp:n+600});return d+"."+crypto.sign("RSA-SHA256",Buffer.from(d),pem).toString("base64url")};
const feed=async id=>{const r=await fetch(`${B}/users/${id}/feeds/${E.KNOCK_FEED_CHANNEL_ID}`,{headers:{Authorization:`Bearer ${E.KNOCK_PUBLIC_API_KEY}`,"X-Knock-User-Token":sign(id)}});return r.json()};
const mark=async(id,status,ids)=>(await fetch(`${B}/messages/batch/${status}`,{method:"POST",headers:{Authorization:`Bearer ${E.KNOCK_PUBLIC_API_KEY}`,"X-Knock-User-Token":sign(id),"Content-Type":"application/json"},body:JSON.stringify({message_ids:ids})})).status;
async function as(userId){const r=await fetch(`${APP}/api/switch-user`,{method:"POST",body:new URLSearchParams({userId}),redirect:"manual"});return r.headers.get("set-cookie").split(";")[0]}
const page=c=>fetch(`${APP}/prototype/knock`,{headers:{cookie:c}}).then(r=>r.status);
const act=async(c,body)=>{const t=await (await fetch(`${APP}/prototype/knock.data`,{method:"POST",headers:{cookie:c},body:new URLSearchParams(body)})).text();return t.match(/"status",(\d+)/)?.[1]};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const sum=f=>`total=${f.meta.total_count} unseen=${f.meta.unseen_count} unread=${f.meta.unread_count} [${f.entries.map(e=>e.source.key).join(",")}]`;
const me="5", other="6";
const c=await as(me); console.log("page as",me,await page(c));
const before=await feed(me); console.log("before",sum(before));
console.log("trigger reply",await act(c,{intent:"discussion-reply"}));
console.log("trigger enrollment (should be held back, off by default)",await act(c,{intent:"new-enrollment"}));
await sleep(5000);
let f=await feed(me); console.log("after",sum(f)); console.log("body:",f.entries[0]?.blocks?.[0]?.rendered?.replace(/<[^>]+>/g,""));
const ids=f.entries.slice(0,1).map(e=>e.id);
console.log("mark seen",await mark(me,"seen",ids),"mark read",await mark(me,"read",ids));
f=await feed(me); console.log("after mark",sum(f));
console.log("opt in to enrollments",await act(c,{intent:"toggle-enrollments",enabled:"true"}));
console.log("trigger enrollment",await act(c,{intent:"new-enrollment"}));
await sleep(5000);
f=await feed(me); console.log("after opt-in",sum(f));
console.log("opt back out",await act(c,{intent:"toggle-enrollments",enabled:"false"}));
const c2=await as(other); await page(c2); console.log("other user feed",sum(await feed(other)));
