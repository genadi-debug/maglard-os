if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(()=>{});
let checking=false;
async function checkRevision(){
  if(document.hidden || checking)return;
  checking=true;
  try{
    const response=await fetch('/revision',{cache:'no-store'});
    if(response.status===403){location.replace('/open');return;}
    if(response.ok && (await response.json()).revision!==document.querySelector('meta[name="board-revision"]').content)location.reload();
  }catch{}finally{checking=false;}
}
setInterval(checkRevision,60000);
document.addEventListener('visibilitychange',checkRevision);
