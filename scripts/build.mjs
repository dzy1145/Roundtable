import { build } from 'esbuild'
import { mkdir, copyFile, readdir } from 'node:fs/promises'
await mkdir('dist', {recursive:true})
await build({entryPoints:['ui/app.tsx'], bundle:true, minify:true, target:'chrome120', charset:'utf8', outfile:'dist/app.js', legalComments:'eof', define:{'process.env.NODE_ENV':'"production"'}})
await copyFile('ui/index.html','dist/index.html')
for (const name of await readdir('assets')) {
  if (/^[a-z0-9-]+\.(webp|png|svg|woff2)$/.test(name)) await copyFile('assets/'+name,'dist/'+name)
}
