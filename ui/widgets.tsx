import {useEffect,useRef,useState,memo} from 'react'
import type {ReactNode,ButtonHTMLAttributes,CSSProperties} from 'react'
import {X,ScanFace,Boxes,Fingerprint,Soup,MessagesSquare,Moon,House,ChevronDown,Check,Copy,Plus,Search,ChevronRight,ChevronLeft} from 'lucide-react'
import {marked} from 'marked'
import DOMPurify from 'dompurify'
import type {Mode,Seat} from './types.ts'
import {desk} from './desk.ts'
import {rpc} from './bridge.ts'

const ink='currentColor',paper='var(--paper)',gray='var(--geo)'
const shapes=[
  <><rect x="10" y="12" width="44" height="42" rx="12"/><path d="m11 26 12-13h15L11 40Z" fill={gray}/></>,
  <><path d="M32 6Q36 6 39 12L57 45Q61 54 50 54H14Q3 54 7 45L25 12Q28 6 32 6Z"/><path d="M33 7 28 15 12 44Q8 51 17 54H13Q2 54 7 45L25 12Q28 5 33 7" fill={gray}/></>,
  <><path d="m26 7 29 12v27L34 58 9 46V18z"/><path d="M9 18 34 29 55 19 26 7Z" fill={gray}/><path d="M34 29 34 58 55 46 55 19Z" fill={ink}/><path d="M9 18 34 29 34 58 9 46Z" fill="var(--slate)"/></>,
  <><circle cx="32" cy="32" r="20"/>{Array.from({length:9},(_,i)=><ellipse key={i} cx="32" cy="16.5" rx="10" ry="11" transform={'rotate('+(i*40)+' 32 32)'}/>)}</>,
  <><path d="M6 33A26 26 0 0 1 58 33V42A11 11 0 0 1 47 53H17A11 11 0 0 1 6 42Z"/><path d="m5 30 50-9 4 11-53 9Z" fill={gray}/><rect x="15" y="23" height="23" width="38" rx="11"/></>,
  <><path d="M31 4q2-2 4 2l6 13 15-2q5 0 2 5l-9 12 9 12q2 4-3 4l-15-2-6 11q-3 5-6-1l-6-11-14 3q-5 0-2-5l8-12-8-11q-3-5 2-5l14 2Z"/></>,
  <><path d="M9 23 21 9H44L56 23V45L44 56H20L9 45Z"/><path d="M10 22 21 9H44L55 22Z" fill={gray}/><circle cx="33" cy="36" r="15" stroke="var(--geo)" strokeWidth="3.5"/></>,
  <><path d="M32 56C9 56 4 41 8 27Q19 25 24 31C14 11 36 5 50 7Q52 20 43 28Q50 25 57 27Q61 57 32 56Z"/><path d="M24 31Q25 18 50 7C27 4 16 14 24 31Z" fill={gray}/></>,
  <><path d="M23 11Q31 3 40 11L55 26Q63 33 55 41L40 56Q32 63 24 56L9 41Q1 33 9 25Z"/></>,
  <><rect x="7" y="14" width="50" height="37" rx="18"/><path d="M32 8v9" stroke={ink} strokeWidth="4"/><circle cx="32" cy="7" r="4"/></>,
  <><path d="M4 36C4 25 9 19 19 19C27 0 50 9 49 23C64 24 64 52 44 52H19Q4 51 4 36Z"/></>,
  <><circle cx="32" cy="32" r="25"/><path d="M13 24Q30 12 49 20" fill="none" stroke={gray} strokeWidth="4" strokeLinecap="round"/></>
]
const eyes=[[32,34],[32,39],[43,37],[31,31],[35,34],[31,32],[33,36],[33,39],[32,32],[33,32],[32,35],[32,34]]
const colors=[
  ['墨色',''],['雾蓝','#5373ac'],['海蓝','#287b9a'],['松绿','#368479'],['苔绿','#708449'],['琥珀','#b48236'],
  ['赤陶','#bc664a'],['珊瑚','#c45660'],['蔷薇','#af5b85'],['藤紫','#8765ac'],['靛青','#656cc0'],['岩灰','#687687']
]
function avatarStyle(color?:string):CSSProperties{
  if(!color||!/^#[0-9a-f]{6}$/i.test(color))return {}
  const [r,g,b]=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4))
  const dark=r*.2126+g*.7152+b*.0722<.22
  const edge=dark?'#fff':'#17202b'
  return {'--face':color,'--paper':edge,'--geo':'color-mix(in srgb, '+color+' 55%, '+edge+')','--slate':'color-mix(in srgb, '+color+' 78%, '+edge+')'} as CSSProperties
}
export function Avatar({n=0,size=38,soft=false,color}:{n?:number;size?:number;soft?:boolean;color?:string}){
  const i=Math.abs(n)%shapes.length,[x,y]=eyes[i],gap=i===2?4.4:6.7
  return <span className={'avatar'+(soft?' soft':'')+(color?' colored':'')} style={{width:size,height:size,...avatarStyle(color)}}>
    <svg viewBox="0 0 64 64" fill={ink} aria-hidden="true">{shapes[i]}
      <g transform={'translate('+x+' '+y+')'} fill={paper}>
        <ellipse cx={-gap} cy={0} rx={i===2?1.9:2.5} ry={i%3===0?4:3.3}/>
        {i===5||i===10?<path d={'M'+(gap-3)+' 0h6'} stroke={paper} strokeLinecap="round" strokeWidth="3.2"/>:<ellipse cx={gap} cy={0} rx={i===2?1.9:2.5} ry={i%3===0?4:3.3}/>}
        {[3,5,7,11].includes(i)&&<path d="M-3 6q3.5 3.5 7 0" stroke={paper} strokeLinecap="round" strokeWidth="2" fill="none"/>}
      </g>
    </svg>
  </span>
}
export function Avatars({seats,max=5,size=32}:{seats:Seat[];max?:number;size?:number}){
  return <span className="stack" style={{'--size':size+'px'} as CSSProperties}>{seats.slice(0,max).map(s=><span key={s.id} title={s.name}><Avatar n={s.avatar} color={s.color} size={size}/></span>)}{seats.length>max&&<span>+{seats.length-max}</span>}</span>
}
export function ModeIcon({mode,size=17}:{mode:Mode;size?:number}){
  const Icon={talk:MessagesSquare,life:House,wolf:Moon,under:Fingerprint,soup:Soup,identity:ScanFace,models:Boxes}[mode]
  return <Icon size={size}/>
}
export function IconButton({label,className,children,...props}:ButtonHTMLAttributes<HTMLButtonElement>&{label:string}){
  return <button type="button" className={'iconBtn '+(className??'')} title={label} aria-label={label} {...props}>{children}</button>
}
export function Field({label,children,className='',optional}:{label:string;children:ReactNode;className?:string;optional?:ReactNode}){
  return <div className={'field '+className}><div className="field-name">{label}{optional}</div>{children}</div>
}
export function Select<T extends string>({value,set,values,labels,title,disabled=false}:{value:T;set:(v:T)=>void;values:readonly T[];labels?:Partial<Record<T,string>>;title?:string;disabled?:boolean}){
  return <div className="select"><select aria-label={title} value={value} disabled={disabled} onChange={e=>set(e.target.value as T)}>
    {values.map(v=><option value={v} key={v}>{labels?.[v]??v}</option>)}</select><ChevronDown size={14}/></div>
}
export function Segmented<T extends string>({items,value,set}:{items:readonly [T,ReactNode][];value:T;set:(v:T)=>void}){
  return <div className="segment">{items.map(([v,child])=><button key={v} type="button" onClick={()=>set(v)} aria-pressed={v===value}>{child}</button>)}</div>
}
export function Switch({value,set,label,disabled}:{value:boolean;set:(v:boolean)=>void;label:string;disabled?:boolean}){
  return <button type="button" role="switch" className="toggle" aria-label={label} aria-checked={value} onClick={()=>set(!value)} disabled={disabled}><span/></button>
}
export function TextSearch({value,set,hint='搜索'}:{value:string;set:(v:string)=>void;hint?:string}){
  return <div className="search"><Search size={16}/><input aria-label={hint} placeholder={hint} value={value} onChange={e=>set(e.target.value)} />{value&&<IconButton label="清空" onClick={()=>set('')}><X size={14}/></IconButton>}</div>
}
export function Modal({children,title,close,footer,width=530,back,extra,className=''}:{children:ReactNode;title:string;close:()=>void;footer?:ReactNode;width?:number;back?:()=>void;extra?:ReactNode;className?:string}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const d=ref.current!
    d.showModal()
    return ()=>d.close()
  },[])
  return <dialog aria-label={title} ref={ref} style={{width}} className={'modal '+className} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{
    if(e.target===ref.current){const b=ref.current!.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)close()}
  }}>
    <div className="modal-top">{back&&<IconButton label="上一步" onClick={back}><ChevronLeft/></IconButton>}<h2>{title}</h2><span className="grow"/>{extra}<IconButton label="关闭面板" onClick={close}><X size={19}/></IconButton></div>
    <div className="modal-content">{children}</div>
    {footer&&<div className="modal-foot">{footer}</div>}
  </dialog>
}
export function Confirm({title,detail,ok,close,submit,danger=false}:{title:string;detail:ReactNode;ok:string;close:()=>void;submit:()=>void;danger?:boolean}){
  return <Modal title={title} close={close} width={425} footer={<><button className="btn" onClick={close}>取消</button><button className={'btn '+(danger?'danger':'primary')} onClick={submit}>{ok}</button></>}><div className="confirmtext">{detail}</div></Modal>
}
export function AvatarPick({value,set,color,tint}:{value:number;set:(v:number)=>void;color?:string;tint:(v?:string)=>void}){
  const custom=color&&!colors.some(([,v])=>color===v)
  return <div className="avatar-options">
    <div className="avatar-choices">{shapes.map((_,n)=><button className={value===n?'chosen':''} key={n} type="button" aria-label={'头像 '+(n+1)} aria-pressed={value===n} onClick={()=>set(n)}><Avatar n={n} color={color} size={33}/></button>)}</div>
    <div className="color-choices" role="group" aria-label="头像颜色">
      {colors.map(([name,v])=><button key={name} aria-pressed={v===(color||'')} title={name} aria-label={name} type="button" onClick={()=>tint(v||undefined)}><i style={{background:v||'var(--ink)'}}/></button>)}
      <label title="自定义颜色" className={custom?'custom selected':'custom'}><i style={custom?{background:color}:undefined}/><input aria-label="自定义颜色" type="color" value={color||'#5373ac'} onChange={e=>tint(e.target.value)}/></label>
    </div>
  </div>
}
export function Choice({chosen,title,subtitle,icon,click}:{chosen?:boolean;title:string;subtitle?:string;icon:ReactNode;click:()=>void}){
  return <button className={'choice'+(chosen?' chosen':'')} type="button" onClick={click}>{icon}<span className="col grow"><strong>{title}</strong>{subtitle&&<span className="sub">{subtitle}</span>}</span>{chosen?<Check size={17}/>:<ChevronRight size={16}/>}</button>
}
export function Counter({value,set,min=1,max=12}:{value:number;set:(n:number)=>void;min?:number;max?:number}){
  return <div className="counter"><button type="button" disabled={value<=min} onClick={()=>set(value-1)}>−</button><b>{value}</b><button type="button" disabled={value>=max} onClick={()=>set(value+1)}><Plus size={15}/></button></div>
}
export function Status({text}:{text:string}){return <span className={'status'+(['已登录','已检测','已配置','已连接'].includes(text)?' good':['待登录','未找到','失败'].includes(text)?' warn':'')}><i/>{text}</span>}
export function CopyButton({text,label='复制'}:{text:string;label?:string}){
  const [ok,setOk]=useState(false)
  return <IconButton label={ok?'已复制':label} onClick={()=>desk.safe(rpc('copy',{text}).then(()=>{setOk(true);window.setTimeout(()=>setOk(false),1400)}))}>{ok?<Check size={15}/>:<Copy size={15}/>}</IconButton>
}
export const Markdown=memo(function Markdown({text}:{text:string}){
  const raw=marked.parse(text,{async:false,breaks:true,gfm:true})
  const body=DOMPurify.sanitize(raw,{ALLOWED_TAGS:['p','br','em','strong','del','blockquote','pre','code','ol','ul','li','hr','h1','h2','h3','h4','h5','h6','table','thead','tbody','tr','th','td','b','i','kbd','a'],ALLOWED_ATTR:['href'],ALLOW_DATA_ATTR:false})
  const ref=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    const root=ref.current!
    for(const pre of root.querySelectorAll('pre')){
      const btn=document.createElement('button');btn.textContent='复制';btn.className='copycode'
      const content=pre.textContent
      btn.onclick=()=>desk.safe(rpc('copy',{text:content}).then(()=>{btn.textContent='已复制';window.setTimeout(()=>btn.textContent='复制',1300)}))
      pre.append(btn)
    }
    return ()=>root.querySelectorAll('.copycode').forEach(e=>e.remove())
  },[body])
  return <div className="markdown" ref={ref} onClick={e=>{
    const a=(e.target as HTMLElement).closest('a')
    if(a){e.preventDefault();desk.safe(rpc('copy',{text:a.getAttribute('href')}).then(()=>desk.notify('链接已复制')))}
  }} dangerouslySetInnerHTML={{__html:body}}/>
})
