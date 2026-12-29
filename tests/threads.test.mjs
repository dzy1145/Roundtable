import test from 'node:test'
import assert from 'node:assert/strict'
import {bookmark,quote,forkRoom,eventChoices} from '../ui/threads.ts'
import {schedule,addressed,dialoguePrompt,recall} from '../ui/dialogue.ts'
import {people} from '../ui/types.ts'

function sample(){
  return {id:'thing',mode:'life',name:'海边',context:'共同买菜',user:'人',avatar:2,
    world:{setting:'合租屋',place:'客厅',roles:{},bonds:{p0:'朋友'},notes:[{text:'喜欢鱼',owner:'p0'}],day:1},
    seats:structuredClone(people),lines:[{id:'1',name:'林简',from:'p0',text:'周五见'}],strategy:'natural',limit:4}
}
test('引用保留原话，超过模型历史窗口仍能回复发言人，显式点名优先',()=>{
  const r=sample(),q=quote(r.lines[0])
  for(let i=0;i<65;i++)r.lines.push({id:String(10+i),from:'user',name:'人',text:'闲聊'})
  r.lines.push({id:'x',from:'user',name:'人',text:'设计师也会来吗？',quote:q})
  assert.deepEqual(schedule(r,'设计师也会来吗？').ids,['p0'])
  assert.deepEqual(schedule(r,'@陈序 设计师也会来吗？').ids,['p2'])
  assert.ok(dialoguePrompt(r,r.seats[0]).includes('周五见'))
  const two=[{name:'小雨'},{name:'小雨点'}]
  assert.deepEqual(addressed('＠小雨点',two),[two[1]])
  assert.deepEqual(addressed('＠小雨点 @小雨 @小雨点',two),[two[1],two[0]])
  assert.equal(schedule(r,'＠全体').ids.length,8)
})
test('新分支保留当时的人和记忆，隔绝未来剧情和原房间后续修改',()=>{
  const r=sample(),m=bookmark(r,'回家')
  r.world.notes.push({owner:'all',text:'未来才发生'})
  r.world.bonds.p0='家人'
  r.seats.pop()
  r.lines.push({id:'2',name:'人',from:'user',text:'新消息'})
  const x=forkRoom(r,m)
  assert.notEqual(x.id,r.id)
  assert.equal(x.world.notes.length,1);assert.equal(x.world.bonds.p0,'朋友')
  assert.equal(x.lines.length,1);assert.equal(x.seats.length,8)
  x.world.notes[0].text='分支走向'
  assert.equal(r.world.notes[0].text,'喜欢鱼')
  assert.ok(!dialoguePrompt(x,x.seats[0]).includes('未来才发生'))
  r.lines[0].id='changed'
  assert.throws(()=>forkRoom(r,m))
})
test('自动存档仅保留最近六个，手动存档独立，插曲不重复',()=>{
  const r=sample(),old=bookmark(r,'手动')
  for(let i=0;i<11;i++)bookmark(r,'自动'+i,true)
  assert.equal(r.bookmarks.length,7);assert.equal(r.bookmarks.at(-1),old)
  const entry=eventChoices(r,0)[0]
  r.lines.push({text:entry,from:'system',label:'插曲'})
  assert.ok(!eventChoices(r,0).includes(entry))
})
test('召回只包括当前角色与共享笔记，可从较早对白中召回关键词',()=>{
  const r=sample()
  r.world.notes.push({text:'想回家看西湖',owner:'p0'},{text:'西湖私事',owner:'p1'})
  for(let i=0;i<50;i++)r.world.notes.push({owner:'all',text:'无关'+i})
  const text=recall(r.world,r.seats[0],'去西湖吗')
  assert.ok(text.includes('想回家看西湖'));assert.ok(!text.includes('私事'))
})
