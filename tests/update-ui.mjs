import assert from 'node:assert/strict'
import {sandbox} from './browser.mjs'
const {browser,page,faults}=await sandbox()
const button=name=>page.getByRole('button',{name,exact:true})
const click=name=>button(name).click()
const log=()=>page.evaluate(()=>window.testState.updates)
const dialog=page.getByRole('dialog',{name:'软件更新'})
try{
  await page.evaluate(()=>{
    const s=window.testState
    const offer={version:'1.2.0',size:20971520,notes:'## 同桌\n- 离线校验\n<img src=x onerror=alert(1)>'}
    const state=(phase,received=0,error='')=>({phase,offer,received,error})
    s.update=(method,report)=>{
      switch(method){
        case 'updateCheck':return s.reject?{phase:'idle',error:'暂时无法获取最新版本',received:0}:state('available')
        case 'updateDownload':
          if(s.resume)return state('ready',offer.size)
          report({phase:'receiving',received:5242880,total:offer.size,source:'GitHub'})
          return new Promise(resolve=>s.pause=()=>resolve(state('paused',5242880)))
        case 'updatePause':s.pause();s.resume=true;return
        case 'updateDiscard':return state('available')
        case 'updateInstall':return state('ready',offer.size,'模型仍在运行或登录，请稍后安装')
      }
    }
  })
  await click('偏好设置')
  const auto=page.getByRole('switch',{name:'自动检查更新'})
  await auto.click()
  assert.equal(await page.evaluate(()=>window.testState.simulatedData.library.autoUpdate),false)
  await page.evaluate(()=>window.testState.reject=true)
  await click('检查更新')
  await page.getByText('暂时无法获取最新版本',{exact:true}).first().waitFor()
  await page.evaluate(()=>window.testState.reject=false)
  await click('检查更新')
  await dialog.waitFor()
  assert.equal(await dialog.locator('.release-notes img').count(),0)
  await click('跳过此版本')
  assert.equal(await page.evaluate(()=>window.testState.simulatedData.library.skipUpdate),'1.2.0')
  assert.equal(await page.locator('.new-version').count(),0)
  assert.ok(!(await log()).includes('updateDownload'))
  await click('检查更新');await click('下载更新')
  await dialog.getByText('下载中 25%').waitFor()
  await click('后台下载');await click('伙伴大厅')
  await click('下载中 25%');await click('暂停下载')
  await dialog.getByText('已暂停 25%').waitFor()
  await click('继续下载');await dialog.getByText('校验通过').waitFor()
  await click('稍后')
  assert.ok(!(await log()).includes('updateInstall'))
  await click('偏好设置')
  const nick=page.getByLabel('昵称',{exact:true})
  await nick.fill('新名字')
  await page.locator('.new-version').click()
  await click('重启并安装');await dialog.getByText('请先保存个人资料').waitFor()
  await click('稍后')
  await page.evaluate(()=>window.testState.diskFull=true)
  await click('保存')
  await page.locator('.new-version').click()
  await click('重启并安装')
  await dialog.getByText('记录未保存，已暂停安装').waitFor()
  assert.ok(!(await log()).includes('updateInstall'))
  await page.evaluate(()=>window.testState.diskFull=false)
  await click('重启并安装')
  await dialog.getByText('模型仍在运行或登录，请稍后安装').waitFor()
  assert.equal((await log()).filter(v=>v==='updateInstall').length,1)
  await click('移除下载');await button('下载更新').waitFor()
  assert.deepEqual(faults,[])
  console.log('PASS 自动检查开关、跳过、更新说明、后台下载、暂停续传、未保存拦截和重启拒绝处理')
}finally{await browser.close()}
