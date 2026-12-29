import type {Seat} from './types.ts'
import type {SoupOptions,UnderOptions} from './party.ts'
import {spyCount} from './party.ts'
import {soups} from './puzzles.ts'
import {Counter,Field,Segmented,Select,Switch} from './widgets.tsx'

export function UnderSetup({value,set,count}:{value:UnderOptions;set:(v:UnderOptions)=>void;count:number}){
  const {size,watch,blank,custom}=value
  const patch=(x:Partial<UnderOptions>)=>set({...value,...x})
  const delta=size-count-(watch?0:1)
  return <>
    <div className="grid2"><Field label="人数"><Counter min={blank?5:4} max={12} value={size} set={v=>patch({size:v})}/></Field>
      <Field label="我的视角"><Segmented value={watch?'watch':'play'} items={[['play','亲自下场'],['watch','旁观']]} set={v=>patch({watch:v==='watch',size:Math.min(12,Math.max(size,count+(v==='play'?1:0)))})}/></Field></div>
    <div className="row"><div className="col grow"><strong>白板</strong><span className="sub">没有词语，独自留到最后三人获胜</span></div>
      <Switch label="白板" value={blank} set={b=>patch({blank:b,size:b?Math.max(5,size):size})}/></div>
    <div className="rules">{size-spyCount(size)-Number(blank)} 名平民 · {spyCount(size)} 名卧底{blank?' · 1 名白板':''}{delta>0&&<><br/>按队伍顺序补足 {delta} 个独立席位</>}</div>
    {delta<0&&<div className="errorText">还缺 {-delta} 个席位</div>}
    <Field label="词对"><Segmented items={[['deck','随机词库'],['custom','自定义']]} value={custom?'custom':'deck'} set={v=>patch({custom:v==='custom'?['','']:undefined})}/></Field>
    {custom&&<div className="grid2"><input aria-label="词语一" maxLength={30} value={custom[0]} placeholder="词语一" onChange={e=>patch({custom:[e.target.value,custom[1]]})}/>
      <input aria-label="词语二" maxLength={30} value={custom[1]} placeholder="词语二" onChange={e=>patch({custom:[custom[0],e.target.value]})}/></div>}
  </>
}
export function SoupSetup({value,set,seats}:{value:SoupOptions;set:(v:SoupOptions)=>void;seats:Seat[]}){
  const {mode,host,topic,custom}=value
  const patch=(x:Partial<SoupOptions>)=>set({...value,...x})
  const own=mode==='host'
  return <>
    <Field label="我的视角"><Segmented value={mode} items={[['play','一起猜'],['host','我主持'],['watch','旁观']]} set={mode=>patch({mode})}/></Field>
    {!own&&<Field label="主持人"><Select title="主持人" values={seats.map(p=>p.id)} labels={Object.fromEntries(seats.map(p=>[p.id,p.name]))} value={host} set={host=>patch({host})}/></Field>}
    <Field label="谜题"><Select title="谜题" value={custom?'custom':String(topic)} values={['-1',...(own?['custom']:[]),...soups.map((_,i)=>String(i))]}
      labels={Object.fromEntries([['-1','随机 · 优先未玩'],['custom','自己出题'],...soups.map((q,i)=>[String(i),q.title+'　·　'+q.level])])}
      set={v=>patch(v==='custom'?{custom:{title:'',level:'自定义',face:'',answer:'',hints:[]}}:{topic:+v,custom:undefined})}/></Field>
    {own&&custom&&<>
      <Field label="题名"><input aria-label="题名" maxLength={36} placeholder="无题" value={custom.title} onChange={e=>patch({custom:{...custom,title:e.target.value}})}/></Field>
      <Field label="汤面"><textarea aria-label="汤面" maxLength={1500} value={custom.face} onChange={e=>patch({custom:{...custom,face:e.target.value}})} rows={3}/></Field>
      <Field label="汤底 · 仅自己可见"><textarea aria-label="汤底" maxLength={4000} value={custom.answer} onChange={e=>patch({custom:{...custom,answer:e.target.value}})} rows={4}/></Field>
      <Field label="提示"><input aria-label="提示" maxLength={250} value={custom.hints[0]??''} onChange={e=>patch({custom:{...custom,hints:e.target.value.trim()?[e.target.value]:[]}})}/></Field>
    </>}
    {mode==='watch'&&seats.length===1&&<div className="rules">主持人与猜题人使用同一模型，分开对话。</div>}
    {!custom&&topic>=0&&<div className="rules">{soups[topic].face}</div>}
  </>
}
