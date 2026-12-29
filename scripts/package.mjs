// Run after npm ci and dotnet restore. Only package local outputs, never client binaries or user state.
import {spawnSync} from 'node:child_process'
import {existsSync,readFileSync,writeFileSync,mkdirSync,copyFileSync,renameSync,statSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {homedir} from 'node:os'
import {createHash,randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'

if(process.platform!=='win32')throw new Error('需要在 Windows 上验证 WPF 与 WebView2')
const root=fileURLToPath(new URL('../',import.meta.url))
process.chdir(root)
const exe=process.execPath
const sdk=join(process.env.DOTNET_ROOT??join(homedir(),'.dotnet'),'dotnet.exe')
const dotnet=existsSync(sdk)?sdk:'dotnet.exe'
function run(file,...args){
  const job=spawnSync(file,args,{cwd:root,windowsHide:true,stdio:'inherit',timeout:240000})
  if(job.error)throw job.error
  if(job.status!==0)throw new Error(file+' '+args.join(' ')+' 失败 · '+job.status)
}
const stamp=new Date().toISOString().replaceAll(/[-:.TZ]/g,'')
const stage=resolve('.cache','release-'+stamp)
mkdirSync(stage,{recursive:true})
const read=path=>readFileSync(path,'utf8')
const version=JSON.parse(read('package.json')).version
if(!read('host/Roundtable.csproj').includes('<Version>'+version+'</Version>')||
   !read('host/app.manifest').includes('version="'+version+'.0" name="Roundtable"')||
   JSON.parse(read('package-lock.json')).version!==version)throw new Error('版本号不一致')
const hash=data=>createHash('sha256').update(data).digest('hex')
const write=(filename,value)=>writeFileSync(join(stage,filename),value,{flag:'wx'})
run(exe,'node_modules/typescript/bin/tsc','-p','tsconfig.json')
run(exe,'scripts/build.mjs')
run(exe,'--test','tests/*.test.mjs')
for(const test of ['smoke','party-ui','mystery-ui','hunt-ui','restore','update-ui'])run(exe,'tests/'+test+'.mjs')
run(dotnet,'publish','host/Roundtable.csproj','--no-restore','-c','Release','-o',join(stage,'native'),'-v:q')
const file='同桌.exe'
const deployed=join(stage,file)
copyFileSync(join(stage,'native','Roundtable.exe'),deployed)
if(statSync(deployed).size<10000000)throw new Error('单文件构建不完整')
run(deployed,'--check')
run(deployed,'--smoke')
console.log('PASS 已用正式单文件启动，原生测试通过')

const files=['使用说明.md','第三方许可.txt',file]
const sources=[]
for(const pkg of ['react','react-dom','scheduler','lucide-react','dompurify','marked']){
  const dir=join('node_modules',pkg)
  const ver=JSON.parse(read(join(dir,'package.json'))).version
  for(const license of ['LICENSE','LICENSE.md','LICENSE-MPL']){
    const path=join(dir,license)
    if(existsSync(path))sources.push([pkg+' '+ver+' · '+license,path])
  }
}
const assets=JSON.parse(read('host/obj/project.assets.json'))
const nuget=Object.keys(assets.packageFolders)
const runtime=Object.values(assets.project.frameworks)[0].downloadDependencies
const webview=Object.keys(assets.libraries).find(k=>k.startsWith('Microsoft.Web.WebView2/'))
for(const [id,licenses] of [
  ['Microsoft.NETCore.App.Runtime.win-x64',['LICENSE.TXT','THIRD-PARTY-NOTICES.TXT']],
  ['Microsoft.WindowsDesktop.App.Runtime.win-x64',['LICENSE']],
  ['Microsoft.Web.WebView2',['LICENSE.txt','NOTICE.txt']]
]){
  const ver=id==='Microsoft.Web.WebView2'?webview.split('/')[1]:runtime.find(t=>t.name===id).version.match(/[0-9]+[.][0-9]+[.][0-9]+/)[0]
  for(const license of licenses){
    const path=nuget.map(dir=>join(dir,id.toLowerCase(),ver,license)).find(existsSync)
    if(!path)throw new Error('缺少许可文件 '+id+' '+license)
    sources.push([id+' '+ver+' · '+license,path])
  }
}
if(sources.length<11)throw new Error('第三方许可数量不符')
write('第三方许可.txt',sources.map(([name,path])=>name+'\n'+('='.repeat(56))+'\n\n'+read(path)).join('\n\n'))
write('使用说明.md',read('README.md'))
write('SHA256SUMS.txt',files.map(f=>hash(readFileSync(join(stage,f)))+'  '+f).join('\n')+'\n')
const out=resolve('publish')
mkdirSync(out,{recursive:true})
for(const name of [...files,'SHA256SUMS.txt']){
  const dest=join(out,name),src=join(stage,name)
  const tmp=dest+'.'+randomUUID()+'.tmp'
  if(existsSync(dest)){
    const previous=resolve('.cache','backups',stamp)
    mkdirSync(previous,{recursive:true})
    copyFileSync(dest,join(previous,name))
  }
  copyFileSync(src,tmp)
  if(!statSync(tmp).size||hash(readFileSync(tmp))!==hash(readFileSync(src)))throw new Error('拷贝校验失败')
  renameSync(tmp,dest)
  console.log(dest,statSync(dest).size)
}
console.log(read(join(out,'SHA256SUMS.txt')))
