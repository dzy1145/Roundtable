// Build a disposable older desktop client and make it upgrade itself using
// either the packaged ZIP or the public release. Never replace the user's exe.
import {spawnSync} from 'node:child_process'
import {existsSync,readFileSync,writeFileSync,mkdirSync,copyFileSync,readdirSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {homedir} from 'node:os'
import {createHash,randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const mode=process.argv[2]??'local'
assert.ok(['local','github'].includes(mode))
assert.equal(process.platform,'win32')
process.chdir(fileURLToPath(new URL('../',import.meta.url)))
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
const version=JSON.parse(readFileSync('package.json','utf8')).version
const [major,minor,patch]=version.split('.').map(Number)
const old=[major,minor,patch]
if(patch)old[2]--
else if(minor){old[1]--;old[2]=99}
else{old[0]--;old[1]=99;old[2]=99}
const root=resolve('.cache','verify-update-'+randomUUID())
const build=join(root,'bootstrap')
const zip=resolve('publish','v'+version,'Roundtable-win-x64.zip')
const final=resolve('publish','同桌.exe')
const zipHash=hash(zip),exeHash=hash(final)
const sdk=join(process.env.DOTNET_ROOT??join(homedir(),'.dotnet'),'dotnet.exe')
function run(file,args,timeout){
  const p=spawnSync(file,args,{windowsHide:true,stdio:'inherit',timeout})
  if(p.error)throw p.error
  if(p.status!==0)throw new Error('进程退出码 '+p.status)
}
console.log('验证目录',root)
run(existsSync(sdk)?sdk:'dotnet.exe',['publish','host/Roundtable.csproj','--no-restore','-c','Release',
  '-o',build,'-v:q','-p:Version='+old.join('.'),'-p:DefineConstants=UPDATE_PROOF'],240000)
async function test(fail){
  const dir=join(root,fail?'启动失败 回退':'正式升级 测试')
  const target=join(dir,'同桌 便携版.exe')
  const profile=join(dir,'ProofData')
  const receipt=join(profile,'receipt.txt')
  const log=join(profile,'progress.txt')
  mkdirSync(join(profile,'Data'),{recursive:true})
  const marker=join(profile,'Data','keep.json')
  writeFileSync(marker,JSON.stringify({中文:'保留房间和草稿'}))
  const before=hash(marker)
  copyFileSync(join(build,'Roundtable.exe'),target)
  const oldHash=hash(target)
  assert.notEqual(oldHash,exeHash)
  if(fail)writeFileSync(join(dir,'refuse-boot.test'),'reject')
  if(mode==='local')copyFileSync(zip,join(dir,'candidate.zip'))
  try{
    run(target,['--update-proof',mode,...(mode==='local'?[version]:[])],800000)
    const start=Date.now()
    while(!existsSync(receipt)&&Date.now()-start<100000)await delay(250)
    assert.ok(existsSync(receipt),'未收到更新进程的结束信号')
    const decision=readFileSync(receipt,'utf8')
    assert.equal(decision,fail?'restored':'installed')
    assert.equal(hash(target),fail?oldHash:exeHash)
    assert.equal(hash(marker),before)
    assert.ok(readFileSync(log,'utf8').includes('target '+version+' '+zipHash),'版本或发布包 SHA-256 不符')
    assert.ok(!readdirSync(dir).some(f=>f.startsWith('.roundtable-')),'临时安装文件残留')
    console.log('PASS',mode,old.join('.'),'→',version,decision,hash(target))
  }finally{if(existsSync(log))console.log(readFileSync(log,'utf8').trim())}
}
await test(false)
if(mode==='local')await test(true)
