import {chromium} from 'playwright-core'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {mkdir} from 'node:fs/promises'
export async function sandbox(){
  const browser=await chromium.launch({channel:'msedge',headless:true})
  const page=await browser.newPage({viewport:{width:1230,height:812},locale:'zh-CN'})
  page.setDefaultTimeout(3900)
  const faults=[]
  page.on('pageerror',err=>{console.log('Script error',err.message);faults.push(err.message)})
  page.on('console',msg=>{if(msg.type()==='error')console.log(msg.text().slice(0,200))})
  await page.route('http://**/*',r=>r.abort())
  await page.route('https://**/*',r=>r.abort())
  await page.addInitScript(()=>{
    const simulatedData=JSON.parse(sessionStorage.getItem('test-reload')??'{}')
    const requests=[]
    const handlers=[]
    window.testState={simulatedData,requests,delay:10,answers:[],fail:false,updates:[]}
    window.chrome=window.chrome||{}
    window.chrome.webview={
      addEventListener(_,f){handlers.push(f)},
      async postMessage({id,method,args}){
        args=structuredClone(args)
        let result=null,ok=true
        if(method.startsWith('update')){
          window.testState.updates.push(method)
          const progress=report=>handlers.forEach(f=>f({data:{evt:'chunk',id,delta:JSON.stringify(report)}}))
          if(window.testState.update){
            try{result=await window.testState.update(method,progress)}catch{ok=false}
          }else if(method==='updateInfo')result={current:'1.0.0',enabled:true,state:{phase:'idle',error:'',received:0}}
          else result={phase:'latest',received:0,error:''}
        }
        switch(method){
          case 'save':
            if(window.testState.diskFull){ok=false;break}
            simulatedData[args.key]=args.value;break
          case 'load':result=simulatedData[args.key]??null;break
          case 'clients':result=['dsh','codex','agy','doubao'].map(kind=>({kind,path:'local',signedIn:kind!=='doubao'}));break
          case 'models':result=[];break
          case 'ask':
            requests.push(args)
            if(window.testState.respond){
              try{result=await window.testState.respond(args)}
              catch{ok=false}
              break
            }
            await new Promise(r=>setTimeout(r,window.testState.delay))
            if(window.testState.fail){ok=false;window.testState.fail=false;break}
            result=window.testState.answers.shift()??'收到。[[接话|停]]'
            break
          case 'eraseRoom':delete simulatedData[args.key];simulatedData.library=args.library;break
        }
        for(const f of handlers)f({data:{id,ok,result:structuredClone(result),error:ok?'':'连接测试：失败'}})
      }
    }
  })
  await page.goto(pathToFileURL(resolve('dist/index.html')).href)
  await page.waitForSelector('[data-seat]')
  await mkdir('.cache',{recursive:true})
  return {browser,page,faults}
}
