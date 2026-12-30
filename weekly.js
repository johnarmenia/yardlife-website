(()=>{
const section=document.querySelector('#newsletter')
if(!section)return
const key='yl-news-hide-until'
let dialog,paused=false
function pause(days){
  paused=true
  try{localStorage.setItem(key,String(Date.now()+days*86400000))}catch{}
}
function bind(root){
 const form=root.querySelector('form'),result=root.querySelector('.yl-result')
 form.addEventListener('input',()=>{paused=true;result.textContent=''})
 form.addEventListener('submit',event=>{
  event.preventDefault()
  const values=new FormData(form)
  const message=['Please subscribe me to the Yard Life NJ weekly newsletter.', 'Email: '+values.get('email').trim(), 'First name: '+values.get('first').trim(), 'Town: '+values.get('town').trim()].join('\n')
  const url='mailto:John@yardlifeNJ.com?subject=Subscribe%20to%20Yard%20Life%20NJ%20weekly&body='+encodeURIComponent(message)
  pause(90)
  result.textContent='Press Send in your email app to finish. If it didn’t open, email John@yardlifeNJ.com with the subject “Subscribe to Yard Life NJ weekly” from the address you want to use.'
  result.scrollIntoView({block:'nearest'})
  location.href=url
 })
}
bind(section)
if(!section.hasAttribute('data-popup')||!window.HTMLDialogElement||location.hash==='#newsletter')return
try{if(Number(localStorage.getItem(key))>Date.now())return}catch{}
dialog=document.createElement('dialog')
dialog.id='yl-dialog'
dialog.className='yl-news'
dialog.setAttribute('aria-labelledby','yl-dialog-title')
dialog.innerHTML='<button class="yl-close" type="button" aria-label="Close newsletter signup" autofocus>×</button>'+section.innerHTML.replace('id="yl-title"','id="yl-dialog-title"')
document.body.append(dialog)
bind(dialog)
dialog.querySelector('.yl-close').onclick=()=>dialog.close()
dialog.onclick=e=>{
 const b=dialog.getBoundingClientRect()
 if(e.target===dialog&&(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom))dialog.close()
}
dialog.onclose=()=>{if(!dialog.querySelector('.yl-result').textContent)pause(7)}
const start=Date.now()
function offer(){
 if(paused||document.hidden||Date.now()-start<15000||scrollY<Math.min(650,(document.documentElement.scrollHeight-innerHeight)*.35))return
 try{if(Number(localStorage.getItem(key))>Date.now()){paused=true;return}}catch{}
 if(document.activeElement.matches('input,textarea,select,button')||document.querySelector('dialog[open]')||section.getBoundingClientRect().top<innerHeight||location.hash==='#newsletter')return
 paused=true
 window.removeEventListener('scroll',offer)
 pause(7)
 dialog.showModal()
}
setTimeout(offer,15100)
window.addEventListener('scroll',offer,{passive:true})
})()