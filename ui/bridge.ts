type Listener = (x: {data: Packet}) => void
type Packet = {id:string;ok:boolean;result:unknown;error?:string;evt?:string;delta?:string;value?:boolean}
interface Native {
  postMessage(x:unknown):void
  addEventListener(name:'message', handler:Listener):void
}
const bridge = (window as unknown as {chrome?:{webview?:Native}}).chrome?.webview
const waiting = new Map<string,{success:(data:unknown)=>void;error:(reason:Error)=>void;delta?:(s:string)=>void}>()
let sequence=0
bridge?.addEventListener('message',({data:p})=>{
  const task=waiting.get(p.id)
  if (p.evt==='chunk') {task?.delta?.(p.delta??'');return}
  if (p.evt) {window.dispatchEvent(new CustomEvent('desk-'+p.evt,{detail:p.value}));return}
  if(!task)return
  waiting.delete(p.id)
  if(p.ok)task.success(p.result)
  else task.error(new Error(p.error??'操作失败'))
})
export function rpc<T=void>(method:string, args:unknown={}, signal?:AbortSignal,delta?:(s:string)=>void) {
  const id='u'+(++sequence)
  if(!bridge)return Promise.reject<T>(new Error('请使用 Windows 版同桌打开'))
  const cancel=()=>{bridge.postMessage({id:'c'+id,method:'cancel',args:{target:id}});waiting.delete(id);rejectAbort?.(new DOMException('已停止','AbortError'))}
  let rejectAbort:(e:Error)=>void
  return new Promise<T>((resolve,reject)=>{
    rejectAbort=reject
    if(signal?.aborted){reject(new DOMException('已停止','AbortError'));return}
    signal?.addEventListener('abort',cancel,{once:true})
    waiting.set(id,{success:x=>resolve(x as T),error:reject,delta})
    bridge.postMessage({id,method,args})
  }).finally(()=>signal?.removeEventListener('abort',cancel))
}
export const message=(e:unknown)=>e instanceof Error?e.message:String(e)
export const uid=()=>crypto.randomUUID()
export const short=(s:string,n:number)=>s.length>n?s.slice(0,n)+'…':s
export const clock=(n:number)=>new Date(n).toLocaleTimeString('zh-CN',{hour12:false,hour:'2-digit',minute:'2-digit'})
export const dateText=(n:number)=>new Date(n).toLocaleDateString('zh-CN',{month:'long',day:'numeric'})
export const save=(key:string,value:unknown)=>rpc('save',{key,value})
export const load=<T,>(key:string)=>rpc<T|null>('load',{key})
