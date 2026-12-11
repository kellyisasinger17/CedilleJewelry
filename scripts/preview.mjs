import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
const root=resolve('dist');
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.mov':'video/quicktime','.mp4':'video/mp4','.jpeg':'image/jpeg','.xml':'application/xml','.txt':'text/plain'};
const server=createServer(async(req,res)=>{
 let path;try{path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);}catch{res.writeHead(400).end();return;}
 if(/^\/bag(?:\.html|\/|$)/.test(path)){res.writeHead(301,{Location:'/shop.html'}).end();return;}
 let file=resolve(root,'.'+(path==='/'?'/index.html':path));
 if(!file.startsWith(root+'/')||/^\/admin/.test(path)){res.writeHead(404).end();return;}
 try{if(!(await stat(file)).isFile())throw Error();}catch{
  if(!extname(file))file+='.html';
 }
 try{const body=await readFile(file);res.writeHead(200,{'content-type':types[extname(file).toLowerCase()]||'application/octet-stream'});res.end(body);}catch{res.writeHead(404).end('Page not found');}
});
server.listen(Number(process.env.PORT||4173),'127.0.0.1',()=>console.log('Preview: http://127.0.0.1:'+server.address().port));
