import {useState} from 'react'
import {Plus,X,ArrowRight,Check,Bookmark,Ellipsis,ChevronDown,Trash2,UsersRound,SlidersHorizontal,ChevronRight,Search,ArrowUpRight,RefreshCw} from 'lucide-react'
import type {Seat,Team,Config,Mode,Strategy,World,Room} from './types.ts'
import {bindLabel,modes,modelSeat,strategyNames,worlds,localNames,effortText,isApi} from './types.ts'
import {desk} from './desk.ts'
import {SeatEditor,ConnectionEditor,apiDefault,buttons} from './connections.tsx'
import {Avatar,Avatars,IconButton,Field,Segmented,Confirm,Modal,TextSearch,Select,Switch,ModeIcon,Counter} from './widgets.tsx'
import {message,uid} from './bridge.ts'
import {rules,commonRules} from './wolf.ts'
import {UnderSetup,SoupSetup} from './partysetup.tsx'
import type {UnderOptions,SoupOptions} from './party.ts'
import {distinctModels} from './mystery.ts'
import type {Variant} from './mystery.ts'

export function StrategyFields({value,limit,change}:{value:Strategy;limit:number;change:(s:Strategy,n:number)=>void}){
  return <div className="row spread">
    <Field label="发言方式" className="grow"><Select title="发言方式" values={['natural','order','together','mention']} value={value} labels={strategyNames} set={v=>change(v,limit)}/></Field>
    {value==='natural'&&<Field label="每轮最多发言"><Counter value={limit} set={n=>change(value,n)}/></Field>}
  </div>
}
export function Setup({initial,close,again}:{initial:Seat[];close:()=>void;again?:Room}){
  const [mode,setMode]=useState<Mode|null>(again?.mode??null),[name,setName]=useState(again?.name??'')
  const [seats,setSeats]=useState(()=>structuredClone(initial).map(s=>{
    const card=desk.lib.cards.find(x=>x.id===s.id)
    return card&&!s.localPersona?{...s,tone:card.tone}:s
  }))
  const [context,setContext]=useState(again?.context??''),[edit,openEdit]=useState<Seat|null>(null)
  const [style,change]=useState(again?.strategy??desk.lib.strategy),[limit,cap]=useState(again?.limit??desk.lib.limit)
  const [size,setSize]=useState<6|9>(again?.game?.size??(initial.length>5?9:6))
  const [watch,setWatch]=useState(again?.game?!again.game.me:[6,9].includes(initial.length)),[local,setLocal]=useState(again?.game?.players.some(p=>p.seat.manual)??false)
  const u=again?.party?.type==='under'?again.party:undefined,h=again?.party?.type==='soup'?again.party:undefined
  const [under,setUnder]=useState<UnderOptions>({size:u?.players.length??Math.min(12,Math.max(6,seats.length+1)),watch:u?!u.me:seats.length>=12,blank:u?.blank??false})
  const [soup,setSoup]=useState<SoupOptions>({mode:h?!h.me?'watch':h.me===h.host?'host':'play':'play',host:seats[h?h.host-1-(h.me?1:0):0]?.id??seats[0].id,topic:-1})
  const [setting,setSetting]=useState(0),[world,setWorld]=useState<World>(()=>({day:1,place:worlds[0].place,time:worlds[0].time,setting:worlds[0].setting,userRole:worlds[0].userRole,roles:{},bonds:{},notes:[]}))
  const [err,warn]=useState('')
  const [identity,disguise]=useState<Variant>(again?.mode==='identity'?again.mystery!.variant:'human')
  const [guess,variant]=useState<Variant>(again?.mode==='models'?again.mystery!.variant:'blind')
  const [table,setTable]=useState(again?.mystery?.players.length??Math.min(12,Math.max(4,seats.length+1)))
  const [rounds,setRounds]=useState(again?.mystery?.limit??3)
  const models=mode==='models'?distinctModels(seats.filter(s=>desk.lib.configs.some(c=>c.id===s.source)),desk.lib.configs):[]
  const extra=desk.lib.configs.filter(c=>c.model&&!seats.some(s=>s.source===c.id&&(!s.model||s.model===c.model)))
  const [advanced,toggle]=useState(false)
  const names={talk:seats.slice(0,3).map(s=>s.name).join('、')+(seats.length>3?'等的群聊':'的群聊'),life:setting===3?'新世界':worlds[setting].name,wolf:size+' 人狼人杀',under:under.size+' 人谁是卧底',soup:'海龟汤',identity:identity==='human'?'找出真人':'谁在演 AI',models:guess==='blind'?'模型盲测':'模型竞猜'}
  const choose=(v:Mode)=>{setMode(v);setName('');warn('');toggle(false)}
  const allowed=mode==='identity'?seats.length<table:mode==='models'?models.length>=2&&seats.every(s=>desk.lib.configs.some(c=>c.id===s.source)):mode==='life'?!!world.setting.trim():mode==='wolf'?seats.length<=(watch?size:size-1):
    mode==='under'?seats.length<=under.size-(under.watch?0:1)&&(!under.custom||under.custom.every(t=>t.trim())):
    mode==='soup'&&soup.mode==='host'&&soup.custom?!!soup.custom.answer.trim()&&!!soup.custom.face.trim():true
  const start=()=>{
    if(!mode||!allowed)return
    try{
      const r=desk.create({name:name.trim()||names[mode],mode,seats,context,world:mode==='life'?world:undefined,wolf:mode==='wolf'?{size,watch,local}:undefined,
        mystery:mode==='identity'||mode==='models'?{variant:mode==='identity'?identity:guess,size:table,rounds}:undefined,
        under:mode==='under'?under:undefined,soup:mode==='soup'?{...soup,custom:soup.mode==='host'&&soup.custom?{...soup.custom,title:soup.custom.title.trim()||'无题'}:undefined}:undefined})
      r.strategy=style;r.limit=limit;desk.update(r);close()
    }catch(e){warn(message(e))}
  }
  const modeTitles={talk:'开始聊天',life:'进入世界',wolf:'发牌',under:'发词',soup:'开局',identity:'抽取身份',models:'开始猜模型'}
  const kinds:Mode[]=['talk','life','wolf','under','soup','identity','models']
  const players=watch?size:size-1
  return <Modal title={mode?modes[mode]:'选择玩法'} close={close} width={548} back={mode?()=>{setMode(null);warn('')}:undefined} footer={mode?buttons(close,start,modeTitles[mode],!allowed):undefined}>
    {!mode?<><div className="roster">{seats.map(s=><button key={s.id} title={s.name+' · '+bindLabel(s,desk.lib.configs)} onClick={()=>openEdit(s)}><Avatar n={s.avatar} color={s.color} size={28}/>{s.name}</button>)}</div>
      <div className="mode-grid">{kinds.map(k=><button key={k} className="mode-card" onClick={()=>choose(k)}><div className="row"><ModeIcon mode={k} size={25}/><ArrowUpRight size={16}/></div><strong>{modes[k]}</strong><span className="sub">{{talk:'话题讨论、自由接话',life:'角色扮演、关系与记忆',wolf:'6 人快局、9 人警长局',under:'描述与投票、白板局',soup:'猜谜、出题或旁观',identity:'找真人、识破模仿者',models:'盲测配对、同桌竞猜'}[k]}</span></button>)}</div>
    </>:<>
      <Field label={mode==='life'?'世界名称':'房间名称'}><input aria-label="房间名称" maxLength={45} value={name} placeholder={names[mode]} onChange={e=>setName(e.target.value)}/></Field>
      {mode==='talk'&&<>
        <StrategyFields value={style} limit={limit} change={(s,n)=>{change(s);cap(n)}}/>
        <Field label="房间约定"><textarea rows={3} maxLength={4000} value={context} placeholder="想讨论的话题、希望大家遵守的约定" onChange={e=>setContext(e.target.value)}/></Field>
      </>}
      {mode==='life'&&<>
        <Field label="生活场景"><Select title="生活场景" values={worlds.map((_,i)=>String(i))} labels={Object.fromEntries(worlds.map((t,i)=>[i,t.name]))} value={String(setting)} set={v=>{
          const t=worlds[+v];setSetting(+v);setWorld({...world,setting:t.setting,userRole:t.userRole,place:t.place,time:t.time})
        }}/></Field>
        <Field label="背景"><textarea aria-label="背景" rows={3} maxLength={8000} value={world.setting} onChange={e=>setWorld({...world,setting:e.target.value})}/></Field>
        <div className="grid2"><Field label="地点"><input aria-label="地点" maxLength={50} value={world.place} onChange={e=>setWorld({...world,place:e.target.value})}/></Field>
          <Field label="时间"><input aria-label="时间" maxLength={50} value={world.time} onChange={e=>setWorld({...world,time:e.target.value})}/></Field></div>
        <Field label="我的身份"><input aria-label="我的身份" maxLength={100} value={world.userRole} onChange={e=>setWorld({...world,userRole:e.target.value})}/></Field>
        <details open><summary>伙伴身份与初始关系<ChevronRight size={15}/></summary>
          {seats.map(s=><div className="row role-row" key={s.id}><span className="row"><Avatar n={s.avatar} color={s.color} size={24}/>{s.name}</span>
            <input aria-label={s.name+'的身份'} placeholder={s.job} maxLength={100} value={world.roles[s.id]??''} onChange={e=>setWorld({...world,roles:{...world.roles,[s.id]:e.target.value}})}/>
            <input aria-label={s.name+'的关系'} placeholder="刚认识" maxLength={220} value={world.bonds[s.id]??''} onChange={e=>setWorld({...world,bonds:{...world.bonds,[s.id]:e.target.value}})}/></div>)}
        </details>
      </>}
      {mode==='identity'&&<>
        <Field label="玩法"><Segmented value={identity} items={[['human','找出真人'],['robot','谁在演 AI']]} set={disguise}/></Field>
        <div className="row"><b className="grow">人数</b><Counter min={Math.min(12,Math.max(3,seats.length+1))} max={12} value={table} set={setTable}/></div>
        <div className="rules">{identity==='human'?'你是唯一的真人。所有人用随机身份回答同一道题，你要躲过其他人的票。':'一人故意用机器口吻回答，你和其他玩家要找出模仿者。'}<br/>最多三题 · 同时投票{table>seats.length+1?' · 自动补位 '+(table-seats.length-1)+' 人':''}</div>
        {!allowed&&<div className="errorText">需要为你的角色保留一个席位</div>}
      </>}
      {mode==='models'&&<>
        <Field label="玩法"><Segmented value={guess} items={[['blind','盲测配对'],['contest','一起竞猜']]} set={variant}/></Field>
        {guess==='contest'&&<div className="row"><b className="grow">题数</b><Counter min={1} max={10} value={rounds} set={setRounds}/></div>}
        <div className="rules">{guess==='blind'?'同题匿名作答，最多追问两次。每个答案对应一款模型。':'每轮随机抽一款模型回答。你和伙伴独立竞猜，每猜中一次得 1 分。'}</div>
        <Field label="候选模型"><div className="roster">{models.map(d=><span key={d.label}>{d.label}</span>)}</div></Field>
        {models.length<seats.length&&<span className="sub">同名模型只取首个席位</span>}
        {!allowed&&<div className="errorText">至少需要两款不同的可用模型</div>}
        {extra.length>0&&seats.length<12&&<div className="roster">{extra.map(c=><button key={c.id} onClick={()=>setSeats([...seats,modelSeat(c)])}><Plus size={13}/>{bindLabel(modelSeat(c),desk.lib.configs)}</button>)}</div>}
      </>}
      {mode==='under'&&<UnderSetup value={under} set={setUnder} count={seats.length}/>}
      {mode==='soup'&&<SoupSetup value={soup} set={setSoup} seats={seats}/>}
      {mode==='wolf'&&<>
        <div className="grid2"><Field label="版型"><Segmented value={String(size)} items={[['6','6 人快局'],['9','9 人警长局']]} set={v=>setSize(+v as 6|9)}/></Field>
          <Field label="我的视角"><Segmented value={watch?'watch':'play'} items={[['play','亲自下场'],['watch','旁观']]} set={v=>setWatch(v==='watch')}/></Field></div>
        <div className="rules">{rules(size)}<br/>{commonRules}</div>
        <div className="row"><div className="grow col"><strong>本地规则玩家</strong><span className="sub">{local?'整局不调用模型':'夜间行动、发言和投票均会调用模型'}</span></div>
          <Switch label="本地规则玩家" value={local} set={setLocal}/></div>
        {!allowed?<div className="errorText">已选伙伴超过 {players} 个可用席位</div>:<div className="textline">{seats.length<players?'按当前队伍顺序补足 '+(players-seats.length)+' 个独立席位':'队伍已满席'}</div>}
      </>}
      <button type="button" className="row foldTitle" onClick={()=>toggle(!advanced)}><SlidersHorizontal size={15}/>席位设置<span className="grow"/><Avatars seats={seats} size={24}/><ChevronDown size={15}/></button>
      {advanced&&<div className="groupbox">{seats.map(s=><button className="row personline" key={s.id} onClick={()=>openEdit(s)}><Avatar n={s.avatar} color={s.color} size={29}/><span className="grow">{s.name}</span><span className="sub">{bindLabel(s,desk.lib.configs)}</span><ChevronRight size={14}/></button>)}</div>}
      {err&&<div className="errorText">{err}</div>}
    </>}
    {edit&&<SeatEditor value={edit} scope="本次组队" onSave={s=>setSeats(seats.map(v=>v.id===s.id?s:v))} close={()=>openEdit(null)}/>}
  </Modal>
}
function TeamName({seats,update,close}:{seats:Seat[];update?:Team;close:()=>void}){
  const [name,setName]=useState(update?.name??'')
  return <Modal title={update?'重命名队伍':'保存队伍'} width={405} close={close} footer={buttons(close,()=>{if(update){update.name=name.trim();desk.saveLib()}else desk.saveTeam(name.trim(),seats);close();desk.notify('队伍已保存')},'保存',!name.trim())}>
    <div className="roster">{seats.map(s=><span key={s.id}><Avatar n={s.avatar} color={s.color} size={28}/>{s.name}</span>)}</div>
    <input autoFocus aria-label="队伍名称" value={name} maxLength={32} placeholder="队伍名称" onChange={e=>setName(e.target.value)}/>
  </Modal>
}
export function Teams(){
  const [edit,rename]=useState<Team|null>(null),[remove,del]=useState<Team|null>(null),[team,start]=useState<Team|null>(null)
  return <div className="scroll page"><div className="narrow"><div className="page-title"><h1>我的队伍</h1><span className="grow"/><button className="btn" onClick={()=>desk.setPage('home')}><Plus size={15}/>新组队伍</button></div>
    {!desk.lib.teams.length&&<div className="blank"><UsersRound size={36}/><b>还没有保存的队伍</b><button className="btn primary" onClick={()=>desk.setPage('home')}>去伙伴大厅</button></div>}
    <div className="teams-list">{desk.lib.teams.map(t=><div className="team groupbox" key={t.id}>
      <div className="row"><Avatars seats={t.seats} max={8} size={40}/><div className="grow"/><IconButton label="重命名" onClick={()=>rename(t)}><Ellipsis size={19}/></IconButton><IconButton label="移除队伍" onClick={()=>del(t)}><Trash2 size={15}/></IconButton></div>
      <h2>{t.name}</h2><p className="sub clip">{t.seats.map(s=>s.name).join('、')}</p>
      <div className="row"><button className="btn mini" onClick={()=>{desk.lib.selected=structuredClone(t.seats);desk.saveLib();desk.setPage('home')}}>调整成员</button>
        <button className="btn primary mini" onClick={()=>start(t)}>选择玩法 <ArrowRight size={15}/></button></div>
    </div>)}</div>
    {edit&&<TeamName update={edit} seats={edit.seats} close={()=>rename(null)}/>}
    {team&&<Setup initial={team.seats} close={()=>start(null)}/>}
    {remove&&<Confirm title="移除队伍？" detail="已有房间将保留。" ok="移除" danger close={()=>del(null)} submit={()=>{desk.lib.teams=desk.lib.teams.filter(x=>x.id!==remove.id);desk.saveLib();del(null)}}/>}
  </div></div>
}

function ModelPicker({close}:{close:()=>void}){
  const [id,setId]=useState(desk.lib.configs[0].id),[q,find]=useState(''),[err,warning]=useState(''),[busy,setBusy]=useState(false)
  const c=desk.lib.configs.find(x=>x.id===id)!
  const list=desk.catalogFor(c)
  const items=(list.length?list:c.model?[{id:c.model,name:bindLabel(modelSeat(c),desk.lib.configs),efforts:[]}]:[]).filter(m=>(m.name+' '+m.id).toLowerCase().includes(q.trim().toLowerCase()))
  const refresh=async()=>{
    setBusy(true);warning('')
    try{await desk.listModels(c)}catch(e){warning(message(e))}finally{setBusy(false)}
  }
  return <Modal title="选择具体模型" close={close} width={650} footer={<><span className="sub mr-auto">已选 {desk.lib.selected.length} 位伙伴</span><button className="btn primary" onClick={close}>完成</button></>}>
    <div className="row">
      <Select title="提供方" value={id} values={desk.lib.configs.map(c=>c.id)} labels={Object.fromEntries(desk.lib.configs.map(a=>[a.id,a.name]))} set={v=>{setId(v);find('');warning('')}}/>
      <TextSearch value={q} set={find} hint="模型名称或 ID"/>
      <IconButton label="刷新可用模型" disabled={busy} onClick={()=>void refresh()}><RefreshCw size={17} className={busy?'spin':''}/></IconButton>
    </div>
    {err&&<div className="errorText">{err}</div>}
    <div className="variants">
      {!items.length&&<div className="note">{q?'没有匹配结果':desk.status(c)==='待登录'?'需要先在模型连接中登录':'没有可用的模型列表'}</div>}
      {items.map(m=>{
        const opts=m.efforts.length?m.efforts:isApi(c.kind)?[...new Set([c.effort,'','low','medium','high'])]:[c.effort]
        return <div key={m.id} className="variant">
          <div className="col grow"><strong>{m.name}</strong><small className="sub">{m.id}</small></div>
          <div className="options">{opts.map(t=>{
            const code='variant-'+c.id+'-'+m.id+'-'+t
            const active=desk.lib.selected.some(s=>s.id===code)
            const name=m.name+(t?' · '+(effortText[t]??t):'')
            return <button key={t} className={'btn mini'+(active?' active':'')} title={name} aria-label={name} aria-pressed={active} onClick={()=>desk.toggle({...modelSeat(c),id:code,model:m.id,effort:t,name})}>{active&&<Check size={12}/>}{effortText[t]??t}</button>
          })}</div>
        </div>
      })}
    </div>
  </Modal>
}
export function Lobby(){
  const lib=desk.lib,tab=lib.chosenTab??'roles'
  const [q,search]=useState(''),[edit,editSeat]=useState<Seat|null>(null),[connection,config]=useState<Config|null>(null),[setup,start]=useState(false),[team,saveTeam]=useState(false)
  const [expanded,expand]=useState(false)
  const [picker,showPicker]=useState(false)
  const seats=(tab==='roles'?lib.cards:lib.configs.map(modelSeat)).filter(s=>
    [s.name,s.job,s.interest,s.bio,bindLabel(s,lib.configs),s.source].join(' ').toLowerCase().includes(q.trim().toLowerCase()))
  const selected=lib.selected
  const changeCard=(s:Seat)=>{
    const index=lib.cards.findIndex(x=>x.id===s.id)
    if(index<0)lib.cards.push(s)
    else lib.cards[index]=s
    lib.selected=lib.selected.map(x=>x.id===s.id?{...s}:x)
    desk.saveLib()
  }
  const newRole=()=>editSeat({id:uid(),name:'',avatar:lib.cards.length%12,job:'',bio:'',tone:'',interest:'',source:lib.configs[0].id})
  return <div className="lobby">
    <div className="lobby-top">
      <div className="page-title"><h1>伙伴大厅</h1><span className="grow"/>
        {tab==='models'&&<button className="btn primary" onClick={()=>showPicker(true)}><SlidersHorizontal size={15}/>选择具体模型</button>}
        <button className="btn" onClick={()=>tab==='roles'?newRole():config(apiDefault())}><Plus size={17}/>{tab==='roles'?'新建伙伴':'添加 API'}</button>
      </div>
      <div className="row tabs">
        <Segmented value={tab} items={[['roles','原创角色'],['models','按模型']]} set={v=>{lib.chosenTab=v;search('');desk.saveLib()}}/>
        <span className="grow"/>
        <TextSearch value={q} set={search} hint={tab==='roles'?'搜索伙伴':'搜索模型'}/>
      </div>
    </div>
    <div className="scroll gallery-scroll"><div className="gallery">
      {seats.map(s=>{
        const active=selected.some(p=>p.id===s.id)
        const c=lib.configs.find(x=>x.id===s.source)
        const status=c?desk.status(c):'待配置'
        return <article key={s.id} className={'person-card'+(active?' chosen':'')} data-seat={s.id}>
          <button className="person-body" aria-label={s.name} aria-pressed={active} onClick={()=>desk.toggle(s)}>
            <span className="select-dot">{active?<Check size={13} strokeWidth={2.8}/>:<Plus size={14} strokeWidth={1.8}/>}</span>
            <Avatar n={s.avatar} color={s.color} size={66}/>
            <span className="person-name"><b>{s.name}</b>{tab==='roles'&&s.job&&<small>{s.job}</small>}</span>
            <span className="caption clip">{tab==='roles'?s.bio||s.job:c?localNames[c.kind]:s.job}</span>
            <span className={'model-tag'+(['未找到','待登录','待配置'].includes(status)?' missing':'')} title={status}><i/>{bindLabel(s,lib.configs)}</span>
          </button>
          <IconButton label={'编辑 '+s.name} className="card-edit" onClick={()=>tab==='roles'?editSeat(s):c&&config(c)}><Ellipsis size={18}/></IconButton>
        </article>
      })}
      {!seats.length&&<div className="blank full"><Search size={24}/>没有匹配结果</div>}
    </div></div>
    <div className="tray"><div className="tray-inner">
      {selected.length?<><div className="chosen-people">{selected.slice(0,4).map(p=><button key={p.id} title={'移除 '+p.name} aria-label={'移除 '+p.name} onClick={()=>desk.toggle(p)}><Avatar n={p.avatar} color={p.color} size={27}/><span>{p.name}</span><X size={12}/></button>)}
        {selected.length>4&&<button onClick={()=>expand(true)}>+{selected.length-4}</button>}</div>
        <span className="grow"/><IconButton label="保存队伍" onClick={()=>saveTeam(true)}><Bookmark size={18}/></IconButton>
        <button className="inline clear" onClick={()=>{lib.selected=[];desk.saveLib()}}>清空</button></>:
        <><span className="emptyselection"><UsersRound size={18}/>尚未选择伙伴</span><span className="grow"/></>}
      <button className="btn primary go" disabled={!selected.length} onClick={()=>start(true)}>选择玩法 <ArrowRight size={17}/></button>
    </div></div>
    {edit&&<SeatEditor value={edit} scope={lib.cards.some(c=>c.id===edit.id)?'编辑伙伴':'新建伙伴'} close={()=>editSeat(null)} onSave={changeCard}
      onDelete={lib.cards.some(c=>c.id===edit.id)?()=>{lib.cards=lib.cards.filter(x=>x.id!==edit.id);lib.selected=selected.filter(x=>x.id!==edit.id);desk.saveLib()}:undefined}/>}
    {connection&&<ConnectionEditor value={connection} close={()=>config(null)}/>}
    {picker&&<ModelPicker close={()=>showPicker(false)}/>}
    {setup&&<Setup initial={selected} close={()=>start(false)}/>}
    {team&&<TeamName seats={selected} close={()=>saveTeam(false)}/>}
    {expanded&&<Modal title="已选伙伴" close={()=>expand(false)} width={415}><div className="roster">{selected.map(s=><button key={s.id} onClick={()=>desk.toggle(s)}><Avatar n={s.avatar} color={s.color} size={28}/>{s.name}<X size={13}/></button>)}</div></Modal>}
  </div>
}
