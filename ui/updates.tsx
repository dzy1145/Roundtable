import {useEffect,useSyncExternalStore} from 'react'
import {ArrowUpCircle,ArrowUpRight,Check,ChevronRight,Download,LoaderCircle,Pause,RefreshCw,RotateCw} from 'lucide-react'
import {desk} from './desk.ts'
import {rpc,message} from './bridge.ts'
import {Modal,Switch} from './widgets.tsx'
import './updates.css'

type Offer={version:string;notes:string;size:number}
type Status={phase:'idle'|'latest'|'available'|'paused'|'ready'|'installing';offer?:Offer;received:number;error:string}
type Info={current:string;enabled:boolean;updated:boolean;rollback:boolean;state:Status}
type Report={phase:'connecting'|'receiving'|'verifying';received:number;total:number;source:string}
type Operation='updateCheck'|'updateDownload'|'updateInstall'|'updateDiscard'
const size=(bytes:number)=>(bytes/1048576).toFixed(1)+' MB'

class UpdateCenter{
  current=''
  enabled=false
  state:Status={phase:'idle',error:'',received:0}
  busy?:Operation
  progress?:Report
  open=false
  pausing=false
  dirty=false
  rev=0
  listeners=new Set<()=>void>()
  subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn)}}
  snapshot=()=>this.rev
  refresh(){this.rev++;this.listeners.forEach(f=>f())}
  get installing(){return this.busy==='updateInstall'||this.state.phase==='installing'}
  get skipped(){return !!this.state.offer&&this.state.offer.version===desk.lib.skipUpdate}
  get connecting(){return this.busy==='updateDownload'}
  get received(){return this.progress?.received??this.state.received}
  get percent(){return Math.min(100,Math.floor(100*this.received/(this.state.offer?.size||1)))}
  get summary(){
    if(this.installing)return '正在安装'
    if(this.busy==='updateCheck')return '正在检查更新'
    if(this.pausing)return '正在暂停'
    if(this.progress?.phase==='verifying')return '正在校验'
    if(this.progress?.phase==='receiving')return '下载中 '+this.percent+'%'
    if(this.connecting)return '正在连接'
    if(this.busy==='updateDiscard')return '正在移除'
    if(this.state.phase==='ready')return '更新已就绪'
    if(this.state.phase==='paused')return '已暂停 '+this.percent+'%'
    if(this.state.offer)return (this.skipped?'已跳过 ':'发现新版 ')+this.state.offer.version
    if(this.state.phase==='latest'&&!this.state.error)return '已是最新版本'
    return ''
  }
  async init(){
    try{
      const info=await rpc<Info>('updateInfo')
      this.current=info.current;this.enabled=info.enabled;this.state=info.state
      if(info.updated)desk.notify('已更新至 '+info.current)
      else if(info.rollback)desk.notify('新版未能启动，已恢复到 '+info.current)
    }catch(e){this.state.error=message(e)}
    this.refresh()
  }
  auto=()=>{
    if(this.enabled&&desk.lib.autoUpdate!==false&&!this.busy&&!this.open&&!this.installing)
      void this.run('updateCheck',true)
  }
  show=()=>{this.open=true;this.refresh()}
  hide=()=>{if(!this.installing){this.open=false;this.refresh()}}
  skip=async()=>{
    if(this.busy||!this.state.offer)return
    if(this.received>0&&!(await this.run('updateDiscard')))return
    desk.lib.skipUpdate=this.state.offer.version;desk.saveLib();this.hide()
  }
  async pause(){
    if(!this.connecting||this.pausing)return
    this.pausing=true;this.refresh()
    try{await rpc('updatePause')}catch(e){this.pausing=false;this.state.error=message(e);this.refresh()}
  }
  async run(method:Operation,background=false){
    if(this.busy||this.installing||!this.enabled)return false
    this.busy=method;this.state.error='';this.refresh()
    try{
      if(method==='updateInstall'){
        if(this.dirty)throw new Error('请先保存个人资料')
        if(desk.jobs.size||desk.erasing.size)throw new Error('房间仍在运行，请稍后安装')
        if(!await desk.flush())throw new Error('记录未保存，已暂停安装')
        if(desk.jobs.size||desk.erasing.size)throw new Error('房间仍在运行，请稍后安装')
      }
      if(method==='updateDownload'&&this.skipped){delete desk.lib.skipUpdate;desk.saveLib()}
      this.state=await rpc<Status>(method,{},undefined,data=>{this.progress=JSON.parse(data);this.refresh()})
      if(!this.state.offer)this.open=false
      else if(!background&&method==='updateCheck'&&!this.state.error)this.open=true
      if(this.state.error&&!this.open&&!background)desk.notify(this.state.error)
      return !this.state.error
    }catch(e){this.state.error=message(e);return false}
    finally{this.busy=undefined;this.progress=undefined;this.pausing=false;this.refresh()}
  }
}
const center=new UpdateCenter()
function useUpdate(){
  useSyncExternalStore(center.subscribe,center.snapshot)
  return center
}
export function UpdateNotice({small}:{small:boolean}){
  const u=useUpdate()
  if(!u.state.offer||u.skipped)return null
  return <button className="nav-link new-version" title={u.summary} aria-label={u.summary} onClick={u.show}>
    {u.busy?<LoaderCircle className="spin" size={17}/>:<ArrowUpCircle size={17}/>}
    {!small&&<><span className="clip grow">{u.summary}</span><ChevronRight size={14}/></>}
  </button>
}
export function UpdateSettings({dirty}:{dirty:boolean}){
  const u=useUpdate()
  useEffect(()=>{u.dirty=dirty;return ()=>{u.dirty=false}},[u,dirty])
  return <section className="list-section">
    <h3><RefreshCw/>软件更新</h3>
    <div className="groupbox pref-box update-settings">
      <div className="row">
        <div className="grow">
          <b>同桌 {u.current}</b>
          {u.summary&&!u.state.offer&&<span role="status" className="sub">{u.summary}</span>}
        </div>
        {u.state.offer&&<button className="btn mini active" onClick={u.show}>{u.summary}<ArrowUpRight size={14}/></button>}
        <button className="btn mini" disabled={!u.enabled||!!u.busy} onClick={()=>void u.run('updateCheck')}>
          {u.busy==='updateCheck'&&<LoaderCircle size={14} className="spin"/>}检查更新
        </button>
      </div>
      {u.state.error&&<div className="errorText" role="alert">{u.state.error}</div>}
      <div className="row"><span className="grow">自动检查更新</span>
        <Switch label="自动检查更新" value={desk.lib.autoUpdate!==false} set={v=>{desk.lib.autoUpdate=v;desk.saveLib();if(v)u.auto()}}/>
      </div>
    </div>
  </section>
}

function Notes({text}:{text:string}){
  if(!text.trim())return null
  return <div className="release-notes">{text.split('\n').filter(line=>line.trim()).map((line,i)=>{
    const label=line.replace(/^\s*#{1,6}\s*/,'').replace(/^\s*[-*]\s+/,'•  ').replace(/\*\*/g,'').replace(/`/g,'')
    return /^#/.test(line)?<b key={i}>{label}</b>:<p key={i}>{label}</p>
  })}</div>
}

export function UpdatePanel(){
  const u=useUpdate()
  useEffect(()=>{
    void u.init()
    const first=window.setTimeout(u.auto,4500),later=window.setInterval(u.auto,12*60*60*1000)
    return ()=>{clearTimeout(first);clearInterval(later)}
  },[u])
  const {offer,phase,error}=u.state
  if(!u.open||!offer)return null
  const ready=phase==='ready'
  const primary=ready?<button className="btn primary" disabled={!!u.busy} onClick={()=>void u.run('updateInstall')}>
    {u.installing?<LoaderCircle size={15} className="spin"/>:<RotateCw size={15}/>}{u.installing?'正在安装':'重启并安装'}</button>:
    u.connecting?<button className="btn" disabled={u.pausing||u.progress?.phase==='verifying'} onClick={()=>void u.pause()}><Pause size={15}/>暂停下载</button>:
    <button className="btn primary" disabled={!!u.busy} onClick={()=>void u.run('updateDownload')}>
      <Download size={15}/>{u.received?'继续下载':'下载更新'}</button>
  const visible=u.connecting||phase==='paused'||ready||phase==='installing'
  return <Modal title="软件更新" close={u.hide} width={480} className="update-panel" footer={<>
    {!u.busy&&(u.received>0?<button className="btn textbtn" onClick={()=>void u.run('updateDiscard')}>移除下载</button>:
      !u.skipped&&<button className="btn textbtn" onClick={()=>void u.skip()}>跳过此版本</button>)}
    <span className="grow"/>
    {!u.installing&&<button className="btn" onClick={u.hide}>{u.connecting?'后台下载':'稍后'}</button>}
    {primary}
  </>}>
    <div className="row update-heading">
      <img alt="" src="./mark.svg" width="42" height="42"/>
      <div className="grow"><strong>同桌 {offer.version}</strong><div className="sub">当前 {u.current}　·　{size(offer.size)}</div></div>
      {ready&&!u.installing&&<span className="verified"><Check size={14}/>校验通过</span>}
    </div>
    <Notes text={offer.notes}/>
    {visible&&!ready&&<div className="update-meter">
      <div className="row" role="status"><b className="grow">{u.summary}</b><span>{size(u.received)} / {size(offer.size)}</span></div>
      <progress value={u.received} max={offer.size} aria-label="下载进度"/>
      {u.progress?.source&&<small>{u.progress.source}</small>}
    </div>}
    {error&&<div role="alert" className="errorText">{error}</div>}
  </Modal>
}
