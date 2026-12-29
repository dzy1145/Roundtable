import {Component,useState,useEffect,useSyncExternalStore} from 'react'
import type {ReactNode} from 'react'
import {createRoot} from 'react-dom/client'
import {PanelLeft,PanelsTopLeft,LayoutGrid,Minus,Square,Copy,X,Pin,Search,Settings2,UsersRound,Cable,LoaderCircle,SlidersHorizontal,ChevronRight,Check,Sun,Moon,Monitor} from 'lucide-react'
import {desk} from './desk.ts'
import type {Page} from './desk.ts'
import {rpc,dateText,clock} from './bridge.ts'
import {Avatar,AvatarPick,IconButton,Field,Modal,ModeIcon,Segmented,TextSearch} from './widgets.tsx'
import {Connections} from './connections.tsx'
import {Lobby,StrategyFields,Teams} from './lobby.tsx'
import {RoomView} from './room.tsx'
import {UpdateSettings,UpdateNotice,UpdatePanel} from './updates.tsx'
import {modes} from './types.ts'
import './style.css'
import './pages.css'
import './rooms.css'

function Caption(){
  const [max,maximize]=useState(false)
  useEffect(()=>{
    const onMax=(e:Event)=>maximize((e as CustomEvent).detail)
    window.addEventListener('desk-max',onMax)
    return ()=>window.removeEventListener('desk-max',onMax)
  },[])
  return <div className="captionbar">
    <div className="drag grow" onMouseDown={e=>{if(e.button===0)void rpc(e.detail===2?'max':'drag')}}/>
    <IconButton label="最小化" onClick={()=>void rpc('min')}><Minus size={14}/></IconButton>
    <IconButton label={max?'还原':'最大化'} onClick={()=>void rpc('max')}>{max?<Copy size={12}/>:<Square size={12}/>}</IconButton>
    <IconButton label="关闭" className="window-close" onClick={()=>void rpc('close')}><X size={15}/></IconButton>
  </div>
}
function Sidebar({search}:{search:()=>void}){
  const l=desk.lib
  const nav:[Page,string,typeof LayoutGrid][]=[['home','伙伴大厅',LayoutGrid],['teams','我的队伍',UsersRound],['connections','模型连接',Cable]]
  const small=l.compact
  const flip=()=>{l.compact=!small;desk.saveLib()}
  return <aside className="sidebar">
    <div className="brand">
      <button aria-label="同桌" className="logo" onClick={()=>small?flip():desk.setPage('home')}><img src="./mark.svg" alt=""/>{!small&&<b>同桌</b>}</button>
      {!small&&<IconButton label="折叠导航" onClick={flip}><PanelLeft size={17}/></IconButton>}
    </div>
    <nav className="nav">{nav.map(([id,label,Icon])=><button key={id} title={label} aria-label={label} className={desk.page===id?'nav-link selected':'nav-link'} onClick={()=>desk.setPage(id)}><Icon size={18}/>{!small&&<span>{label}</span>}</button>)}</nav>
    <div className="nav-heading">{!small&&<b>最近房间</b>}<IconButton label="查找房间" onClick={search}><Search size={15}/></IconButton></div>
    <div className="nav-history scroll">
      {l.rooms.slice().sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||b.at-a.at).map(r=><button key={r.id} title={r.name} aria-label={r.name} className={'nav-link room-link'+(desk.current===r.id?' selected':'')} onClick={()=>desk.safe(desk.open(r.id))}>
        <ModeIcon mode={r.mode} size={16}/>{!small&&<><span className="clip grow">{r.name}</span>
          {desk.jobs.has(r.id)?<LoaderCircle size={13} className="spin"/>:r.pinned?<Pin size={12}/>:desk.errors.has(r.id)?<i className="warning-dot"/>:null}</>}
      </button>)}
      {!l.rooms.length&&!small&&<div className="history-empty">还没有房间</div>}
    </div>
    <UpdateNotice small={small}/>
    {desk.unsaved.size>0&&<button className="errorText" onClick={desk.retrySave}>{small?'重试':'保存失败 · 重试'}</button>}
    <button className={'account nav-link'+(desk.page==='settings'?' selected':'')} title="偏好设置" aria-label="偏好设置" onClick={()=>desk.setPage('settings')}><Avatar n={l.avatar} color={l.color} size={32} soft/>{!small&&<><b className="grow clip">{l.user==='我'?'我的资料':l.user}</b><Settings2 size={16}/></>}</button>
  </aside>
}
function FindRoom({close}:{close:()=>void}){
  const [q,set]=useState('')
  const result=desk.lib.rooms.filter(r=>[r.name,modes[r.mode]].join(' ').toLowerCase().includes(q.toLowerCase()))
  return <Modal title="查找房间" width={480} close={close}>
    <TextSearch value={q} set={set} hint="房间名称或玩法"/>
    <div>{result.map(r=><button className="personline row" key={r.id} onClick={()=>{desk.safe(desk.open(r.id));close()}}>
      <ModeIcon mode={r.mode}/><span className="grow clip">{r.name}</span><span className="sub">{dateText(r.at)}　{clock(r.at)}</span><ChevronRight size={14}/></button>)}
      {!result.length&&<div className="history-empty">没有找到房间</div>}</div>
  </Modal>
}
function Preferences(){
  const l=desk.lib
  const [name,setName]=useState(l.user),[avatar,choose]=useState(l.avatar),[color,tint]=useState(l.color)
  const save=()=>{l.user=name.trim()||'我';l.avatar=avatar;l.color=color;desk.saveLib();desk.notify('已保存')}
  return <div className="scroll page"><div className="narrow">
    <div className="page-title"><h1>偏好设置</h1></div>
    <UpdateSettings dirty={l.user!==name.trim()||avatar!==l.avatar||color!==l.color}/>
    <section className="list-section">
      <h3><UsersRound/>我的资料</h3>
      <div className="groupbox pref-box">
        <div className="row"><Avatar n={avatar} color={color} size={50} soft/><input aria-label="昵称" value={name} onChange={e=>setName(e.target.value)} maxLength={20} placeholder="昵称"/>
          <button className="btn primary" onClick={save} disabled={!name.trim()||l.user===name.trim()&&avatar===l.avatar&&color===l.color}><Check size={15}/>保存</button></div>
        <AvatarPick value={avatar} set={choose} color={color} tint={tint}/>
      </div>
    </section>
    <section className="list-section"><h3><SlidersHorizontal/>新房间默认设置</h3>
      <div className="groupbox pref-box"><StrategyFields value={l.strategy} limit={l.limit} change={(s,n)=>{l.strategy=s;l.limit=n;desk.saveLib()}}/></div>
    </section>
    <section className="list-section"><h3><PanelsTopLeft/>外观</h3>
      <div className="groupbox pref-box"><Field label="主题">
        <Segmented items={[['light',<><Sun size={15}/>浅色</>],['dark',<><Moon size={15}/>深色</>],['system',<><Monitor size={15}/>跟随系统</>]]} value={l.theme??'light'} set={t=>{l.theme=t;desk.saveLib()}}/>
      </Field></div>
    </section>
  </div></div>
}
function App(){
  useSyncExternalStore(desk.subscribe,desk.snapshot)
  const [search,find]=useState(false)
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(document.querySelector('dialog[open]'))return
      if(e.ctrlKey&&e.key.toLowerCase()==='k'){e.preventDefault();find(true)}
      if(e.ctrlKey&&e.key.toLowerCase()==='n'){e.preventDefault();desk.setPage('home')}
      if(e.ctrlKey&&e.key.toLowerCase()==='b'){e.preventDefault();desk.lib.compact=!desk.lib.compact;desk.saveLib()}
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[])
  useEffect(()=>{document.documentElement.dataset.theme=desk.lib.theme??'light'},[desk.lib.theme])
  if(desk.fatal)return <><Caption/><div className="blank">{desk.fatal}</div></>
  if(!desk.loaded)return <div className="blank"><img src="./mark.svg" width="45" alt="同桌"/></div>
  return <div className={'app'+(desk.lib.compact?' collapsed':'')}>
    <Caption/><Sidebar search={()=>find(true)}/>
    <main>
      {desk.page==='home'&&<Lobby/>}
      {desk.page==='teams'&&<Teams/>}
      {desk.page==='connections'&&<Connections/>}
      {desk.page==='settings'&&<Preferences/>}
      {desk.page==='room'&&desk.room&&<RoomView key={desk.room.id} r={desk.room}/>}
    </main>
    <UpdatePanel/>
    {search&&<FindRoom close={()=>find(false)}/>}
    {desk.toast&&<div role="status" className="toast">{desk.toast}</div>}
  </div>
}
class Boundary extends Component<{children:ReactNode},{error:boolean}>{
  state={error:false}
  static getDerivedStateFromError(){return {error:true}}
  render(){return this.state.error?<><Caption/><div className="blank"><b>窗口遇到问题</b><button className="btn" onClick={()=>location.reload()}>重新加载</button></div></>:this.props.children}
}
createRoot(document.getElementById('root')!).render(<Boundary><App/></Boundary>)
void desk.start()
