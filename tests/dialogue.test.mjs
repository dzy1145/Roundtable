import {test} from 'node:test'
import assert from 'node:assert/strict'
import {people} from '../ui/types.ts'
import {acceptTurn,schedule,parseDialogue,dialoguePrompt} from '../ui/dialogue.ts'
function room(){
  return {strategy:'natural',context:'猫叫七七',user:'我',limit:3,seats:people,lines:[{from:'user',text:'这段代码报错了',name:'我'}]}
}
test('按话题点名，限制连聊次数',()=>{
  const r=room()
  r.pending=schedule(r,'这段代码报错了')
  assert.deepEqual(r.pending.ids,['p2'])
  acceptTurn(r,'@林简 要不拆解一下？')
  assert.equal(r.pending.ids[1],'p0')
  acceptTurn(r,'请设计师看看','阿洛')
  assert.equal(r.pending.ids[2],'p1')
  acceptTurn(r,'想接着聊','小满')
  assert.equal(r.pending,undefined)
  const r2=room()
  r2.pending=schedule(r2,'@阿洛 你看着办')
  acceptTurn(r2,'@陈序')
  assert.equal(r2.pending,undefined)
})
test('点名模式与独立作答',()=>{
  const r=room()
  r.strategy='mention'
  assert.equal(schedule(r,'hello'),undefined)
  assert.equal(schedule(r,'@全体').ids.length,people.length)
  r.strategy='together'
  assert.equal(schedule(r,'hello').kind,'together')
  assert.deepEqual(schedule(r,'@林简 ＠安然').ids,['p0','p7'])
})
test('各世界与角色记忆隔离，关系尾注不混入发言',()=>{
 const r=room()
 r.world={roles:{},bonds:{p0:'儿时玩伴',p1:'前同事'},setting:'沿海小城',day:2,place:'家',time:'夜晚',userRole:'邻居',
   notes:[{owner:'p0',text:'只有我知道的事',when:20},{owner:'p1',text:'只告诉别人',when:10},{owner:'all',text:'大家一起出发',when:30}]}
 const content=dialoguePrompt(r,people[0])
 for(const key of ['只有我知道的事','儿时玩伴','大家一起出发','沿海小城']) assert.ok(content.includes(key))
 for(const key of ['只告诉别人','前同事'])assert.ok(!content.includes(key))
 assert.ok(!dialoguePrompt(room(),people[0]).includes('只有我知道的事'))
 assert.deepEqual(parseDialogue('出发吧。\n[[记忆|下周回家]]\n[[关系|相互信任]]\n[[接话|停]]'),{text:'出发吧。',memory:'下周回家',bond:'相互信任',request:'停'})
})
