// Pass a local album directory with numerically prefixed FLAC files.
const {chromium, _electron} = require('playwright')
const fs = require('node:fs')
const path = require('node:path')
const {pathToFileURL} = require('node:url')
const assert = require('node:assert/strict')
const dir = process.argv[2]
const files = fs.readdirSync(dir).filter(s=>/\.flac$/i.test(s)).sort((a,b)=>parseInt(a)-parseInt(b))
assert(files.length>=2)
async function test(){
 const desktop=process.argv[3]
 const app=desktop?await _electron.launch({executablePath:path.resolve(desktop),args:['--mute-audio','--disable-gpu'],timeout:16000}):
  await chromium.launch({executablePath:process.env.CHROME, args:['--mute-audio']})
 try {
  const p=desktop?await app.firstWindow():await app.newPage({viewport:{width:1080,height:770}})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  if(!desktop)await p.goto(pathToFileURL(path.resolve('Resonance.html')).href)
  p.setDefaultTimeout(6500)
  await p.locator('#files').setInputFiles(files.map(f=>path.resolve(dir,f)).reverse())
  await p.locator('.row').first().waitFor()
  assert.equal(await p.locator('.row').count(),files.length)
  const names=await p.locator('.song .cut').allTextContents()
  names.forEach((n,i)=>assert(files[i].includes(n),n+' out of order'))
  console.log(await p.locator('#album').innerText(),await p.locator('#info').innerText(),names)
  await p.locator('#play').click()
  const playing=i=>p.waitForFunction(i=>document.querySelectorAll('.row')[i].classList.contains('selected')&& !document.querySelector('audio').paused && document.querySelector('audio').currentTime>0.1,i)
  await playing(0)
  await p.locator('#play').click()
  assert(await p.locator('audio').evaluate(a=>a.paused))
  fs.mkdirSync('output/playwright',{recursive:true})
  await p.screenshot({path:'output/playwright/'+(desktop?'windows':'web')+'.png'})
  await p.locator('#play').click()
  for(let i=0;i<files.length;i++){
    await playing(i)
    const duration=await p.locator('audio').evaluate(a=>a.duration)
    assert(duration>1)
    await p.locator('#seek').evaluate(s=>{s.value=s.max*.55;s.dispatchEvent(new Event('input'))})
    await p.waitForFunction(()=>{const a=document.querySelector('audio');return !a.seeking && a.readyState>=3 && a.currentTime>a.duration*.55+.05})
    console.log(names[i],duration,'play and seek OK')
    if(i===0){
      await p.locator('audio').evaluate(a=>a.currentTime=a.duration-.25)
      await playing(1)
      console.log('Auto advance OK')
    }else if(i<files.length-1)await p.locator('#next').click()
  }
  await p.locator('audio').evaluate(a=>a.currentTime=a.duration-.25)
  await p.waitForFunction(()=>document.querySelector('audio').ended)
  assert.equal(await p.locator('#notice').innerText(),'')
  assert.deepEqual(errors,[])
  console.log('End of album OK')
 }finally{await app.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
