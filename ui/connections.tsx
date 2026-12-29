import {useEffect,useState} from 'react'
import {Check,Plug,ChevronRight,Plus,RefreshCw,Trash2,Copy as Duplicate,ArrowUpRight,Ellipsis,Cloud,SlidersHorizontal,X,LoaderCircle,Monitor,Server} from 'lucide-react'
import {desk} from './desk.ts'
import type {Config,Kind,Seat,Room} from './types.ts'
import {displayModel,localNames,effortText,isApi,asConfig,defaults} from './types.ts'
import {Field,Modal,Select,AvatarPick,IconButton,Status,Confirm,Switch,Avatar} from './widgets.tsx'
import {message,rpc,uid} from './bridge.ts'

const levels=['none','minimal','low','medium','high','xhigh','max','off']
export const buttons=(dismiss:()=>void,submit:()=>void,text='保存',disabled=false)=><><button className="btn" onClick={dismiss}>取消</button><button className="btn primary" onClick={submit} disabled={disabled}>{text}</button></>
function ModelFields({cfg,change,fetch=true}:{cfg:Config;change:(x:Partial<Config>)=>void;fetch?:boolean}){
  const [busy,setBusy]=useState(false),[info,setInfo]=useState('')
  const list=desk.catalogFor(cfg),choice=list.find(x=>x.id===cfg.model)
  const [manual,setManual]=useState(!choice&&!!cfg.model&&!isApi(cfg.kind))
  const efforts=choice?.efforts.length?choice.efforts:cfg.kind==='dsh'?['off','low','high','max']:cfg.kind==='agy'&&choice?[]:cfg.kind==='anthropic'?['low','medium','high','xhigh','max','off']:cfg.kind==='codex'?[...levels.slice(0,-1),'ultra','persistent']:levels
  const refresh=async()=>{
    setBusy(true);setInfo('')
    try{const count=await desk.listModels(cfg);setInfo('已获取 '+count+' 个模型');setManual(false)}
    catch(e){setInfo(message(e))}
    finally{setBusy(false)}
  }
  const listId='models-'+cfg.id
  return <><div className="grid2 modelgrid"><Field label="模型" optional={fetch&&<IconButton label="获取模型列表" disabled={busy} onClick={()=>void refresh()}><RefreshCw size={13} className={busy?'spin':''}/></IconButton>}>
    {(!list.length||manual||isApi(cfg.kind))?<><input aria-label="模型 ID" list={listId} placeholder={isApi(cfg.kind)?'模型 ID':'客户端默认'} maxLength={160} value={cfg.model} onChange={e=>change({model:e.target.value,effort:''})}/>
      <datalist id={listId}>{list.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</datalist></>
      :<Select title="模型" value={cfg.model} set={v=>{
        if(v==='__custom'){setManual(true);change({model:'',effort:''});return}
        const item=list.find(x=>x.id===v)
        change({model:v,effort:item?.efforts.includes(cfg.effort)?cfg.effort:(cfg.kind==='agy'?item?.efforts[0]??'':'')})
      }} values={[...new Set(['',...list.map(x=>x.id),cfg.model,'__custom'])]} labels={{'':'客户端默认',__custom:'手动填写…',...Object.fromEntries(list.map(x=>[x.id,x.name]))}}/>}
  </Field>
  <Field label="推理等级"><Select title="推理等级" value={cfg.effort} values={[...new Set([...(cfg.kind==='agy'&&choice?.efforts.length?[]:['']),...efforts,cfg.effort])]} labels={effortText} set={v=>change({effort:v})}/></Field></div>
  {info&&<div className="note">{info}</div>}</>
}
export function Binding({seat,change,list=desk.lib.configs}:{seat:Seat;change:(x:Partial<Seat>)=>void;list?:Config[]}){
  const cfg=list.find(c=>c.id===seat.source)
  return <div className="block">
    <Field label="模型连接"><Select title="模型连接" values={list.map(c=>c.id)} labels={Object.fromEntries(list.map(c=>[c.id,c.name+' · '+localNames[c.kind]]))} value={cfg?.id??''} set={source=>change({source,model:undefined,effort:undefined})}/></Field>
    {cfg&&<ModelFields key={cfg.id} cfg={asConfig(seat,list)} change={x=>change({model:x.model??seat.model??cfg.model,effort:x.effort??seat.effort??cfg.effort})}/>}
    {cfg&&seat.model!==undefined&&<button type="button" className="inline align-start" onClick={()=>change({model:undefined,effort:undefined})}>跟随连接默认值</button>}
  </div>
}
export function SeatEditor({value,close,room,onSave,onDelete,scope='角色卡'}:{value:Seat;close:()=>void;room?:Room;onSave:(s:Seat)=>void;onDelete?:()=>void;scope?:string}){
  const card=desk.lib.cards.find(x=>x.id===value.id)
  const local=!!room||scope==='本次组队'
  const [s,set]=useState(()=>({...value,tone:local&&!value.localPersona&&card?card.tone:value.tone})),[remove,del]=useState(false)
  const patch=(data:Partial<Seat>)=>set(x=>({...x,...data}))
  const roster=(room?.game??room?.party)?.players.map(p=>p.seat)??room?.seats??desk.lib.cards
  const duplicate=roster.some(m=>m.id!==s.id&&m.name===s.name.trim())||room?.user===s.name.trim()
  const valid=s.name.trim()&&!duplicate&&!s.name.includes('@')&&!!desk.lib.configs.find(c=>c.id===s.source)
  return <Modal title={scope} close={close} width={536} className="seat-modal" footer={<>{onDelete&&<IconButton label="删除角色" className="red mr-auto" onClick={()=>del(true)}><Trash2 size={17}/></IconButton>}{buttons(close,()=>{onSave({...s,name:s.name.trim(),job:s.job.trim()||'伙伴'});close()},'保存',!valid)}</>}>
    <div className="row form-head"><Avatar n={s.avatar} color={s.color} size={66} soft/><Field label="名字" className="grow"><input aria-label="名字" placeholder="角色名" maxLength={18} value={s.name} onChange={e=>patch({name:e.target.value})}/></Field><Field label="身份" className="grow"><input aria-label="身份" maxLength={16} value={s.job} onChange={e=>patch({job:e.target.value})}/></Field></div>
    {duplicate&&<div className="errorText">名字已被使用</div>}
    <AvatarPick value={s.avatar} set={avatar=>patch({avatar})} color={s.color} tint={color=>patch({color})}/>
    <Field label="一句话介绍"><input aria-label="一句话介绍" maxLength={46} value={s.bio} onChange={e=>patch({bio:e.target.value})}/></Field>
    <Field label={local?'本房间人设':'永久设定'} optional={local&&card&&s.localPersona&&<button className="inline" onClick={()=>patch({tone:card.tone,localPersona:false})}>恢复永久设定</button>}><textarea aria-label="角色设定" value={s.tone} rows={3} maxLength={5000} onChange={e=>patch({tone:e.target.value,localPersona:local})}/></Field>
    <Field label="感兴趣的话题"><input aria-label="感兴趣的话题" placeholder="电影、旅行、摄影" maxLength={400} value={s.interest} onChange={e=>patch({interest:e.target.value})}/></Field>
    <div className="divider"/><Binding seat={s} change={patch}/>
    {remove&&<Confirm title="删除角色卡？" detail={s.name+' 仍会留在已有房间里。'} ok="删除" danger close={()=>del(false)} submit={()=>{onDelete?.();close()}}/>}
  </Modal>
}

const protocols:Kind[]=['chat','responses','anthropic']
const apiOptions=[
  {name:'OpenAI 兼容',base:'',kind:'chat',model:''},
  {name:'OpenAI',base:'https://api.openai.com/v1',kind:'responses',model:''},
  {name:'Anthropic',base:'https://api.anthropic.com/v1',kind:'anthropic',model:''},
  {name:'Ollama',base:'http://127.0.0.1:11434/v1',kind:'chat',model:''},
  {name:'LM Studio',base:'http://127.0.0.1:1234/v1',kind:'chat',model:''},
  {name:'火山方舟',base:'https://ark.cn-beijing.volces.com/api/v3',kind:'chat',model:''},
  {name:'DeepSeek API',base:'https://api.deepseek.com/v1',kind:'chat',model:'deepseek-flash'}
] as const
export const apiDefault=():Config=>({id:uid(),name:'',kind:'chat',model:'',effort:'',base:'',stream:true})
type Numeric='temperature'|'topP'|'maxTokens'|'frequency'|'presence'|'seed'
const limits:[Numeric,string,number,number,number][]=[
  ['temperature','温度',0,2,.1],['topP','Top P',0,1,.05],['maxTokens','最大输出',1,262144,1],['frequency','频率惩罚',-2,2,.1],['presence','存在惩罚',-2,2,.1],['seed','随机种子',0,2147483647,1]
]
export function ConnectionEditor({value,close}:{value:Config;close:()=>void}){
  const [c,set]=useState(()=>({...value})),[key,setKey]=useState(''),[busy,wait]=useState(''),[msg,show]=useState(''),[confirm,ask]=useState(false)
  const exists=desk.lib.configs.some(x=>x.id===c.id)
  const builtIn=defaults.some(x=>x.id===c.id)
  const remote=isApi(c.kind)
  const patch=(diff:Partial<Config>)=>{set(x=>({...x,...diff}));show('')}
  const [preset,setPreset]=useState(0)
  const [removeKey,remove]=useState(false)
  const savedConfig=desk.lib.configs.find(x=>x.id===c.id)
  const changedAddress=c.base?.trim().replace(/\/$/,'')!==savedConfig?.base?.trim().replace(/\/$/,'')
  const save=async()=>{
    if(!c.name.trim())throw new Error('请输入连接名称')
    if(desk.lib.configs.some(x=>x.id!==c.id&&x.name===c.name.trim()))throw new Error('连接名称已存在')
    if(remote){
      const url=new URL(c.base!.trim())
      if(url.username||url.password||url.search||url.hash||!(url.protocol==='https:'||url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)))throw new Error('请使用 HTTPS 或本机 HTTP，地址中不能包含密钥或查询参数')
      if(c.extra?.trim()){
        let obj
        try {obj=JSON.parse(c.extra)}catch{throw new Error('附加参数需为 JSON 对象')}
        if(!obj||Array.isArray(obj)||typeof obj!=='object'||Object.keys(obj).some(k=>/api.?key|authorization|secret|password|headers|^token$/i.test(k)))throw new Error('检查附加参数，不可在此填写密钥')
        if(Object.keys(obj).some(k=>/^(model|stream|input|messages|tools?|tool_choice|store|instructions|conversation|previous_response_id|session_id|background)$/i.test(k)))throw new Error('附加参数不能替换模型、会话、消息或工具设置')
      }
      for(const [k,label,min,max,step] of limits)if(c[k]!==undefined&&(!Number.isFinite(c[k])||c[k]!<min||c[k]!>max||step===1&&!Number.isInteger(c[k])))throw new Error(label+' 应在 '+min+' 和 '+max+' 之间')
      if(key.trim()||removeKey||changedAddress&&savedConfig?.hasKey){
        await rpc('key',{key:c.id,base:c.base,value:removeKey?'':key.trim()})
        c.hasKey=!removeKey&&!!key.trim()
        setKey('');remove(false)
      }
    }
    const cfg={...c,model:c.model.trim(),name:c.name.trim(),base:c.base?.trim()}
    const index=desk.lib.configs.findIndex(x=>x.id===c.id)
    if(index>=0)desk.lib.configs[index]=cfg
    else desk.lib.configs.push(cfg)
    desk.lib.selected.forEach(s=>{if(s.id==='m-'+c.id)s.name=cfg.name})
    desk.saveLib()
    return cfg
  }
  const run=async(kind:string)=>{
    wait(kind);show('')
    try{
      const config=await save()
      if(kind==='save'){close();return}
      if(kind==='models'){const n=await desk.listModels(config);show('已保存，获取到 '+n+' 个模型');return}
      const reply=await rpc<string>('ask',{config,prompt:'只回复「连接成功」。请勿调用工具或访问文件。'})
      show('模型回复 · '+reply.slice(0,100))
    }catch(e){show(message(e))}
    finally{wait('')}
  }
  const login=async()=>{
    wait('login');show('')
    try{await rpc('login');await desk.rescan();show(desk.status(c))}
    catch(e){show(message(e))}
    finally{wait('')}
  }
  const destroy=async()=>{
    if([...desk.lib.cards,...desk.lib.teams.flatMap(t=>t.seats)].some(p=>p.source===c.id)){show('仍有角色或队伍使用这个连接，请先更换模型');ask(false);return}
    if(c.hasKey&&savedConfig?.base)await rpc('key',{key:c.id,base:savedConfig.base,value:''})
    desk.lib.configs=desk.lib.configs.filter(x=>x.id!==c.id)
    desk.lib.selected=desk.lib.selected.filter(x=>x.source!==c.id)
    desk.saveLib();close()
  }
  const disabled=!!busy||!c.name.trim()||remote&&(!c.base?.trim()||!c.model.trim())
  return <Modal title={exists?'编辑连接':remote?'添加 API':'新建连接'} width={552} close={close} footer={<>
    {exists&&!builtIn&&<IconButton className="red" label="移除连接" onClick={()=>ask(true)}><Trash2 size={16}/></IconButton>}
    <button className="btn textbtn mr-auto" onClick={()=>void run('test')} title="保存连接并发送一条短消息，使用现有额度" disabled={disabled}>{busy==='test'?<LoaderCircle className="spin"/>:<Plug size={15}/>}保存并试发</button>
    {buttons(close,()=>void run('save'),'保存',disabled)}</>}>
    {!exists&&remote&&<Field label="服务预设"><Select title="服务预设" value={String(preset)} values={apiOptions.map((_,i)=>String(i))} labels={Object.fromEntries(apiOptions.map((o,i)=>[i,o.name]))} set={i=>{const v=apiOptions[+i];setPreset(+i);setKey('');patch({...v,effort:''})}}/></Field>}
    <div className="grid2"><Field label="连接名称"><input aria-label="连接名称" value={c.name} maxLength={32} onChange={e=>patch({name:e.target.value})} placeholder="我的模型"/></Field>
    {remote?<Field label="API 协议"><Select title="API 协议" value={c.kind} set={kind=>patch({kind,effort:''})} values={protocols} labels={localNames}/></Field>
      :<Field label="本机客户端"><div className="valuebox">{localNames[c.kind]}<Status text={desk.status(c)}/></div></Field>}</div>
    {!remote&&c.kind==='dsh'&&<Field label="DSH 渠道"><Select title="DSH 渠道" value={c.route??'account'} values={['account','api']} labels={{account:'DeepSeek 账号',api:'DSH 已配置的 API'}} set={route=>patch({route})}/></Field>}
    {c.kind==='doubao'&&desk.status(c)!=='已登录'&&<div className="row"><button className="btn" onClick={()=>void login()} disabled={!!busy}>登录豆包 CLI <ArrowUpRight size={15}/></button><button className="btn" onClick={()=>desk.safe(desk.rescan())}>刷新状态</button></div>}
    {remote&&<><Field label="接口地址"><input aria-label="接口地址" placeholder="https://…/v1" value={c.base??''} onChange={e=>patch({base:e.target.value})} autoComplete="off" spellCheck={false}/></Field>
      <Field label="API 密钥" optional={c.hasKey&&<button className="inline" onClick={()=>{remove(!removeKey);setKey('')}}>{removeKey?'保留密钥':'清除密钥'}</button>}>
        <input type="password" aria-label="API 密钥" autoComplete="new-password" spellCheck={false} placeholder={removeKey?'保存后清除':changedAddress&&savedConfig?.hasKey?'地址已变更，请重新输入':c.hasKey?'已加密保存':'本地服务可留空'} value={key} onChange={e=>{setKey(e.target.value);remove(false)}}/>
      </Field></>}
    <ModelFields cfg={c} change={patch} fetch={!remote}/>
    {remote&&<>
      <div className="row">
        <button className="inline" onClick={()=>void run('models')} disabled={!c.name.trim()||!c.base?.trim()||!!busy}><RefreshCw size={13} className={busy==='models'?'spin':''}/>保存并获取模型</button>
        <div className="grow"/><span>流式回复</span><Switch label="流式回复" value={!!c.stream} set={stream=>patch({stream})}/>
      </div>
      <details><summary><SlidersHorizontal size={15}/>生成参数<ChevronRight size={15}/></summary>
        <div className="grid3">{limits.filter((_,i)=>c.kind==='chat'||i<3).map(([k,label,min,max,step])=><Field key={k} label={label}><input aria-label={label} type="number" placeholder="默认" value={c[k]??''} min={min} max={max} step={step} onChange={e=>patch({[k]:e.target.value===''?undefined:e.target.valueAsNumber})}/></Field>)}</div>
        {c.kind==='chat'&&<div className="row"><span>使用 max_completion_tokens</span><span className="grow"/><Switch label="max_completion_tokens" value={!!c.completionTokens} set={completionTokens=>patch({completionTokens})}/></div>}
        <Field label="附加参数 · JSON"><textarea aria-label="附加参数" rows={3} placeholder="{}" className="mono" spellCheck={false} value={c.extra??''} onChange={e=>patch({extra:e.target.value})}/></Field>
      </details>
    </>}
    {msg&&<div className="note" role="status">{msg}</div>}
    {confirm&&<Confirm title="移除连接？" detail="已保存的密钥也将清除，已有房间中的对应伙伴需要重新绑定。" danger ok="移除" close={()=>ask(false)} submit={()=>desk.safe(destroy())}/>}
  </Modal>
}
export function Connections(){
  const [edit,setEdit]=useState<Config|null>(null),[busy,setBusy]=useState(false)
  const refresh=()=>{setBusy(true);desk.safe(desk.rescan().finally(()=>setBusy(false)))}
  useEffect(()=>{if(!desk.clients.length)refresh()},[])
  return <div className="scroll page"><div className="narrow">
    <div className="page-title"><h1>模型连接</h1><span className="grow"/><IconButton label="重新检测" onClick={refresh} disabled={busy}><RefreshCw className={busy?'spin':''} size={17}/></IconButton><button className="btn primary" onClick={()=>setEdit(apiDefault())}><Plus size={16}/>添加 API</button></div>
    {[false,true].map(remote=><section className="list-section" key={String(remote)}>
      <h3>{remote?<Cloud/>:<Monitor/>}{remote?'自定义 API':'本机客户端'}</h3>
      <div className="groupbox">
        {desk.lib.configs.filter(c=>isApi(c.kind)===remote).map(c=><div className="row config-line" key={c.id}>
          <button className="row grow" onClick={()=>setEdit(c)}><span className="service">{remote?<Server size={19}/>:<Avatar n={['dsh','codex','agy','doubao'].indexOf(c.kind)+1} size={27}/>}</span>
            <span className="col grow"><strong>{c.name}</strong><span className="sub">{displayModel(c)}{c.effort?' · '+effortText[c.effort]:''}</span></span>
            <Status text={desk.status(c)}/></button>
          {c.kind==='doubao'&&desk.status(c)==='待登录'&&<button className="btn mini" onClick={()=>desk.safe(rpc('login').then(()=>desk.rescan()))}>登录</button>}
          <IconButton label={'复制配置 '+c.name} onClick={()=>setEdit({...c,id:uid(),name:c.name+' 副本',hasKey:false})}><Duplicate size={15}/></IconButton>
          <IconButton label={'设置 '+c.name} onClick={()=>setEdit(c)}><Ellipsis size={18}/></IconButton>
        </div>)}
        {remote&&<button className="row add-conn" onClick={()=>setEdit(apiDefault())}><Plus size={17}/>添加自定义模型</button>}
      </div>
    </section>)}
    {edit&&<ConnectionEditor value={edit} close={()=>setEdit(null)}/>}
  </div></div>
}
export function ConfigBadge({seat,click}:{seat:Seat;click:()=>void}){
  const config=desk.lib.configs.find(c=>c.id===seat.source)
  return <button className="row modelbadge" onClick={click}>{config?<Check size={13}/>:<X size={13}/>}<span>{config?displayModel(asConfig(seat,desk.lib.configs)):'待配置'}</span></button>
}
