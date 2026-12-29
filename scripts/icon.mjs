import { chromium } from 'playwright-core'
import { readFile,writeFile, stat } from 'node:fs/promises'
const edge=await chromium.launch({channel:'msedge',headless:true})
try{
  const svg=await readFile('assets/mark.svg','utf8')
  const page=await edge.newPage()
  const sizes=[16,24,32,40,48,64,128,256]
  const imgs=await page.evaluate(async ({svg,sizes})=>{
    const img=new Image()
    img.src='data:image/svg+xml,'+encodeURIComponent(svg)
    await img.decode()
    return sizes.map(n=>{
      const canvas=document.createElement('canvas')
      canvas.width=canvas.height=n
      canvas.getContext('2d').drawImage(img,0,0,n,n)
      return canvas.toDataURL().split(',')[1]
    })
  },{svg,sizes})
  const images=imgs.map(s=>Buffer.from(s,'base64'))
  const header=Buffer.alloc(6+16*images.length)
  header.writeUInt16LE(1,2)
  header.writeUInt16LE(images.length,4)
  let offset=header.length
  images.forEach((img,i)=>{
    const p=6+i*16
    header[p]=header[p+1]=sizes[i]%256
    header.writeUInt16LE(1,p+4);header.writeUInt16LE(32,p+6)
    header.writeUInt32LE(img.length,p+8);header.writeUInt32LE(offset,p+12)
    offset+=img.length
  })
  const file=Buffer.concat([header,...images])
  if(file.length<2000||file.length!==offset)throw Error('icon')
  await writeFile('host/app.ico',file,{flag:'wx'})
  console.log('ICO', (await stat('host/app.ico')).size, 'bytes',sizes)
}finally{await edge.close()}
