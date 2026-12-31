const topics = new Set(["pool-survey-nj","inground-pool-size-nj","vinyl-pool-steps","pool-estimate-checklist","pool-patio-layout","poolside-outdoor-kitchen","nj-pool-buyers-checklist"])
const schema=[
'CREATE TABLE IF NOT EXISTS readers(id INTEGER PRIMARY KEY, alias TEXT UNIQUE COLLATE NOCASE, email TEXT, key_hash TEXT UNIQUE, moderator INTEGER DEFAULT 0)',
'CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, reader INTEGER, expires INTEGER)',
"CREATE TABLE IF NOT EXISTS replies(id INTEGER PRIMARY KEY, topic TEXT, reader INTEGER, kind TEXT, message TEXT, created INTEGER, state TEXT DEFAULT 'pending', UNIQUE(topic,reader,message))",
'CREATE INDEX IF NOT EXISTS visible ON replies(state,topic,created)',
'CREATE TABLE IF NOT EXISTS limits(bucket TEXT PRIMARY KEY,n INTEGER,expires INTEGER)'
]
const initialized = new WeakSet()
const hex=b=>Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,'0')).join('')
const random=()=>hex(crypto.getRandomValues(new Uint8Array(24)))
const digest=async s=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))
const cookie='__Host-yardreader'
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
const reply=(data,status=200,extra={})=>Response.json(data,{status,headers:{...headers,...extra}})
const fail=(error,status=400)=>reply({error},status)
const sessionCookie=(token,seconds)=>({'Set-Cookie':cookie+'='+token+'; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age='+seconds})
export async function onRequest({request:r,env}){
 try{
 const db=env.YARD_READERS
 if(!db)return fail('Discussion setup is in progress.',503)
 const url=new URL(r.url), now=Date.now()
 if(url.hostname!=='yardlifenj.com')return fail('Open YardLifeNJ.com to join.',403)
 if(r.method!=='GET'&&(r.method!=='POST'||r.headers.get('origin')!==url.origin||r.headers.get('content-type')!=='application/json'))return fail('Invalid request.',403)
 const q=(s,...args)=>args.length?db.prepare(s).bind(...args):db.prepare(s)
 if(!initialized.has(db)){
   if(!(await q("SELECT name FROM sqlite_master WHERE name='limits'").first())){
     for(const s of schema)await q(s).run()
   }
   initialized.add(db)
 }
 const token=(r.headers.get('cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookie+'='))?.split('=')[1]
 const hash=token?await digest(token):null
 const me=hash?await q('SELECT r.id,r.alias,r.moderator FROM sessions s JOIN readers r ON s.reader=r.id WHERE s.token=? AND s.expires>?',hash,now).first():null
 const topic=url.searchParams.get('topic')
 if(r.method==='GET'){
 if(topic==='review'){
 if(!me?.moderator)return fail('A moderator account is required.',403)
 const state=url.searchParams.get('state')==='published'?'published':'pending'
 const items=await q('SELECT p.id,topic,alias,kind,message,created FROM replies p JOIN readers r ON p.reader=r.id WHERE state=? ORDER BY created DESC LIMIT 100',state).all()
 return reply({items:items.results})
 }
 if(!topics.has(topic))return fail('Unknown article.')
 const posts=await q("SELECT alias,kind,message,created FROM replies p JOIN readers r ON p.reader=r.id WHERE topic=? AND state='published' ORDER BY created DESC LIMIT 100",topic).all()
 const count=me?await q("SELECT count(*) AS n FROM replies WHERE reader=? AND topic=? AND state='pending'",me.id,topic).first():null
 return reply({alias:me?.alias||null,pending:count?.n||0,items:posts.results})
 }
 const raw=await r.text()
 if(raw.length>6000)return fail('Please shorten your request.')
 let body
 try{body=JSON.parse(raw)}catch{return fail('Invalid request.')}
 const {action,alias,email,key,message,kind,id}=body||{}
 if(action==='logout'){
 if(hash)await q('DELETE FROM sessions WHERE token=?',hash).run()
 return reply({ok:true},200,sessionCookie('',0))
 }
 if(action==='approve'||action==='decline'||action==='remove'){
 if(!me?.moderator)return fail('Moderator access required.',403)
 if(!Number.isSafeInteger(id))return fail('Invalid post.')
 const result=action==='approve'?await q("UPDATE replies SET state='published' WHERE id=? AND state='pending'",id).run():await q("DELETE FROM replies WHERE id=? AND state=?",id,action==='remove'?'published':'pending').run()
 return result.meta.changes?reply({ok:true}):fail('This post has already changed. Refresh to continue.',409)
 }
 if(!['signup','login','post'].includes(action))return fail('Unknown action.')
 const ip=r.headers.get('cf-connecting-ip')||'unknown'
 const bucket=await digest(ip+':'+action+':'+Math.floor(now/3600000))
 const rate=await q('INSERT INTO limits VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET n=n+1 RETURNING n',bucket,now+3600000).first()
 if(rate.n>(action==='signup'?6:30))return fail('Too many attempts. Please try again in an hour.',429)
 if(action==='post'){
 if(!me)return fail('Sign in to post.',401)
 if(!topics.has(topic)||!['Question','Comment'].includes(kind)||typeof message!=='string'||!message.trim()||message.length>1200)return fail('Enter a question or comment up to 1,200 characters.')
 const result=await q('INSERT OR IGNORE INTO replies(topic,reader,kind,message,created) VALUES(?,?,?,?,?)',topic,me.id,kind,message.trim(),now).run()
 return result.meta.changes?reply({ok:true}):fail('You already submitted this message.',409)
 }
 let member,secret
 if(action==='signup'){
 if(typeof alias!=='string'||!/^[a-z0-9_]{3,24}$/i.test(alias)||/^(admin|moderator|yardlife|author|staff)/i.test(alias))return fail('Choose another alias with 3–24 letters, numbers or underscores.')
 if(typeof email!=='string'||email.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email))return fail('Enter a valid email address.')
 secret=random()
 member=await q('INSERT OR IGNORE INTO readers(alias,email,key_hash) VALUES(?,?,?) RETURNING id',alias,email,await digest(secret)).first()
 if(!member)return fail('That alias is taken. Try another.',409)
 }else{
 if(typeof key!=='string'||!/^[a-f0-9]{48}$/.test(key))return fail('Check your private sign-in code.')
 member=await q('SELECT id FROM readers WHERE key_hash=?',await digest(key)).first()
 if(!member)return fail('Check your private sign-in code.',401)
 }
 const sid=random(),seconds=2592000
 await db.batch([q('DELETE FROM sessions WHERE expires<=? OR token=?',now,hash),q('DELETE FROM limits WHERE expires<=?',now),q('INSERT INTO sessions VALUES(?,?,?)',await digest(sid),member.id,now+seconds*1000)])
 return reply({ok:true,key:secret},200,sessionCookie(sid,seconds))
 }catch{return fail('Discussion temporarily unavailable. Try again later.',503)}
}