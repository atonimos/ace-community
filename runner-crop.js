import { Worker, parentPort, workerData, isMainThread } from "node:worker_threads";
import { execFileSync } from "node:child_process";

// Process startup can itself block a Windows thread. Keep it off the
// coordinator's heartbeat loop as well as the recorder's frame pump.
export function cropFrame(ff,source,crop){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:{ff,source,crop},execArgv:[]});
    worker.once("message",resolve);
    worker.once("error",reject);
    worker.once("exit",()=>reject(Error("Crop worker exited without pixels")));
  });
}
if(!isMainThread && workerData?.source){
 const {ff,source,crop}=workerData;
 const [w,h,x,y]=crop;
 if(!crop.every(Number.isSafeInteger)||crop.length!==4||w<=0||h<=0||x<0||y<0)throw Error("Invalid crop");
 const filter="crop=w='if(gte(iw,"+(x+w)+"),"+w+",0)':h='if(gte(ih,"+(y+h)+"),"+h+",0)':x="+x+":y="+y;
 const bytes=execFileSync(ff,["-loglevel","error","-nostdin","-i",source,"-vf",filter,"-frames:v","1","-q:v","2","-f","image2pipe","-vcodec","mjpeg","pipe:1"],{windowsHide:true,maxBuffer:16000000,timeout:15000});
 if(!bytes.length)throw Error("Empty capture");
 parentPort.postMessage(bytes);
}
