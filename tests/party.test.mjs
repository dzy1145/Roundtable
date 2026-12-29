import test from 'node:test'
import assert from 'node:assert/strict'
import {newUnder,newSoup,advance,card,speaker,person,voting,choices,partyPrompt,parseParty,publicJournal,soupHint,revealSoup,guessers,spyCount} from '../ui/party.ts'
import {people} from '../ui/types.ts'
import {soups,pairs} from '../ui/puzzles.ts'
const seat=people[0],me={...people[3],id:'human',name:'我'}
const rng=seed=>()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
const custom=['青色纸飞机','夏日回声']
const story={title:'小巷',face:'谁在巷口？',answer:'未公开-橘猫',hints:['第一条提示','未公开线索'],level:'自定义'}
test('1000 局卧底，轮流描述、匿名投票、加投、封闭视角、存盘重载和终局',()=>{
  for(let seed=0;seed<1000;seed++){
    const dice=rng(seed),size=4+seed%9,blank=seed%2===1&&size>4,watch=seed%3===1
    let g=newUnder({size,watch,blank,custom},[seat],me,dice)
    assert.equal(g.players.length,size)
    assert.equal(new Set(g.players.map(p=>p.seat.id)).size,size)
    assert.equal(new Set(g.players.map(p=>p.seat.name)).size,size)
    assert.equal(g.players.filter(p=>p.role==='卧底').length,spyCount(size))
    assert.equal(g.players.filter(p=>p.role==='白板').length,+blank)
    assert.equal(g.me>0,!watch)
    assert.notEqual(person(g,speaker(g)).role,'白板')
    let turns=0
    while(!g.result){
      if(++turns>600)assert.fail('死循环')
      const n=voting(g)?g.queue[Math.floor(dice()*g.queue.length)]:speaker(g),p=person(g,n)
      assert.ok(p.alive)
      if(turns%8===1){
        const prompt=partyPrompt(g,n)
        for(const w of custom){
          assert.equal(prompt.includes(w),card(g,n)===w)
          assert.ok(!publicJournal(g).join('').includes(w))
        }
        g=JSON.parse(JSON.stringify(g))
      }
      if(voting(g)){
        const v=choices(g,n)
        assert.ok(v.length>0)
        assert.ok(v.every(i=>i!==n&&person(g,i).alive))
        const before=publicJournal(g),length=g.queue.length
        const pick=v[Math.floor(dice()*v.length)]
        advance(g,parseParty(g,'我投给'+pick+'号。',n),n)
        if(length>1)assert.deepEqual(publicJournal(g),before)
      }else advance(g,{text:'新的说法'+turns})
    }
    assert.equal(speaker(g),0)
    assert.ok(custom.every(w=>publicJournal(g).join('').includes(w)))
    assert.throws(()=>advance(g,{text:'越权'}))
  }
})
test('词语泄露、非法票不改变局面，平票只有未上台者能加投',()=>{
  const g=newUnder({size:4,watch:true,blank:false,custom},[seat],me,rng(2))
  assert.throws(()=>advance(g,{text:[...card(g,speaker(g))].join('、')}))
  for(let i=0;i<4;i++)advance(g,{text:'线索'+i})
  const before=structuredClone(g)
  assert.throws(()=>advance(g,{pick:speaker(g)}))
  assert.throws(()=>parseParty(g,'我选2或3'))
  assert.deepEqual(g,before)
  assert.equal(speaker(g),0)
  const prompt=partyPrompt(g,2)
  advance(g,{pick:2},4)
  assert.throws(()=>advance(g,{pick:1},4))
  assert.equal(partyPrompt(g,2),prompt)
  assert.throws(()=>advance(g,{pick:2},2))
  for(const n of [3,1,2])advance(g,{pick:n===1?2:1},n)
  assert.equal(g.phase,'duel');assert.deepEqual(g.queue,[1,2])
  advance(g,{text:'还是比较重'});advance(g,{text:'其实挺轻的'})
  assert.equal(g.phase,'revote');assert.deepEqual(g.queue,[3,4]);assert.deepEqual(choices(g,3),[1,2]);assert.deepEqual(choices(g,2),[])
  advance(g,{pick:1},4);advance(g,{pick:2},3)
  assert.equal(g.round,2);assert.equal(g.players.filter(p=>p.alive).length,4)
})
test('白板独自混入最后三人即胜',()=>{
  const g=newUnder({size:5,watch:false,blank:true},[seat],me,rng(99))
  let i=0
  for(const out of g.players.filter(p=>p.role==='平民').slice(0,2)){
    while(!voting(g))advance(g,{text:'描述'+(++i)})
    while(voting(g)&&!g.result){const n=g.queue.at(-1);advance(g,{pick:n===out.n?choices(g,n)[0]:out.n},n)}
  }
  assert.equal(g.result,'白板获胜')
})
test('海龟汤三种视角，单一伙伴也可旁观，只有主持人收到答案',()=>{
  for(const mode of ['host','play','watch']){
    const g=newSoup({mode,host:seat.id,topic:-1,custom:story},[seat],me)
    assert.equal(g.players.length,2)
    assert.equal(g.host===g.me,mode==='host')
    assert.equal(g.me===0,mode==='watch')
    assert.equal(guessers(g).length,1)
    assert.equal(speaker(g),g.guesser)
    assert.ok(!partyPrompt(g).includes(story.answer))
    soupHint(g)
    assert.ok(partyPrompt(g).includes(story.hints[0]))
    assert.ok(!partyPrompt(g).includes(story.hints[1]))
    advance(g,{text:'它是动物吗？'})
    assert.equal(speaker(g),g.host)
    assert.ok(partyPrompt(g).includes(story.answer))
    assert.throws(()=>parseParty(g,'是。'+story.answer))
    assert.throws(()=>advance(g,{text:'任意泄漏'}))
    advance(g,parseParty(g,'是。'))
    assert.throws(()=>advance(g,{text:'它是动物吗'}))
    assert.ok(!publicJournal(g).join('').includes(story.answer))
    advance(g,{text:'是不是橘猫？'})
    advance(g,parseParty(g,'猜中'))
    assert.ok(g.result)
    assert.ok(publicJournal(g).join('').includes(story.answer))
    assert.throws(()=>soupHint(g))
    assert.throws(()=>partyPrompt(g))
  }
})
test('海龟汤猜题顺序、提前揭晓与 60 问上限',()=>{
  const g=newSoup({mode:'play',host:people[1].id,topic:0},people.slice(0,3),me)
  assert.deepEqual(guessers(g),[1,2,4])
  for(let i=0;i<60;i++){
    assert.equal(speaker(g),[1,2,4][i%3])
    advance(g,{text:'问题'+i})
    assert.equal(speaker(g),3)
    advance(g,{text:'无关'})
  }
  assert.ok(g.result)
  const h=newSoup({mode:'host',host:'',topic:1},[seat],me)
  revealSoup(h)
  assert.equal(h.log.at(-1).text,soups[1].answer)
})
test('题库完整，随机出题跳过已玩过的题目',()=>{
  assert.equal(new Set(soups.map(q=>q.title)).size,soups.length)
  for(const q of soups)assert.equal(q.hints.length,3)
  const seen=[]
  for(let i=0;i<soups.length;i++){
    const g=newSoup({mode:'play',host:seat.id,topic:-1,skip:seen},[seat],me)
    assert.ok(!seen.includes(g.index));seen.push(g.index)
  }
  assert.equal(new Set(pairs.flat()).size,pairs.length*2)
  assert.throws(()=>newUnder({size:4,blank:true},[seat],me))
  assert.throws(()=>newUnder({size:5,blank:true,custom:['原地','原 地']},[seat],me))
})
